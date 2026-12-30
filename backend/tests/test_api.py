"""Automated pytest suite verifying all 6 layers, data integrity, and Market Research APIs."""

import sys
from pathlib import Path
from types import SimpleNamespace

import geopandas as gpd
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from shapely import STRtree
from shapely.geometry import Point, Polygon, shape

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.schemas import GeoJSONFeatureModel, GeoJSONResponse, HealthResponse  # noqa: E402
from app.services.analytics import (  # noqa: E402
    analyze_competitors,
    analyze_market_potential,
    analyze_radius,
    _deduplicate_company_entities,
    _match_business_type,
)
from app.services.business_segments import classify_competition  # noqa: E402
from app.services.spatial_store import store  # noqa: E402
from app.config import settings  # noqa: E402


def _score_from_components(row, weights):
    """Recompute the published weighted score from its independently exposed inputs."""
    return sum(row["components"][component] * weight for component, weight in weights.items())


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["ward_count"] == 40
    assert body["poi_count"] > 500
    assert body["company_count"] > 100
    assert body["road_count"] > 1000


def test_province_layer(client):
    r = client.get("/api/province")
    assert r.status_code == 200
    fc = r.json()
    assert fc["type"] == "FeatureCollection"
    assert len(fc["features"]) == 1
    props = fc["features"][0]["properties"]
    assert props["province_code"] == "46"
    assert "Huế" in props["name"]
    assert props["ward_count"] == 40


def test_wards_layer_and_detail(client):
    r = client.get("/api/wards")
    assert r.status_code == 200
    fc = r.json()
    assert len(fc["features"]) == 40

    first_code = fc["features"][0]["properties"]["ward_code"]
    r2 = client.get(f"/api/wards/{first_code}")
    assert r2.status_code == 200
    assert r2.json()["properties"]["ward_code"] == first_code

    r404 = client.get("/api/wards/999999")
    assert r404.status_code == 404


def test_wards_are_simplified_valid_and_within_display_tolerance(client):
    response = client.get("/api/wards")
    assert response.status_code == 200
    features = response.json()["features"]
    assert len(features) == 40

    original_by_code = store.wards_utm_gdf.set_index("ward_code").geometry
    for feature in features:
        code = str(feature["properties"]["ward_code"])
        original = original_by_code.loc[code]
        display = gpd.GeoSeries(
            [shape(feature["geometry"])], crs="EPSG:4326"
        ).to_crs("EPSG:32648").iloc[0]
        assert display.is_valid
        assert display.hausdorff_distance(original) <= 8
        assert abs(display.area - original.area) / original.area <= 0.001


def test_large_api_response_is_gzipped(client):
    response = client.get(
        "/api/wards",
        headers={"Accept-Encoding": "gzip"},
    )
    assert response.status_code == 200
    assert response.headers["content-encoding"] == "gzip"
    assert len(response.json()["features"]) == 40


def test_roads_bbox_and_class_filter(client):
    r = client.get("/api/roads", params={"road_class": "national,main", "bbox": "107.50,16.40,107.65,16.52", "page_size": 500})
    assert r.status_code == 200
    data = r.json()
    assert data["meta"]["returned"] > 0
    for f in data["features"]:
        assert f["properties"]["road_class"] in {"national", "main"}

    # Invalid bbox returns 400
    bad = client.get("/api/roads", params={"bbox": "108,16,107,17"})
    assert bad.status_code == 400


def test_pois_filter_and_pagination(client):
    r = client.get("/api/pois", params={"category": "food_beverage", "page": 1, "page_size": 50})
    assert r.status_code == 200
    data = r.json()
    assert data["meta"]["total"] > 0
    assert len(data["features"]) <= 50
    for f in data["features"]:
        assert f["properties"]["category"] == "food_beverage"
        assert f["properties"]["ward_code"] is not None


def test_companies_filter(client):
    r = client.get("/api/companies", params={"page": 1, "page_size": 50})
    assert r.status_code == 200
    data = r.json()
    assert data["meta"]["total"] > 0
    for f in data["features"]:
        assert f["properties"]["ward_code"] is not None


def test_population_layer(client):
    r = client.get("/api/population", params={"sort_by": "density", "order": "desc"})
    assert r.status_code == 200
    data = r.json()
    assert len(data["items"]) == 40
    assert data["items"][0]["density"] >= data["items"][-1]["density"]
    assert all(item["data_type"] == "official" for item in data["items"])


def test_statistics_province_and_ward(client):
    r = client.get("/api/statistics")
    assert r.status_code == 200
    s = r.json()
    assert s["kpis"]["ward_count"] == 40
    assert len(s["top_10_population_wards"]) == 10
    top_ward_code = s["top_10_population_wards"][0]["ward_code"]

    rw = client.get(f"/api/statistics/wards/{top_ward_code}")
    assert rw.status_code == 200
    ws = rw.json()
    assert ws["ward_code"] == top_ward_code
    assert ws["rankings"]["population_rank"] == 1


def test_competitor_analysis(client):
    r = client.get("/api/analysis/competitors", params={"business_type": "cafe"})
    assert r.status_code == 200
    data = r.json()
    assert data["total_competitors"] > 0
    assert len(data["by_ward"]) == 40


def test_business_type_matching_uses_name_and_prioritizes_poi_subcategory():
    pois = pd.DataFrame(
        [
            {
                "id": "restaurant-tag",
                "name": "Bun Bo Hue",
                "subcategory": "restaurant",
                "category": "food_beverage",
                "_search": "bun bo hue cafe address",
            },
            {
                "id": "cafe-tag",
                "name": "Com Cafe",
                "subcategory": "cafe",
                "category": "food_beverage",
                "_search": "com cafe",
            },
            {
                "id": "name-fallback",
                "name": "Cafe Hue",
                "subcategory": "yes",
                "category": "food_beverage",
                "_search": "cafe hue",
            },
            {
                "id": "partial-word",
                "name": "Cafeteria Hue",
                "subcategory": "yes",
                "category": "food_beverage",
                "_search": "cafeteria hue",
            },
            {
                "id": "bar-tag",
                "name": "Bar Hue",
                "subcategory": "bar",
                "category": "food_beverage",
                "_search": "bar hue",
            },
            {
                "id": "pub-tag",
                "name": "Pub Hue",
                "subcategory": "pub",
                "category": "food_beverage",
                "_search": "pub hue",
            },
        ]
    )
    companies = pd.DataFrame(
        [
            {"id": "address-only", "name": "Bun Bo Hue", "industry": "Other", "_search": "cafe address"},
            {"id": "name-match", "name": "Cafe Lotus", "industry": "Other", "_search": "cafe lotus"},
            {"id": "partial-word", "name": "Cafeteria Hue", "industry": "Other", "_search": "cafeteria hue"},
        ]
    )

    cafe_matches, company_matches, _ = _match_business_type(pois, companies, "cafe")
    restaurant_matches, _, _ = _match_business_type(pois, companies, "restaurant")

    assert set(cafe_matches["id"]) == {"cafe-tag", "name-fallback"}
    assert set(company_matches["id"]) == {"name-match"}
    assert set(restaurant_matches["id"]) == {"restaurant-tag"}


def test_competition_segments_are_exclusive_on_hue_food_and_lodging_examples(client):
    dishes = {"Bánh canh Nam Phổ Thúy", "Bánh bột lọc, bánh nậm Huế - TAM GIANG"}
    other = {"Đặc sản Xứ Quảng", "Chè sài gòn 27 Nguyễn huệ"}
    named = store.pois_gdf.loc[store.pois_gdf["name"].isin(dishes | other)]
    assert set(named["name"]) == dishes | other
    assert set(named.loc[classify_competition(named, "restaurant") == "direct", "name"]) == dishes | other

    accommodation = pd.DataFrame(
        [
            {"name": "Villa Hue Hotel", "category": "accommodation", "subcategory": "hotel"},
            {"name": "Family Hostel", "category": "accommodation", "subcategory": "hostel"},
            {"name": "Riverside Motel", "category": "accommodation", "subcategory": "motel"},
            {"name": "Garden Guest House", "category": "accommodation", "subcategory": "guest_house"},
            {"name": "Green Villa", "category": "accommodation", "subcategory": "villa"},
            {"name": "Beach Resort", "category": "accommodation", "subcategory": "resort"},
            {"name": "Lovely Homestay", "category": "accommodation", "subcategory": "hotel"},
        ]
    )
    assert classify_competition(accommodation, "hotel").tolist() == [
        "direct", "indirect", "indirect", "indirect", "indirect", "indirect", "indirect"
    ]
    assert classify_competition(accommodation, "homestay").tolist() == [
        "indirect", "indirect", "indirect", "indirect", "indirect", "indirect", "direct"
    ]


@pytest.mark.parametrize(
    "business_type,category,subcategory,name",
    [
        ("cafe", "food_beverage", "cafe", "Cafe Lotus"),
        ("restaurant", "food_beverage", "restaurant", "Pho Hue"),
        ("restaurant", "food_beverage", "restaurant", "Bun Bo Hue"),
        ("homestay", "accommodation", "hotel", "Lovely Homestay"),
        ("convenience", "retail_market", "convenience", "Mini Mart"),
        ("pharmacy", "healthcare", "pharmacy", "Pharmacy One"),
        ("hotel", "accommodation", "hotel", "Villa Hue Hotel"),
        ("bank", "finance", "bank", "Hue Bank"),
        ("education", "education", "school", "Hue School"),
    ],
)
def test_each_supported_business_segment_has_direct_examples(
    business_type, category, subcategory, name
):
    frame = pd.DataFrame(
        [{"category": category, "subcategory": subcategory, "name": name}],
        index=["example"],
    )
    labels = classify_competition(frame, business_type)
    assert labels.index.tolist() == ["example"]
    assert labels.tolist() == ["direct"]


def test_conflicting_names_do_not_override_unrelated_services():
    frame = pd.DataFrame([
        ("accommodation", "hotel", "Cỏ Mực Coffee"),
        ("accommodation", "hotel", "Mai Huong House-Nước Hoa Xách Tay"),
        ("accommodation", "guest_house", "Khách sạn, cơ sở lưu trú (guest_house)"),
        ("finance", "atm", "Techcombank Khách Sạn Kim Thành"),
        ("other", "animal_or_pet_service", "Pet Hotel"),
        ("food_beverage", "cafe", "Cafe Muối - Đặc sản Huế"),
    ], columns=["category", "subcategory", "name"])
    assert classify_competition(frame, "hotel").tolist() == [
        "unknown", "unknown", "indirect", "unrelated", "unrelated", "unrelated"
    ]
    assert classify_competition(frame, "bank").iloc[3] == "indirect"
    assert classify_competition(frame, "cafe").iloc[5] == "direct"
    assert classify_competition(frame, "restaurant").iloc[5] == "unrelated"


def test_competition_level_filters_and_selected_scope_counts(client):
    competitor_responses = {
        level: client.get(
            "/api/analysis/competitors",
            params={"business_type": "cafe", "competition_level": level},
        )
        for level in ("direct", "indirect", "unknown")
    }
    assert all(response.status_code == 200 for response in competitor_responses.values())
    competitor_ids = {
        level: {
            feature["properties"]["id"]
            for feature in response.json()["geojson"]["features"]
        }
        for level, response in competitor_responses.items()
    }
    assert competitor_ids["direct"]
    assert competitor_ids["direct"].isdisjoint(competitor_ids["indirect"])
    assert competitor_ids["direct"].isdisjoint(competitor_ids["unknown"])
    assert competitor_ids["indirect"].isdisjoint(competitor_ids["unknown"])
    assert client.get(
        "/api/analysis/competitors",
        params={"business_type": "cafe", "competition_level": "other"},
    ).status_code == 422

    params = {
        "lat": 16.4674,
        "lon": 107.5905,
        "radius_m": 1500,
        "group": "competitors",
        "business_type": "cafe",
    }
    responses = {
        level: client.get(
            "/api/analysis/radius-places", params={**params, "competition_level": level}
        )
        for level in ("direct", "indirect", "unknown")
    }
    assert all(response.status_code == 200 for response in responses.values())
    ids = {
        level: {feature["properties"]["id"] for feature in response.json()["features"]}
        for level, response in responses.items()
    }
    assert ids["direct"]
    assert ids["direct"].isdisjoint(ids["indirect"])
    assert ids["direct"].isdisjoint(ids["unknown"])
    assert ids["indirect"].isdisjoint(ids["unknown"])

    default = client.get("/api/analysis/radius-places", params=params)
    assert default.status_code == 200
    assert {f["properties"]["id"] for f in default.json()["features"]} == ids["direct"]
    assert client.get(
        "/api/analysis/radius-places", params={**params, "competition_level": "other"}
    ).status_code == 422

    ward_code = "19789"
    scoped = client.get(
        "/api/analysis/competitors",
        params={"business_type": "cafe", "ward_code": ward_code},
    )
    assert scoped.status_code == 200
    body = scoped.json()
    counts = body["competition_counts"]
    assert set(counts) == {"direct", "indirect", "unknown"}
    assert all(count >= 0 for count in counts.values())
    assert body["total_competitors"] == len(competitor_ids["direct"])
    assert body["filtered_competitors"] == counts["direct"] > 0
    assert len(body["by_ward"]) == 40
    for level, response in competitor_responses.items():
        features = response.json()["geojson"]["features"]
        assert counts[level] == sum(f["properties"]["ward_code"] == ward_code for f in features)

    radius = client.get(
        "/api/analysis/radius",
        params={
            "lat": params["lat"],
            "lon": params["lon"],
            "radius_m": params["radius_m"],
            "business_type": "cafe",
        },
    )
    assert radius.status_code == 200
    area_counts = radius.json()["competition_counts"]
    assert set(area_counts) == {"direct", "indirect", "unknown"}
    assert area_counts == {level: len(place_ids) for level, place_ids in ids.items()}


def test_company_entities_overlapping_pois_are_not_double_counted():
    pois = pd.DataFrame([{"osm_type": "node", "osm_id": 42}])
    companies = pd.DataFrame(
        [
            {"osm_type": "node", "osm_id": 42, "ward_code": "a"},
            {"osm_type": "way", "osm_id": 42, "ward_code": "a"},
            {"osm_type": "node", "osm_id": 7, "ward_code": "a"},
        ]
    )

    unique_companies, overlap_count = _deduplicate_company_entities(pois, companies)

    assert overlap_count == 1
    assert set(zip(unique_companies["osm_type"], unique_companies["osm_id"])) == {
        ("way", 42),
        ("node", 7),
    }

    legacy_companies = companies.drop(columns="osm_type").copy()
    legacy_companies["id"] = ["comp_n_42", "comp_w_42", "comp_n_7"]
    legacy_unique, legacy_overlap = _deduplicate_company_entities(pois, legacy_companies)
    assert legacy_overlap == 1
    assert set(legacy_unique["id"]) == {"comp_w_42", "comp_n_7"}


def test_competitor_results_deduplicate_by_osm_type_and_id():
    ward = {
        "ward_code": "1",
        "name": "Ward",
        "unit_type": "Xã",
        "area_km2": 1.0,
        "population": 1000,
    }
    pois = pd.DataFrame(
        [
            {
                "id": "poi-node-1",
                "osm_type": "node",
                "osm_id": 1,
                "name": "Cafe One",
                "category": "food_beverage",
                "category_vi": "Cafe",
                "subcategory": "cafe",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5,
                "lat": 16.4,
                "geometry": Point(107.5, 16.4),
            }
        ]
    )
    companies = pd.DataFrame(
        [
            {
                "id": "company-node-1",
                "osm_type": "node",
                "osm_id": 1,
                "name": "Cafe One",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5,
                "lat": 16.4,
                "geometry": Point(107.5, 16.4),
            },
            {
                "id": "company-way-1",
                "osm_type": "way",
                "osm_id": 1,
                "name": "Cafe Two",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.51,
                "lat": 16.41,
                "geometry": Point(107.51, 16.41),
            },
        ]
    )
    store = SimpleNamespace(
        wards_gdf=pd.DataFrame([ward]),
        pois_gdf=pois,
        companies_gdf=companies,
    )

    result = analyze_competitors(store, "cafe")

    assert result["total_competitors"] == 2
    assert {feature["id"] for feature in result["geojson"]["features"]} == {
        "poi-node-1",
        "company-way-1",
    }


def test_radius_analysis(client):
    # Central Hue (Truong Tien Bridge / Phu Hoi area)
    r = client.get("/api/analysis/radius", params={"lat": 16.4674, "lon": 107.5905, "radius_m": 1500, "business_type": "cafe"})
    assert r.status_code == 200
    data = r.json()
    assert data["radius_m"] == 1500
    assert data["distance_type"] == "straight_line_geodesic"
    assert data["poi_count"] > 0
    assert data["estimated_population"] > 0
    assert "2025" in data["population_estimation_method"]
    assert data["population_estimation_method"].endswith(".")
    from app.services.analytics import _build_catchment_utm, _estimate_area_weighted_population
    catchment_utm = _build_catchment_utm(
        store, lon=107.5905, lat=16.4674, radius_m=1500, travel_mode="radius"
    )[0]
    expected_population = int(round(_estimate_area_weighted_population(store, catchment_utm)))
    assert data["estimated_population"] == expected_population
    if store.population_grid is not None:
        assert "WorldPop 100 m" in data["population_estimation_method"]
    assert data["poi_count"] > 1500
    assert data["competitor_count"] > 200
    assert len(data["competitors"]) == min(data["competitor_count"], 80)
    assert data["buffer_coverage_pct"] == 100.0
    assert data["is_partially_outside_province"] is False
    assert len(data["intersecting_wards"]) >= 1
    assert data["buffer_geojson"]["type"] == "FeatureCollection"
    # Verify radius poi_count matches SpatialStore UTM projection query directly
    from app.services.analytics import _project_geometry
    from app.services.spatial_store import TO_UTM48N_TRANSFORMER
    buf_utm = _project_geometry(Point(107.5905, 16.4674), TO_UTM48N_TRANSFORMER).buffer(1500, quad_segs=48)
    assert data["poi_count"] == len(list(store.pois_utm_tree.query(buf_utm, predicate="intersects")))


def test_radius_places_returns_complete_exact_group_features(client):
    from app.services.analytics import _build_catchment_utm, _match_business_type
    from app.services.spatial_store import TO_UTM48N_TRANSFORMER
    from app.services.analytics import _project_geometry

    params = {"lat": 16.4674, "lon": 107.5905, "radius_m": 1500,
              "group": "competitors", "business_type": "cafe"}
    result = client.get("/api/analysis/radius-places", params=params).json()
    catchment = _build_catchment_utm(
        store, lon=params["lon"], lat=params["lat"], radius_m=params["radius_m"],
    )[0]
    pidx = list(store.pois_utm_tree.query(catchment, predicate="intersects"))
    cidx = list(store.companies_utm_tree.query(catchment, predicate="intersects"))
    pois = store.pois_gdf.iloc[pidx]
    comps = store.companies_gdf.iloc[cidx]
    from app.services.analytics import _resolved_companies
    canonical, _ = _resolved_companies(store)
    comps = comps.loc[comps.index.isin(canonical.index)]
    expected_pois, expected_comps, _ = _match_business_type(pois, comps, "cafe", resolved=True)
    expected_ids = {str(v) for v in expected_pois["id"]} | {str(v) for v in expected_comps["id"]}
    actual_ids = {f["properties"]["id"] for f in result["features"]}
    assert actual_ids == expected_ids
    assert len(actual_ids) > 80
    assert all(f["geometry"]["type"] == "Point" for f in result["features"])
    assert all(f["id"] == f["properties"]["id"] for f in result["features"])


@pytest.mark.parametrize("group,expected_count", [("competitors", 1), ("accommodation", 41), ("food_beverage", 97)])
def test_radius_places_vy_da_exact_ids(client, group, expected_count):
    from app.services.analytics import _build_catchment_utm, _match_business_type, _resolved_companies
    params = {"lat": 16.476453371060025, "lon": 107.60848957872574,
              "radius_m": 1000, "group": group}
    if group == "competitors":
        params["business_type"] = "pharmacy"
    response = client.get("/api/analysis/radius-places", params=params)
    assert response.status_code == 200
    catchment = _build_catchment_utm(store, lon=params["lon"], lat=params["lat"], radius_m=1000)[0]
    pidx = list(store.pois_utm_tree.query(catchment, predicate="intersects"))
    cidx = list(store.companies_utm_tree.query(catchment, predicate="intersects"))
    companies, _ = _resolved_companies(store)
    pois = store.pois_gdf.iloc[pidx]
    if group == "competitors":
        comps = store.companies_gdf.iloc[cidx].loc[lambda frame: frame.index.isin(companies.index)]
        pois, comps, _ = _match_business_type(pois, comps, "pharmacy", resolved=True)
        assert set(pois["name"]) == {"KidsCare Clinic"}
        expected = {str(value) for value in pois["id"]} | {str(value) for value in comps["id"]}
    else:
        from app.services.tourism import _clean_tourism_pois
        expected = {str(value) for value in _clean_tourism_pois(pois).loc[lambda frame: frame["category"] == group, "id"]}
    assert len(expected) == expected_count
    assert {feature["properties"]["id"] for feature in response.json()["features"]} == expected


@pytest.mark.parametrize("travel_mode", ["walk", "motorbike"])
def test_radius_places_uses_radius_travel_catchment(client, travel_mode):
    from app.services.analytics import _build_catchment_utm
    params = {"lat": 16.469621, "lon": 107.594159, "radius_m": 1000,
              "group": "food_beverage", "travel_mode": travel_mode, "travel_minutes": 10}
    result = client.get("/api/analysis/radius-places", params=params)
    assert result.status_code == 200
    catchment = _build_catchment_utm(
        store, lon=params["lon"], lat=params["lat"], radius_m=params["radius_m"],
        travel_mode=travel_mode, travel_minutes=10,
    )[0]
    from app.services.analytics import _clean_tourism_pois
    idxs = list(store.pois_utm_tree.query(catchment, predicate="intersects"))
    expected = _clean_tourism_pois(store.pois_gdf.iloc[idxs])
    expected = expected.loc[expected["category"] == "food_beverage"]
    assert {f["properties"]["id"] for f in result.json()["features"]} == {str(v) for v in expected["id"]}


def test_radius_rejects_out_of_province_point_and_flags_partial_border_coverage(client):
    outside = client.get("/api/analysis/radius", params={"lat": 16.5, "lon": 106.6, "radius_m": 1000, "business_type": "cafe"})
    assert outside.status_code == 400

    # Coastal Hue (Thuan An beach area): 5 km buffer extends into the sea outside the province polygon
    coastal = client.get("/api/analysis/radius", params={"lat": 16.565, "lon": 107.635, "radius_m": 5000, "business_type": "cafe"})
    assert coastal.status_code == 200
    coastal_data = coastal.json()
    assert coastal_data["is_partially_outside_province"] is True
    assert 0 < coastal_data["buffer_coverage_pct"] < 98.0
    assert coastal_data["coverage_note"]


def test_cross_layer_specific_poi_tag_prevents_broad_company_reclassification(client):
    pois = pd.DataFrame(
        [
            {
                "id": "poi_n_100",
                "osm_type": "node",
                "osm_id": 100,
                "name": "KFC Hue",
                "category": "food_beverage",
                "subcategory": "fast_food",
            },
            {
                "id": "poi_n_200",
                "osm_type": "node",
                "osm_id": 200,
                "name": "The Gioi Di Dong",
                "category": "retail_market",
                "subcategory": "mobile_phone",
            },
        ]
    )
    companies = pd.DataFrame(
        [
            {
                "id": "comp_n_100",
                "osm_type": "node",
                "osm_id": 100,
                "name": "KFC Hue",
                "industry": "Ẩm thực & F&B",
            },
            {
                "id": "comp_n_200",
                "osm_type": "node",
                "osm_id": 200,
                "name": "The Gioi Di Dong",
                "industry": "Thương mại & Bán lẻ",
            },
        ]
    )

    cafe_pois, cafe_comps, _ = _match_business_type(pois, companies, "cafe")
    conv_pois, conv_comps, _ = _match_business_type(pois, companies, "convenience")
    assert cafe_pois.empty and cafe_comps.empty
    assert conv_pois.empty and conv_comps.empty

    # Verify against real processed Hue dataset: fast-food chains must not appear as cafe competitors
    cafe_live = client.get("/api/analysis/competitors", params={"business_type": "cafe"}).json()
    live_names = {f["properties"]["name"].lower() for f in cafe_live["geojson"]["features"]}
    assert not any("kfc" in name or "lotteria" in name for name in live_names)


def test_radius_competitors_deduplicate_by_osm_type_and_id():
    ward_poly = Polygon([(107.58, 16.45), (107.60, 16.45), (107.60, 16.48), (107.58, 16.48)])
    wards_gdf = gpd.GeoDataFrame(
        [{"ward_code": "1", "name": "Ward", "population": 1000, "geometry": ward_poly}],
        crs="EPSG:4326",
    )
    pois_gdf = gpd.GeoDataFrame(
        [
            {
                "id": "poi_n_1",
                "osm_type": "node",
                "osm_id": 1,
                "name": "Cafe One",
                "category": "food_beverage",
                "category_vi": "Cafe",
                "subcategory": "cafe",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5905,
                "lat": 16.4674,
                "geometry": Point(107.5905, 16.4674),
            }
        ],
        crs="EPSG:4326",
    )
    companies_gdf = gpd.GeoDataFrame(
        [
            {
                "id": "comp_n_1",
                "osm_type": "node",
                "osm_id": 1,
                "name": "Cafe One",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5905,
                "lat": 16.4674,
                "geometry": Point(107.5905, 16.4674),
            },
            {
                "id": "comp_w_1",
                "osm_type": "way",
                "osm_id": 1,
                "name": "Cafe Two",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5906,
                "lat": 16.4675,
                "geometry": Point(107.5906, 16.4675),
            },
            {
                "id": "comp_custom_no_osm",
                "osm_type": None,
                "osm_id": None,
                "name": "Cafe Three",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5907,
                "lat": 16.4676,
                "geometry": Point(107.5907, 16.4676),
            },
        ],
        crs="EPSG:4326",
    )
    wards_utm = wards_gdf.to_crs("EPSG:32648")
    pois_utm = pois_gdf.to_crs("EPSG:32648")
    comps_utm = companies_gdf.to_crs("EPSG:32648")
    fake_store = SimpleNamespace(
        wards_gdf=wards_gdf,
        wards_utm_gdf=wards_utm,
        wards_utm_tree=STRtree(wards_utm.geometry.values),
        pois_gdf=pois_gdf,
        pois_utm_gdf=pois_utm,
        pois_utm_tree=STRtree(pois_utm.geometry.values),
        companies_gdf=companies_gdf,
        companies_utm_gdf=comps_utm,
        companies_utm_tree=STRtree(comps_utm.geometry.values),
    )

    result = analyze_radius(fake_store, lon=107.5905, lat=16.4674, radius_m=500, business_type="cafe")
    assert result["competitor_count"] == 3
    assert {item["id"] for item in result["competitors"]} == {
        "poi_n_1",
        "comp_w_1",
        "comp_custom_no_osm",
    }


def test_business_presets_endpoint(client):
    response = client.get("/api/analysis/presets")
    assert response.status_code == 200
    presets = response.json()["presets"]
    keys = {item["key"] for item in presets}
    assert keys == {
        "cafe",
        "restaurant",
        "homestay",
        "convenience",
        "pharmacy",
        "hotel",
        "bank",
        "education",
    }
    assert client.get(
        "/api/analysis/market-potential", params={"business_type": "hue_specialty"}
    ).status_code == 422
    hotel = next(item for item in presets if item["key"] == "hotel")
    assert hotel["default_weights"]["poi_density"] == 0.35
    assert sum(hotel["default_weights"].values()) == pytest.approx(1.0)
    for preset in presets:
        assert sum(preset["default_weights"].values()) == pytest.approx(1.0)

    # Tourism-specific presets return investor decision evidence (strength & main_risk)
    for bt in ("restaurant", "homestay"):
        mp = client.get("/api/analysis/market-potential", params={"business_type": bt})
        assert mp.status_code == 200
        top = mp.json()["rankings"][0]
        assert top["strength"]
        assert top["main_risk"]
        assert "accommodation_count" in top
        assert "attraction_count" in top

    # Explicitly named homestays tagged with OSM subcategory=hotel must be counted as homestay competitors
    homestay_comps = client.get("/api/analysis/competitors", params={"business_type": "homestay"}).json()
    hotel_sub_homestays = [
        f
        for f in homestay_comps["geojson"]["features"]
        if "homestay" in f["properties"]["name"].lower() and f["properties"].get("subcategory") == "hotel"
    ]
    assert len(hotel_sub_homestays) >= 10

    # Market potential attraction counts must match cleaned tourism overview counts (e.g. Thuan Hoa == 35)
    mp_cafe = client.get("/api/analysis/market-potential", params={"business_type": "cafe"}).json()
    tourism_overview = client.get("/api/tourism/overview").json()
    mp_th = next(r for r in mp_cafe["rankings"] if r["ward_code"] == "19789")
    tour_th = next(w for w in tourism_overview["wards"] if w["ward_code"] == "19789")
    assert mp_th["attraction_count"] == tour_th["attraction_count"]
    assert mp_th["accommodation_count"] == tour_th["accommodation_count"]


def test_market_potential(client):
    r = client.get(
        "/api/analysis/market-potential",
        params={"business_type": "cafe", "w_pop_density": 40, "w_poi_density": 25, "w_low_competition": 15, "w_road_access": 10, "w_business_activity": 10},
    )
    assert r.status_code == 200
    data = r.json()
    assert len(data["rankings"]) == 40
    assert data["rankings"][0]["market_potential_score"] >= data["rankings"][-1]["market_potential_score"]
    assert "heuristic" in data["methodology"]["limitations_disclaimer"].lower()
    assert all(row["poi_data_sufficient"] is (row["poi_count"] >= 5) for row in data["rankings"])
    sensitivity = data["sensitivity_analysis"]
    assert sensitivity["baseline_top_10"] == [
        row["ward_code"] for row in data["rankings"][:10]
    ]
    assert len(sensitivity["scenarios"]) == 10
    assert all(
        0 <= scenario["top_10_overlap_count"] <= 10
        for scenario in sensitivity["scenarios"]
    )
    assert "geojson" not in data

    baseline = client.get(
        "/api/analysis/market-potential",
        params={"business_type": "cafe"},
    ).json()
    assert baseline["rankings"][0]["ward_name"] == "Phường Thuận Hóa"
    assert 0 <= baseline["rankings"][0]["market_potential_score"] <= 100
    top = baseline["rankings"][0]
    assert top["market_potential_score"] == pytest.approx(
        _score_from_components(top, baseline["weights"]), abs=0.02
    )
    assert top["rank"] == 1
    assert all(
        row["market_potential_score"] >= following["market_potential_score"]
        for row, following in zip(baseline["rankings"], baseline["rankings"][1:])
    )


def test_refreshed_dataset_named_places_and_direct_restaurant_counts(client):
    king_laptop = store.pois_gdf.loc[
        store.pois_gdf["name"].fillna("").str.casefold().eq("king laptop")
    ]
    assert len(king_laptop) == 1
    assert king_laptop.iloc[0]["category"] != "food_beverage"
    assert king_laptop.iloc[0]["subcategory"] != "restaurant"

    oc_cay = store.pois_gdf.loc[
        store.pois_gdf["name"].fillna("").str.casefold().eq("ốc cay")
        & store.pois_gdf["address"].fillna("").str.contains("Hồ Đắc Di", case=False)
    ]
    assert len(oc_cay) == 1
    assert oc_cay.iloc[0]["address"] == "3 Kiệt 38 Hồ Đắc Di"

    response = client.get("/api/analysis/competitors", params={"business_type": "restaurant"})
    assert response.status_code == 200
    features = response.json()["geojson"]["features"]
    ids = {feature["properties"]["id"] for feature in features}
    assert oc_cay.iloc[0]["id"] in ids
    assert king_laptop.iloc[0]["id"] not in ids
    assert all(
        feature["properties"].get("subcategory") not in {"bar", "pub"}
        for feature in features
    )


def test_indirect_competitors_are_genuine_substitutes_and_hue_specialty_merged(client):
    from app.services.business_segments import has_indirect_competitors

    assert not has_indirect_competitors("restaurant")
    assert has_indirect_competitors("cafe")
    assert has_indirect_competitors("convenience")

    # Restaurant has zero indirect competitors city-wide and within radius.
    rest_city = client.get(
        "/api/analysis/competitors",
        params={"business_type": "restaurant", "competition_level": "indirect"},
    )
    assert rest_city.status_code == 200
    assert rest_city.json()["competition_counts"]["indirect"] == 0
    assert rest_city.json()["geojson"]["features"] == []

    rest_radius = client.get(
        "/api/analysis/radius",
        params={"lat": 16.4674, "lon": 107.5905, "radius_m": 1500, "business_type": "restaurant"},
    )
    assert rest_radius.status_code == 200
    assert rest_radius.json()["competition_counts"]["indirect"] == 0

    samples = pd.DataFrame([
        ("food_beverage", "cafe", "Cà Phê Muối"),
        ("food_beverage", "cafe", "Trà Sữa Gong Cha"),
        ("food_beverage", "bar", "Brown Eyes Bar"),
        ("food_beverage", "ice_cream", "Mixue"),
        ("food_beverage", "restaurant", "Cơm Hến Hoa Đông"),
        ("retail_market", "bakery", "Tiệm Bánh Mì"),
        ("retail_market", "beverages", "Royaltea"),
        ("retail_market", "beverages", "Quan Kim ca phe"),
        ("retail_market", "marketplace", "Chợ Đông Ba"),
        ("retail_market", "mall", "Aeon Mall Huế"),
        ("retail_market", "greengrocer", "Sạp Rau Sạch"),
        ("retail_market", "department_store", "Bách Hóa Tổng Hợp"),
        ("food_beverage", "restaurant", "Mộc mỹ nghệ hợp thành"),
    ], columns=["category", "subcategory", "name"])

    assert classify_competition(samples, "restaurant").tolist() == [
        "unrelated", "unrelated", "unrelated", "unrelated", "direct",
        "unrelated", "unrelated", "unrelated", "unrelated", "unrelated",
        "unrelated", "unrelated", "unrelated",
    ]
    assert classify_competition(samples, "cafe").tolist() == [
        "direct", "direct", "unrelated", "indirect", "unrelated",
        "unrelated", "unrelated", "direct", "unrelated", "unrelated",
        "unrelated", "unrelated", "unrelated",
    ]
    assert classify_competition(samples, "convenience").tolist() == [
        "unrelated", "unrelated", "unrelated", "unrelated", "unrelated",
        "unrelated", "unrelated", "unrelated", "indirect", "indirect",
        "indirect", "indirect", "unrelated",
    ]

    # City-wide cafe indirect competitors must only be desserts (no restaurant/bar).
    cafe_indirect = client.get(
        "/api/analysis/competitors",
        params={"business_type": "cafe", "competition_level": "indirect"},
    )
    assert cafe_indirect.status_code == 200
    for feature in cafe_indirect.json()["geojson"]["features"]:
        assert feature["properties"].get("subcategory") == "ice_cream"

    # City-wide convenience indirect competitors exclude bakery/beverages.
    conv_indirect = client.get(
        "/api/analysis/competitors",
        params={"business_type": "convenience", "competition_level": "indirect"},
    )
    assert conv_indirect.status_code == 200
    for feature in conv_indirect.json()["geojson"]["features"]:
        assert feature["properties"].get("subcategory") not in {"bakery", "beverages", "butcher"}

    # Real Hue specialty eatery POI is now classified directly as restaurant.
    ba_dong = store.pois_gdf.loc[
        store.pois_gdf["name"].fillna("").str.contains("Bún Bò Bà Dông", case=False, na=False)
    ]
    assert len(ba_dong) >= 1
    assert (classify_competition(ba_dong, "restaurant") == "direct").all()


def test_all_ward_population_totals_are_consistent_with_active_source(client):
    response = client.get("/api/population")
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 40
    assert {str(row["ward_code"]) for row in items} == set(store.wards_gdf["ward_code"].astype(str))
    population_by_code = store.wards_gdf.set_index("ward_code")["population"].astype(int).to_dict()
    assert all(int(row["population"]) == population_by_code[str(row["ward_code"])] for row in items)
    source_types = store.wards_gdf.set_index("ward_code")["data_type"].astype(str).to_dict()
    assert all(row["data_type"] == source_types[str(row["ward_code"])] for row in items)
    if Path(settings.processed_data_dir, "population_grid.npz").is_file():
        assert store.population_grid is not None
        for ward in store.wards_utm_gdf.itertuples():
            estimate = store.population_grid.estimate(ward.geometry, str(ward.ward_code))
            assert estimate == pytest.approx(ward.population, abs=0.01)


def test_population_fallback_without_grid(client, monkeypatch):
    monkeypatch.setattr(store, "population_grid", None)
    response = client.get("/api/analysis/radius", params={
        "lat": 16.4674, "lon": 107.5905, "radius_m": 1500, "business_type": "cafe",
    })
    assert response.status_code == 200
    assert "tỷ trọng diện tích" in response.json()["population_estimation_method"]
    assert response.json()["estimated_population"] == 79875


def test_unified_search(client):
    r = client.get("/api/search", params={"q": "Thuan Hoa"})
    assert r.status_code == 200
    data = r.json()
    assert data["total"] > 0
    assert any(item["type"] == "ward" and "Thuận Hóa" in item["name"] for item in data["results"])


def test_search_supports_dai_noi_alias(client):
    response = client.get("/api/search", params={"q": "Đại Nội"})
    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) >= 1
    assert results[0]["id"] == "poi_n_5182931945"
    assert results[0]["name"] == "Hoàng Thành Huế"
    assert "Đại Nội" in results[0]["subtitle"]


def test_tripmap_thuy_tien_search_and_restaurant_radius_provenance(client):
    expected_id = "poi_tripmap_bbf7ab6a"
    for query in ("Thùy Tiên", "Thủy Tiên"):
        response = client.get("/api/search", params={"q": query})
        assert response.status_code == 200
        first_page = response.json()["results"]
        match = next((item for item in first_page if item["id"] == expected_id), None)
        assert match is not None
        assert match["name"] == "Nhà Hàng Thủy Tiên"
        assert match["source"].startswith("Tripmap")
        assert match["source_ref"].endswith("restaurant-nha_hang_thuy_tien-bbf7ab6a-phuong_kim_tra.html")

    radius = client.get(
        "/api/analysis/radius",
        params={
            "lat": 16.4851326,
            "lon": 107.5166085,
            "radius_m": 100,
            "business_type": "restaurant",
        },
    )
    assert radius.status_code == 200
    result = radius.json()
    assert result["competitor_count"] == len(result["competitors"])
    target = next(item for item in result["competitors"] if item["id"] == expected_id)
    assert target["name"] == "Nhà Hàng Thủy Tiên"
    assert target["address"] == "Tổ dân phố Phụ Ổ, Phường Kim Trà, Huế"
    assert target["source"].startswith("Tripmap")
    assert target["source_ref"].endswith("restaurant-nha_hang_thuy_tien-bbf7ab6a-phuong_kim_tra.html")


def test_search_does_not_starve_companies_with_poi_matches(client):
    response = client.get("/api/search", params={"q": "hue", "limit": 20})
    assert response.status_code == 200
    results = response.json()["results"]
    poi_count = sum(result["type"] == "poi" for result in results)
    company_count = sum(result["type"] == "company" for result in results)
    assert company_count > 0
    assert poi_count <= company_count * 2


def test_tourism_reports_map_counts_only(client):
    response = client.get("/api/tourism/overview").json()
    wards = response["wards"]
    assert len(wards) == 40
    assert response["landmarks_geojson"]["features"]
    assert sum(w["tourism_poi_count"] for w in wards) == response["kpis"]["total_tourism_pois"]
    assert max(w["poi_index"] for w in wards) == 100
    for w in wards:
        assert w["tourism_poi_count"] == sum(w[k] for k in ("food_count", "accommodation_count", "attraction_count"))
        assert "estimated_tourist_spending_bn" not in w
        assert 0 <= w["poi_index"] <= 100


@pytest.mark.parametrize("business", ["cafe", "hotel", "pharmacy"])
def test_radius_without_financial_defaults(client, business):
    r = client.get("/api/analysis/radius", params={
        "lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": business,
    }).json()
    assert r["center_ward_code"] == "19789"
    assert r["tourism_context"]["nearby_accommodations"] > 0
    assert len(r["tourism_context"]["nearest_landmarks"]) == 3
    assert "estimated_monthly_total_spending_bn" not in r["tourism_context"]
    assert "unit_economics" not in r


def test_radar_matrix(client):
    rows = client.get("/api/analysis/opportunity-radar").json()["rows"]
    supported = {"cafe", "restaurant", "homestay", "hotel", "convenience"}
    assert all("finance_defaults" not in p for p in client.get("/api/analysis/presets").json()["presets"])
    codes = {w["properties"]["ward_code"] for w in client.get("/api/wards").json()["features"]}
    assert len(rows) == len(codes) * len(supported)
    assert {(r["ward_code"], r["business"]) for r in rows} == {(c, b) for c in codes for b in supported}
    assert all("economics" not in r for r in rows)
    assert client.get("/api/analysis/opportunity-radar").json()["rows"] == rows
    cafe = client.get("/api/analysis/market-potential?business_type=cafe").json()["rankings"][0]
    row = next(r for r in rows if r["ward_code"] == cafe["ward_code"] and r["business"] == "cafe")
    assert row["market_potential_score"] == cafe["market_potential_score"]
    assert "budget_fit" not in cafe


def test_openapi_schemas_and_radar_components(client):
    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    schemas = openapi.json()["components"]["schemas"]
    expected_schemas = {
        "OpportunityRadarResponse",
        "MarketPotentialResponse",
        "RadiusAnalysisResponse",
        "TourismOverviewResponse",
        "CompetitorsResponse",
        "ProvinceStatisticsResponse",
        "WardStatisticsResponse",
        "SearchResponse",
    }
    assert expected_schemas.issubset(schemas.keys())

    radar_resp = client.get("/api/analysis/opportunity-radar")
    assert radar_resp.status_code == 200
    rows = radar_resp.json()["rows"]
    assert len(rows) > 0
    component_keys = {
        "pop_density",
        "poi_density",
        "low_competition",
        "road_access",
        "business_activity",
    }
    for row in rows:
        components = row["components"]
        assert set(components.keys()) == component_keys
        for val in components.values():
            assert isinstance(val, (int, float))
            assert 0 <= val <= 100

    assert client.get("/api/metadata/filters").status_code == 200
    assert client.get("/api/analysis/business-concentration").status_code == 200
    assert client.get("/api/population").status_code == 200
    assert client.get("/api/wards/19789").status_code == 200
    assert client.get("/api/roads", params={"page_size": 50}).status_code == 200
    assert client.get("/api/pois", params={"page_size": 50}).status_code == 200
    assert client.get("/api/companies", params={"page_size": 50}).status_code == 200


def test_market_potential_partial_weight_override_uses_percentage_scale(client):
    baseline = client.get(
        "/api/analysis/market-potential",
        params={"business_type": "cafe"},
    ).json()
    partial = client.get(
        "/api/analysis/market-potential",
        params={"business_type": "cafe", "w_pop_density": 30},
    )
    assert partial.status_code == 200
    data = partial.json()
    assert data["weights"]["pop_density"] == pytest.approx(0.30)
    assert data["weights"] == baseline["weights"]
    assert data["rankings"][0]["ward_name"] == baseline["rankings"][0]["ward_name"]
    top = data["rankings"][0]
    assert top["market_potential_score"] == pytest.approx(
        _score_from_components(top, data["weights"]), abs=0.02
    )
    assert (
        data["rankings"][0]["market_potential_score"]
        == baseline["rankings"][0]["market_potential_score"]
    )


def test_market_potential_rejects_invalid_business_type(client):
    response = client.get(
        "/api/analysis/market-potential",
        params={"business_type": "bogus"},
    )
    assert response.status_code == 422


def test_data_quality_endpoint_and_all_openapi_get_schemas(client):
    dq = client.get("/api/data-quality")
    assert dq.status_code == 200
    dq_body = dq.json()
    assert isinstance(dq_body["integrity_checks"], dict)
    assert dq_body["integrity_checks"]
    assert dq_body["all_checks_passed"] is True
    cross_layer = dq_body["cross_layer_osm_entities"]
    assert {
        "poi_company_overlap_count", "unique_entity_count", "identity_key",
        "market_score_counting_policy", "cross_layer_osm_overlap_count",
        "cross_layer_spatial_overlap_count", "cross_layer_overlap_count",
    } == set(cross_layer)
    assert cross_layer["cross_layer_overlap_count"] == (
        cross_layer["cross_layer_osm_overlap_count"]
        + cross_layer["cross_layer_spatial_overlap_count"]
    )

    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    doc = openapi.json()
    schemas = doc["components"]["schemas"]
    assert {
        "DataQualityResponse",
        "PlacePhotoItem",
        "PlacePhotosResponse",
        "GeoJSONPoint",
        "GeoJSONMultiPoint",
        "GeoJSONLineString",
        "GeoJSONMultiLineString",
        "GeoJSONPolygon",
        "GeoJSONMultiPolygon",
        "GeoJSONGeometryCollection",
        "GeoJSONMeta",
        "GeoJSONFeatureModel",
        "GeoJSONResponse",
    }.issubset(schemas.keys())

    api_get_ops = [
        (path, op)
        for path, methods in doc["paths"].items()
        if path.startswith("/api/")
        for method, op in methods.items()
        if method.lower() == "get"
    ]
    assert len(api_get_ops) == 22
    for path, op in api_get_ops:
        schema = (
            op.get("responses", {})
            .get("200", {})
            .get("content", {})
            .get("application/json", {})
            .get("schema", {})
        )
        assert schema, f"Missing 200 response schema for GET {path}"
        assert "$ref" in schema, f"Expected named 200 response schema for GET {path}, got {schema}"


def test_geojson_discriminated_union_validation_and_live_endpoints(client):
    invalid_geometries = [
        {"type": "Point"},
        {"type": "Point", "coordinates": "oops"},
        {"type": "Point", "coordinates": [True, "2"]},
        {"type": "Point", "coordinates": [False, 16.5]},
        {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1]]]},
        {"type": "MultiPolygon", "coordinates": [[[[0, 0], [1, 0], [1, 1], [0, 1]]]]},
        {"type": "GeometryCollection", "geometries": [{"bad": 2}]},
    ]
    for bad_geom in invalid_geometries:
        with pytest.raises(ValidationError):
            GeoJSONFeatureModel(type="Feature", properties={}, geometry=bad_geom)

    valid_geometries = [
        {"type": "Point", "coordinates": [107, 16.5]},
        {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]},
    ]
    for good_geom in valid_geometries:
        model = GeoJSONFeatureModel(type="Feature", properties={}, geometry=good_geom)
        assert model.geometry is not None

    endpoints = [
        ("/api/province", None),
        ("/api/wards", None),
        ("/api/roads", {"page_size": 50}),
        ("/api/pois", {"page_size": 50}),
        ("/api/companies", {"page_size": 50}),
        ("/api/tourism/overview", None),
        ("/api/analysis/competitors", {"business_type": "cafe"}),
        ("/api/analysis/radius", {"lat": 16.4674, "lon": 107.5905, "radius_m": 1000}),
    ]
    for path, params in endpoints:
        resp = client.get(path, params=params)
        assert resp.status_code == 200, f"GET {path} failed with {resp.status_code}"


def test_radius_isochrones_walk_motorbike_and_fallback(client):
    # Pho Tay & Dai Noi centers
    pho_tay = {"lat": 16.469621, "lon": 107.594159}
    dai_noi = {"lat": 16.4698, "lon": 107.5775}

    for label, pt in (("pho_tay", pho_tay), ("dai_noi", dai_noi)):
        r_walk = client.get(
            "/api/analysis/radius",
            params={**pt, "radius_m": 1000, "business_type": "cafe", "travel_mode": "walk"},
        )
        assert r_walk.status_code == 200, label
        wdata = r_walk.json()
        assert wdata["travel_mode"] == "walk"
        assert wdata["travel_minutes"] == 10
        assert wdata["distance_type"] == "network_isochrone_walk"
        assert "OSM" in wdata["distance_note"]
        wfeat = wdata["buffer_geojson"]["features"][0]
        wmodel = GeoJSONFeatureModel(**wfeat)
        assert wmodel.geometry.type in ("Polygon", "MultiPolygon")
        assert shape(wfeat["geometry"]).is_valid

        r_moto = client.get(
            "/api/analysis/radius",
            params={**pt, "radius_m": 1000, "business_type": "cafe", "travel_mode": "motorbike", "travel_minutes": 10},
        )
        assert r_moto.status_code == 200, label
        mdata = r_moto.json()
        assert mdata["travel_mode"] == "motorbike"
        assert mdata["travel_minutes"] == 10
        assert mdata["distance_type"] == "network_isochrone_motorbike"
        assert "1 chiều" in mdata["distance_note"]
        mfeat = mdata["buffer_geojson"]["features"][0]
        mmodel = GeoJSONFeatureModel(**mfeat)
        assert mmodel.geometry.type in ("Polygon", "MultiPolygon")
        assert shape(mfeat["geometry"]).is_valid
        assert mdata["area_km2"] > wdata["area_km2"]

    # Remote rural point inside Hue province far from mapped roads (>1500 m snap distance)
    store.ensure_road_network()
    prov_geom = store.province_gdf.geometry.iloc[0]
    remote_pt = None
    # Search grid in mountainous SW/W Hue for a point inside province with snap_dist > 1500m
    from shapely.geometry import Point as _Pt
    from app.services.analytics import _project_geometry
    from app.services.spatial_store import TO_UTM48N_TRANSFORMER

    for lat in [16.15, 16.20, 16.25, 16.30, 16.35]:
        for lon in [107.15, 107.25, 107.35, 107.45, 107.55, 107.65]:
            p = _Pt(lon, lat)
            if not prov_geom.covers(p):
                continue
            p_utm = _project_geometry(p, TO_UTM48N_TRANSFORMER)
            nidx = int(store.road_snap_tree.nearest(p_utm))
            d = float(p_utm.distance(_Pt(store.road_node_coords[store.road_snap_nodes[nidx]])))
            if d > 1500.0:
                remote_pt = (lat, lon)
                break
        if remote_pt:
            break

    assert remote_pt is not None, "Expected at least one remote point inside Hue province >1500m from roads"
    r_fb = client.get(
        "/api/analysis/radius",
        params={"lat": remote_pt[0], "lon": remote_pt[1], "radius_m": 1000, "travel_mode": "walk", "travel_minutes": 10},
    )
    assert r_fb.status_code == 200
    fb_data = r_fb.json()
    assert fb_data["distance_type"] == "fallback_radius_walk"
    assert fb_data["isochrone_fallback"] is True
    assert "thưa dữ liệu" in fb_data["distance_note"]
    assert shape(fb_data["buffer_geojson"]["features"][0]["geometry"]).is_valid


def test_radius_location_intelligence_fields(client):
    r_cafe = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 1000, "business_type": "cafe"},
    )
    assert r_cafe.status_code == 200
    data = r_cafe.json()
    assert data["travel_mode"] == "radius"
    assert data["travel_minutes"] is None
    assert data["road_context"] is not None
    rc = data["road_context"]
    assert rc["road_class"]
    assert rc["road_class_vi"]
    assert isinstance(rc["oneway"], bool)
    assert rc["distance_m"] >= 0

    anchors = data["synergy_anchors"]
    assert len(anchors) == 4
    assert [a["key"] for a in anchors] == ["lodging", "education", "finance_office", "heritage"]
    assert all(isinstance(a["count"], int) and a["count"] >= 0 for a in anchors)

    dna = data["location_dna"]
    assert 2 <= len(dna) <= 4
    assert len(dna) == len(set(dna))

    assert data["competitor_count"] > 0
    assert data["residents_per_competitor"] == int(round(data["estimated_population"] / data["competitor_count"]))

    r_no_bt = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 1000},
    ).json()
    assert r_no_bt["residents_per_competitor"] is None

    r_pharm = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 1000, "business_type": "pharmacy"},
    ).json()
    assert [a["key"] for a in r_pharm["synergy_anchors"]] == ["healthcare", "markets", "education", "finance_office"]


def test_compare_overlap_endpoint_and_validation(client):
    # Overlapping pair (Pho Tay & Truong Tien Bridge)
    r_near = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "Phố Tây", "lat": 16.469621, "lon": 107.594159},
                {"label": "Cầu Trường Tiền", "lat": 16.4674, "lon": 107.5905},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r_near.status_code == 200
    near = r_near.json()
    assert near["site_count"] == 2
    assert near["travel_mode"] == "radius"
    assert near["travel_minutes"] is None
    assert near["net_area_km2"] <= near["sum_area_km2"]
    assert near["overlap_area_km2"] > 0
    assert near["overlap_pct"] > 0
    assert near["net_estimated_population"] <= near["sum_estimated_population"]
    assert len(near["pairs"]) == 1
    assert near["pairs"][0]["from_label"] == "Phố Tây"
    assert near["pairs"][0]["to_label"] == "Cầu Trường Tiền"
    assert near["assessment"] == "Trùng nhiều — cân nhắc tránh tự giành khách"

    # Disjoint pair (central Hue vs Lang Co / southern Hue)
    r_far = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "Trung tâm", "lat": 16.4674, "lon": 107.5905},
                {"label": "Lăng Cô", "lat": 16.235, "lon": 108.080},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r_far.status_code == 200
    far = r_far.json()
    assert far["overlap_pct"] == 0.0
    assert far["net_area_km2"] == pytest.approx(far["sum_area_km2"], abs=0.01)
    assert far["assessment"] == "Ít trùng vùng khách — độ phủ tốt"

    # 3 sites with motorbike isochrone
    r_3 = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "Phố Tây", "lat": 16.469621, "lon": 107.594159},
                {"label": "Đại Nội", "lat": 16.4698, "lon": 107.5775},
                {"label": "An Cựu", "lat": 16.453, "lon": 107.603},
            ],
            "travel_mode": "motorbike",
            "travel_minutes": 10,
        },
    )
    assert r_3.status_code == 200
    d3 = r_3.json()
    assert d3["site_count"] == 3
    assert d3["travel_mode"] == "motorbike"
    assert d3["travel_minutes"] == 10
    assert len(d3["pairs"]) == 3
    assert d3["net_area_km2"] <= d3["sum_area_km2"]

    # Out-of-province returns 400
    r_out = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "Huế", "lat": 16.4674, "lon": 107.5905},
                {"label": "Ngoài tỉnh", "lat": 16.5, "lon": 106.6},
            ],
        },
    )
    assert r_out.status_code == 400

    # < 2 and > 3 sites return 422
    r_1 = client.post(
        "/api/analysis/compare-overlap",
        json={"sites": [{"label": "Một điểm", "lat": 16.4674, "lon": 107.5905}]},
    )
    assert r_1.status_code == 422

    r_4 = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": f"S{i}", "lat": 16.46 + i * 0.005, "lon": 107.59}
                for i in range(4)
            ],
        },
    )
    assert r_4.status_code == 422

    # OpenAPI schema registration
    doc = client.get("/openapi.json").json()
    post_op = doc["paths"]["/api/analysis/compare-overlap"]["post"]
    schema = post_op["responses"]["200"]["content"]["application/json"]["schema"]
    assert schema["$ref"].endswith("/CompareOverlapResponse")


def test_residents_per_competitor_on_competitors_and_market_potential(client):
    comps = client.get("/api/analysis/competitors", params={"business_type": "cafe"}).json()
    for row in comps["by_ward"]:
        if row["competitor_count"] > 0:
            assert row["residents_per_competitor"] == int(round(row["population"] / row["competitor_count"]))
        else:
            assert row["residents_per_competitor"] is None

    mp = client.get("/api/analysis/market-potential", params={"business_type": "cafe"}).json()
    for row in mp["rankings"]:
        if row["sector_competitors"] > 0:
            assert row["residents_per_competitor"] == int(round(row["population"] / row["sector_competitors"]))
        else:
            assert row["residents_per_competitor"] is None


def test_round2_h1_closed_oneway_loop_orientation():
    from shapely.geometry import LineString
    from app.services.spatial_store import SpatialStore

    # Closed square roundabout centered near Hue in UTM 48N (A->B->C->D->A)
    # Note: unary_union splits the ring at seam A too, producing closing segment D->A
    # where endpoint project(A) == 0.0 previously flipped orientation backwards.
    cx, cy = 776000.0, 1822000.0
    a, b, c, d = (cx, cy), (cx + 100.0, cy), (cx + 100.0, cy + 100.0), (cx, cy + 100.0)
    ring_utm = LineString([a, b, c, d, a])
    feeder_east = LineString([b, (cx + 200.0, cy)])
    feeder_west = LineString([d, (cx - 100.0, cy + 100.0)])

    for ow_val, expect_forward in (("yes", True), ("-1", False)):
        s = SpatialStore()
        roads_utm = gpd.GeoDataFrame(
            [
                {"road_id": "ring", "name": "Roundabout", "road_class": "main", "oneway": ow_val, "geometry": ring_utm},
                {"road_id": "fe", "name": "Feeder E", "road_class": "main", "oneway": "", "geometry": feeder_east},
                {"road_id": "fw", "name": "Feeder W", "road_class": "main", "oneway": "", "geometry": feeder_west},
            ],
            crs="EPSG:32648",
        )
        s.roads_gdf = roads_utm.to_crs("EPSG:4326")
        s.ensure_road_network()

        key_to_nid = {
            (round(x, 1), round(y, 1)): nid for nid, (x, y) in enumerate(s.road_node_coords)
        }
        nid_a = key_to_nid[(round(a[0], 1), round(a[1], 1))]
        nid_b = key_to_nid[(round(b[0], 1), round(b[1], 1))]
        nid_d = key_to_nid[(round(d[0], 1), round(d[1], 1))]

        inbound = {nid: {nbr for nbr, *_ in s.adj_moto_inbound[nid]} for nid in (nid_a, nid_b, nid_d)}
        # Forward along ring is A->B, B->C->D, D->A; adj_moto_inbound reverses edge direction.
        assert (nid_a in inbound[nid_b]) is expect_forward
        assert (nid_b in inbound[nid_a]) is (not expect_forward)
        assert (nid_b in inbound[nid_d]) is expect_forward
        assert (nid_d in inbound[nid_b]) is (not expect_forward)
        assert (nid_d in inbound[nid_a]) is expect_forward
        assert (nid_a in inbound[nid_d]) is (not expect_forward)


def test_round2_h2_m4_access_time_and_radius_independent_fallback(client):
    r_walk = client.get(
        "/api/analysis/radius",
        params={"lat": 16.15, "lon": 107.28, "radius_m": 1000, "travel_mode": "walk", "travel_minutes": 5},
    )
    assert r_walk.status_code == 200
    wdata = r_walk.json()
    assert wdata["isochrone_fallback"] is True
    assert wdata["distance_type"] == "fallback_radius_walk"

    r_moto_500 = client.get(
        "/api/analysis/radius",
        params={"lat": 16.15, "lon": 107.19, "radius_m": 500, "travel_mode": "motorbike", "travel_minutes": 5},
    )
    r_moto_5000 = client.get(
        "/api/analysis/radius",
        params={"lat": 16.15, "lon": 107.19, "radius_m": 5000, "travel_mode": "motorbike", "travel_minutes": 5},
    )
    assert r_moto_500.status_code == 200
    assert r_moto_5000.status_code == 200
    m500 = r_moto_500.json()
    m5000 = r_moto_5000.json()
    assert m500["isochrone_fallback"] is True
    assert m5000["isochrone_fallback"] is True
    assert m500["distance_type"] == "fallback_radius_motorbike"
    assert m5000["distance_type"] == "fallback_radius_motorbike"
    assert m500["area_km2"] == m5000["area_km2"]


def test_round2_m2_isochrone_strict_monotonicity_astra_node(client):
    pt = {"lat": 16.57114994, "lon": 107.57703381}
    for mode in ("walk", "motorbike"):
        results = {}
        for mins in (5, 10, 15):
            resp = client.get(
                "/api/analysis/radius",
                params={**pt, "radius_m": 1000, "travel_mode": mode, "travel_minutes": mins},
            )
            assert resp.status_code == 200, (mode, mins)
            results[mins] = resp.json()
            assert results[mins]["isochrone_fallback"] is False
            assert results[mins]["distance_type"] == f"network_isochrone_{mode}"
            assert shape(results[mins]["buffer_geojson"]["features"][0]["geometry"]).is_valid

        assert results[5]["area_km2"] <= results[10]["area_km2"] <= results[15]["area_km2"]
        assert (
            results[5]["estimated_population"]
            <= results[10]["estimated_population"]
            <= results[15]["estimated_population"]
        )


def test_round2_h3_m7_compare_overlap_normalization_and_validation(client):
    # 2 identical sites -> 100.0%
    r2 = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "A", "lat": 16.469621, "lon": 107.594159},
                {"label": "B", "lat": 16.469621, "lon": 107.594159},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["overlap_pct"] == 100.0
    assert d2["has_fallback"] is False
    assert d2["overlap_method_note"]
    assert d2["assessment"] == "Trùng nhiều — cân nhắc tránh tự giành khách"

    # 3 identical sites -> 100.0%
    r3 = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "A", "lat": 16.469621, "lon": 107.594159},
                {"label": "B", "lat": 16.469621, "lon": 107.594159},
                {"label": "C", "lat": 16.469621, "lon": 107.594159},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r3.status_code == 200
    d3 = r3.json()
    assert d3["overlap_pct"] == 100.0
    assert d3["has_fallback"] is False

    # Disjoint -> 0.0%
    r_far = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "Trung tâm", "lat": 16.4674, "lon": 107.5905},
                {"label": "Lăng Cô", "lat": 16.235, "lon": 108.080},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r_far.status_code == 200
    assert r_far.json()["overlap_pct"] == 0.0

    # Blank and duplicate labels -> 422
    for bad_sites in (
        [{"label": "", "lat": 16.4674, "lon": 107.5905}, {"label": "B", "lat": 16.4696, "lon": 107.5941}],
        [{"label": "   ", "lat": 16.4674, "lon": 107.5905}, {"label": "B", "lat": 16.4696, "lon": 107.5941}],
        [{"label": "Trùng", "lat": 16.4674, "lon": 107.5905}, {"label": " Trùng ", "lat": 16.4696, "lon": 107.5941}],
    ):
        resp = client.post("/api/analysis/compare-overlap", json={"sites": bad_sites})
        assert resp.status_code == 422


def test_round2_h4_synergy_anchor_dedup_and_labels(client):
    from app.services.analytics import _compute_synergy_anchors

    pois = pd.DataFrame([{"id": "poi_n_123", "category": "finance", "subcategory": "bank"}])
    comps = pd.DataFrame([{"id": "comp_n_123", "industry": "Tài chính"}])
    _, counts = _compute_synergy_anchors(pois, comps, "cafe")
    assert counts["finance_office"] == 1

    # Also verify empty pois_in safety
    _, empty_counts = _compute_synergy_anchors(pois.iloc[0:0], comps, "cafe")
    assert empty_counts["finance_office"] == 1

    r = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "cafe"},
    )
    assert r.status_code == 200
    anchors = {a["key"]: a for a in r.json()["synergy_anchors"]}
    assert anchors["finance_office"]["count"] >= 0
    assert anchors["finance_office"]["label"] == "Ngân hàng & Doanh nghiệp"
    assert anchors["education"]["label"] == "Cơ sở giáo dục"
    assert anchors["lodging"]["label"] == "Lưu trú gần đây"
    assert anchors["heritage"]["label"] == "Di tích & tham quan"

    r_pharm = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "pharmacy"},
    ).json()
    p_anchors = {a["key"]: a for a in r_pharm["synergy_anchors"]}
    assert p_anchors["markets"]["label"] == "Chợ & Siêu thị"
    assert p_anchors["healthcare"]["label"] == "Bệnh viện & phòng khám"


def test_round2_m1_thuan_an_province_coverage_and_note(client):
    r = client.get(
        "/api/analysis/radius",
        params={"lat": 16.565, "lon": 107.635, "radius_m": 1000, "travel_mode": "walk", "travel_minutes": 30},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["buffer_coverage_pct"] >= 99.0
    assert data["is_partially_outside_province"] is False

    coastal = client.get(
        "/api/analysis/radius",
        params={"lat": 16.565, "lon": 107.635, "radius_m": 5000, "business_type": "cafe"},
    ).json()
    assert coastal["is_partially_outside_province"] is True
    assert "vùng khảo sát" in coastal["coverage_note"]
    assert "vòng tròn" not in coastal["coverage_note"]


def test_round2_m3_metric_nearest_road_lookup():
    from shapely.geometry import LineString
    from app.services.spatial_store import SpatialStore
    from app.services.analytics import _compute_road_context, _project_geometry
    from app.services.spatial_store import TO_UTM48N_TRANSFORMER

    center_lon, center_lat = 107.59, 16.46
    center_utm = _project_geometry(Point(center_lon, center_lat), TO_UTM48N_TRANSFORMER)
    cx, cy = center_utm.x, center_utm.y

    # Road at 1050m east (outside old 0.008 deg ~850m box)
    s_far = SpatialStore()
    s_far.roads_gdf = gpd.GeoDataFrame(
        [{"name": "Far Rd", "road_class": "national", "road_class_vi": "Quốc lộ", "oneway": "", "geometry": LineString([(cx + 1050.0, cy - 50.0), (cx + 1050.0, cy + 50.0)])}],
        crs="EPSG:32648",
    ).to_crs("EPSG:4326")
    rc_far = _compute_road_context(s_far, center_lon, center_lat, center_utm)
    assert rc_far is not None
    assert rc_far["nearest_road_name"] == "Far Rd"
    assert rc_far["distance_m"] == pytest.approx(1050.0, abs=1.0)

    # 225m due north beats 289.9m diagonal (~205m, 205m)
    s_cmp = SpatialStore()
    s_cmp.roads_gdf = gpd.GeoDataFrame(
        [
            {"name": "Diag Rd", "road_class": "main", "road_class_vi": "Đường chính", "oneway": "", "geometry": LineString([(cx + 205.0, cy + 205.0), (cx + 250.0, cy + 250.0)])},
            {"name": "North Rd", "road_class": "main", "road_class_vi": "Đường chính", "oneway": "", "geometry": LineString([(cx - 50.0, cy + 225.0), (cx + 50.0, cy + 225.0)])},
        ],
        crs="EPSG:32648",
    ).to_crs("EPSG:4326")
    rc_cmp = _compute_road_context(s_cmp, center_lon, center_lat, center_utm)
    assert rc_cmp is not None
    assert rc_cmp["nearest_road_name"] == "North Rd"
    assert rc_cmp["distance_m"] == pytest.approx(225.0, abs=1.0)


def test_round2_m5_m8_honest_labels_and_sparse_safeguards(client):
    from app.services.analytics import _compute_location_dna

    dna_nat = _compute_location_dna(
        road_context={"road_class": "national", "oneway": False, "distance_m": 20.0},
        anchor_counts={},
        business_type="cafe",
        competitor_count=0,
        residents_per_competitor=None,
        est_pop_total=10000,
        poi_count=10,
    )
    assert "Gần Quốc lộ" in dna_nat
    assert not any("Mặt tiền" in p for p in dna_nat)
    assert "Chưa ghi nhận đối thủ" in dna_nat

    dna_sparse = _compute_location_dna(
        road_context={"road_class": "national", "oneway": False, "distance_m": 20.0},
        anchor_counts={},
        business_type="cafe",
        competitor_count=0,
        residents_per_competitor=None,
        est_pop_total=10000,
        poi_count=4,
    )
    assert "Gần Quốc lộ" in dna_sparse
    assert "Chưa ghi nhận đối thủ" not in dna_sparse
    assert "Cạnh tranh thấp" not in dna_sparse
    assert "Cạnh tranh dày đặc" not in dna_sparse

    comps = client.get("/api/analysis/competitors", params={"business_type": "cafe"}).json()
    kim_tra = next(w for w in comps["by_ward"] if "Kim Trà" in w["ward_name"])
    assert kim_tra["poi_count"] >= 30
    assert kim_tra["poi_data_sufficient"] is True
    for row in comps["by_ward"]:
        assert row["poi_data_sufficient"] is (row["poi_count"] >= 5)


def test_round3_h1_curved_road_polyline_preservation(client):
    from shapely.geometry import LineString
    from app.services.analytics import _build_catchment_utm, _project_geometry
    from app.services.spatial_store import SpatialStore, TO_UTM48N_TRANSFORMER

    # Real Hue curved road probe
    lat, lon = 16.1919018457, 107.7159457239
    resp = client.get(
        "/api/analysis/radius",
        params={"lat": lat, "lon": lon, "radius_m": 1000, "travel_mode": "walk", "travel_minutes": 15},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["distance_type"] == "network_isochrone_walk"
    assert data["isochrone_fallback"] is False
    catch_utm = _project_geometry(shape(data["buffer_geojson"]["features"][0]["geometry"]), TO_UTM48N_TRANSFORMER)

    store.ensure_road_network()
    center_utm = _project_geometry(Point(lon, lat), TO_UTM48N_TRANSFORMER)
    snap_node = store.road_snap_nodes[int(store.road_snap_tree.nearest(center_utm))]

    best_edge = None
    best_dev = 0.0
    for _, _, eid, _ in store.adj_walk[snap_node]:
        pts = store.road_edges[eid]
        if len(pts) < 3:
            continue
        ls = LineString(pts)
        road_mid = ls.interpolate(0.5, normalized=True)
        dev = float(road_mid.distance(LineString([pts[0], pts[-1]])))
        if dev > best_dev:
            best_dev = dev
            best_edge = pts
    assert best_edge is not None and best_dev > 400.0
    road_mid = LineString(best_edge).interpolate(0.5, normalized=True)
    chord_mid = Point(
        (best_edge[0][0] + best_edge[-1][0]) / 2.0,
        (best_edge[0][1] + best_edge[-1][1]) / 2.0,
    )
    assert catch_utm.distance(road_mid) == 0.0
    assert catch_utm.distance(chord_mid) > 200.0

    # Synthetic U-shaped road testing partial traversal in both is_forward=True and is_forward=False
    cx, cy = 776000.0, 1822000.0
    u_pts = [(cx, cy), (cx, cy + 500.0), (cx + 500.0, cy + 500.0), (cx + 500.0, cy)]
    s = SpatialStore()
    s.roads_gdf = gpd.GeoDataFrame(
        [{"road_id": "u", "name": "U Road", "road_class": "residential", "oneway": "", "geometry": LineString(u_pts)}],
        crs="EPSG:32648",
    ).to_crs("EPSG:4326")
    s.ensure_road_network()
    assert len(s.road_edges) == 1

    # Identify which node traverses the edge forward vs backward
    fwd_node = bwd_node = None
    for nid, edges_out in enumerate(s.adj_walk):
        for _, _, eid, is_fwd in edges_out:
            if eid == 0:
                if is_fwd:
                    fwd_node = nid
                else:
                    bwd_node = nid
    assert fwd_node is not None and bwd_node is not None

    leg1_mid = Point(cx, cy + 250.0)
    leg2_mid = Point(cx + 250.0, cy + 500.0)
    leg3_mid = Point(cx + 500.0, cy + 250.0)
    u_chord_mid = Point(cx + 250.0, cy)

    # 10 min @ 80 m/min = 800 m along 1500 m U-shape -> full first leg (500 m) + 300 m of top leg
    fx, fy = s.road_node_coords[fwd_node]
    s.road_snap_nodes = [fwd_node]
    s.road_snap_tree = STRtree([Point(fx, fy)])
    fwd_pt_wgs = gpd.GeoSeries([Point(fx, fy)], crs="EPSG:32648").to_crs("EPSG:4326").iloc[0]
    p_fwd, dt_fwd, _, _, fb_fwd = _build_catchment_utm(
        s, lon=fwd_pt_wgs.x, lat=fwd_pt_wgs.y, radius_m=500, travel_mode="walk", travel_minutes=10
    )
    assert dt_fwd == "network_isochrone_walk" and fb_fwd is False
    # If leg1 is traversed first (fwd starts at (cx, cy)), leg1_mid and leg2_mid are inside, leg3_mid outside
    if abs(fx - cx) < 1.0:
        assert p_fwd.distance(leg1_mid) == 0.0
        assert p_fwd.distance(leg2_mid) == 0.0
        assert p_fwd.distance(leg3_mid) > 100.0
    else:
        assert p_fwd.distance(leg3_mid) == 0.0
        assert p_fwd.distance(leg2_mid) == 0.0
        assert p_fwd.distance(leg1_mid) > 100.0
    assert p_fwd.distance(u_chord_mid) > 100.0

    bx, by = s.road_node_coords[bwd_node]
    s.road_snap_nodes = [bwd_node]
    s.road_snap_tree = STRtree([Point(bx, by)])
    bwd_pt_wgs = gpd.GeoSeries([Point(bx, by)], crs="EPSG:32648").to_crs("EPSG:4326").iloc[0]
    p_bwd, dt_bwd, _, _, fb_bwd = _build_catchment_utm(
        s, lon=bwd_pt_wgs.x, lat=bwd_pt_wgs.y, radius_m=500, travel_mode="walk", travel_minutes=10
    )
    assert dt_bwd == "network_isochrone_walk" and fb_bwd is False
    if abs(bx - cx) < 1.0:
        assert p_bwd.distance(leg1_mid) == 0.0
        assert p_bwd.distance(leg2_mid) == 0.0
        assert p_bwd.distance(leg3_mid) > 100.0
    else:
        assert p_bwd.distance(leg3_mid) == 0.0
        assert p_bwd.distance(leg2_mid) == 0.0
        assert p_bwd.distance(leg1_mid) > 100.0
    assert p_bwd.distance(u_chord_mid) > 100.0


def test_round3_m1_dda_corner_strict_monotonicity():
    from shapely.geometry import LineString
    from app.services.analytics import _build_catchment_utm
    from app.services.spatial_store import SpatialStore

    # Exact 15-node UTM triangle + twelve 15 m southward feeders
    a = (776250.0, 1822050.0)
    b = (776070.0, 1822050.0)
    c = (776250.0, 1822230.0)
    rows = [
        {"road_id": "e1", "name": "AB", "road_class": "residential", "oneway": "", "geometry": LineString([a, b])},
        {"road_id": "e2", "name": "AC", "road_class": "residential", "oneway": "", "geometry": LineString([a, c])},
        {"road_id": "e3", "name": "BC", "road_class": "residential", "oneway": "", "geometry": LineString([b, c])},
    ]
    for k in range(12):
        y0 = a[1] - 15.0 * k
        y1 = a[1] - 15.0 * (k + 1)
        rows.append(
            {
                "road_id": f"f{k}",
                "name": f"Feeder {k}",
                "road_class": "residential",
                "oneway": "",
                "geometry": LineString([(a[0], y0), (a[0], y1)]),
            }
        )

    s = SpatialStore()
    s.roads_gdf = gpd.GeoDataFrame(rows, crs="EPSG:32648").to_crs("EPSG:4326")
    s.ensure_road_network()
    assert len(s.road_node_coords) == 15
    assert len(s.road_snap_nodes) == 15

    origin_wgs = gpd.GeoSeries([Point(a)], crs="EPSG:32648").to_crs("EPSG:4326").iloc[0]
    polys = {}
    for mins in (5, 10, 15):
        poly, dt, _, _, fb = _build_catchment_utm(
            s, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode="walk", travel_minutes=mins
        )
        assert dt == "network_isochrone_walk" and fb is False
        polys[mins] = poly

    assert polys[5].area <= polys[10].area <= polys[15].area
    assert polys[5].difference(polys[10]).area <= 1e-6
    assert polys[10].difference(polys[15]).area <= 1e-6


def test_round3_m2_triple_overlap_population_consistency(client):
    from shapely.ops import unary_union
    from app.services.analytics import _build_catchment_utm, _estimate_area_weighted_population

    # 3 identical Phố Tây 1 km sites
    r_same = client.post(
        "/api/analysis/compare-overlap",
        json={
            "sites": [
                {"label": "A", "lat": 16.469621, "lon": 107.594159},
                {"label": "B", "lat": 16.469621, "lon": 107.594159},
                {"label": "C", "lat": 16.469621, "lon": 107.594159},
            ],
            "radius_m": 1000,
            "travel_mode": "radius",
        },
    )
    assert r_same.status_code == 200
    d_same = r_same.json()
    assert d_same["overlap_pct"] == 100.0
    assert d_same["overlap_estimated_population"] == d_same["net_estimated_population"]
    assert "dân số trùng tính trên cùng vùng phủ ≥2 điểm" in d_same["overlap_method_note"]

    # Partially overlapping triple
    sites = [
        {"label": "Phố Tây", "lat": 16.469621, "lon": 107.594159},
        {"label": "Cầu Trường Tiền", "lat": 16.4674, "lon": 107.5905},
        {"label": "An Cựu", "lat": 16.453, "lon": 107.603},
    ]
    r_part = client.post(
        "/api/analysis/compare-overlap",
        json={"sites": sites, "radius_m": 1000, "travel_mode": "radius"},
    )
    assert r_part.status_code == 200
    d_part = r_part.json()
    geoms = [
        _build_catchment_utm(store, lon=st["lon"], lat=st["lat"], radius_m=1000, travel_mode="radius")[0]
        for st in sites
    ]
    pairwise = [
        inter
        for i in range(len(geoms))
        for j in range(i + 1, len(geoms))
        if not (inter := geoms[i].intersection(geoms[j])).is_empty
    ]
    multi_covered = unary_union(pairwise)
    expected_overlap_pop = int(round(_estimate_area_weighted_population(store, multi_covered)))
    assert d_part["overlap_estimated_population"] == expected_overlap_pop
    assert d_part["overlap_estimated_population"] <= d_part["net_estimated_population"]


def test_round3_m3_sparse_ward_competition_level_insufficient(client):
    resp = client.get("/api/analysis/competitors", params={"business_type": "cafe"})
    assert resp.status_code == 200
    by_ward = resp.json()["by_ward"]
    kim_tra = next(w for w in by_ward if "Kim Trà" in w["ward_name"])
    assert kim_tra["poi_count"] >= 30
    assert kim_tra["poi_data_sufficient"] is True
    assert kim_tra["competition_level"] in {"Cao", "Trung bình", "Thấp"}
    for row in by_ward:
        assert row["poi_data_sufficient"] is (row["poi_count"] >= 5)
        assert row["competition_level"] in {"Cao", "Trung bình", "Thấp", "Thiếu dữ liệu"}

    # Synthetic sparse-ward test (<5 POIs) verifying low_competition=50 and 'thiếu dữ liệu'
    synth_wards = gpd.GeoDataFrame(
        [
            {
                "ward_code": "1",
                "name": "Phường Đủ",
                "unit_type": "Phường",
                "area_km2": 5.0,
                "population": 30000,
                "density": 6000.0,
                "poi_count": 20,
                "company_count": 5,
                "road_length_km": 20.0,
                "road_density_km_per_km2": 4.0,
                "geometry": Polygon([(107.50, 16.45), (107.52, 16.45), (107.52, 16.47), (107.50, 16.47)]),
            },
            {
                "ward_code": "2",
                "name": "Xã Thưa",
                "unit_type": "Xã",
                "area_km2": 50.0,
                "population": 5000,
                "density": 100.0,
                "poi_count": 3,
                "company_count": 0,
                "road_length_km": 10.0,
                "road_density_km_per_km2": 0.2,
                "geometry": Polygon([(107.30, 16.45), (107.35, 16.45), (107.35, 16.50), (107.30, 16.50)]),
            },
        ],
        crs="EPSG:4326",
    )
    synth_pois = gpd.GeoDataFrame(
        [
            {
                "id": "poi_ovt_sparse1",
                "osm_type": None,
                "osm_id": None,
                "name": "Cafe A",
                "category": "food_beverage",
                "category_vi": "Nhà hàng, quán ăn, cà phê",
                "subcategory": "cafe",
                "address": "",
                "ward_code": "1",
                "ward_name": "Phường Đủ",
                "lon": 107.51,
                "lat": 16.46,
                "geometry": Point(107.51, 16.46),
            },
        ],
        crs="EPSG:4326",
    )
    synth_comps = gpd.GeoDataFrame(
        columns=["id", "osm_type", "osm_id", "name", "industry", "address", "ward_code", "ward_name", "lon", "lat", "geometry"],
        geometry="geometry",
        crs="EPSG:4326",
    )
    synth_store = SimpleNamespace(
        wards_gdf=synth_wards,
        pois_gdf=synth_pois,
        companies_gdf=synth_comps,
    )
    synth_comp_res = analyze_competitors(synth_store, "cafe")
    sparse_comp = next(w for w in synth_comp_res["by_ward"] if w["ward_code"] == "2")
    assert sparse_comp["poi_data_sufficient"] is False
    assert sparse_comp["competition_level"] == "Thiếu dữ liệu"

    synth_mp = analyze_market_potential(synth_store, business_type="cafe")
    sparse_mp = next(r for r in synth_mp["rankings"] if r["ward_code"] == "2")
    assert sparse_mp["poi_data_sufficient"] is False
    assert sparse_mp["data_status"] == "thiếu dữ liệu"
    assert sparse_mp["components"]["low_competition"] == 50.0


def test_round3_low1_all_21_openapi_routes_use_strict_models(client):
    with pytest.raises(ValidationError):
        HealthResponse(
            status="ok",
            storage_engine="test",
            province="Hue",
            ward_count=40,
            poi_count=10,
            company_count=10,
            road_count=10,
            unexpected_extra="nope",
        )
    with pytest.raises(ValidationError):
        GeoJSONResponse(type="FeatureCollection", features=[], unexpected_extra="nope")

    doc = client.get("/openapi.json").json()
    schemas = doc["components"]["schemas"]
    api_ops = [
        (method.upper(), path, op)
        for path, methods in doc["paths"].items()
        if path.startswith("/api/")
        for method, op in methods.items()
        if method.lower() in {"get", "post", "put", "patch", "delete"}
    ]
    assert len(api_ops) == 23
    for method, path, op in api_ops:
        ref = (
            op.get("responses", {})
            .get("200", {})
            .get("content", {})
            .get("application/json", {})
            .get("schema", {})
            .get("$ref")
        )
        assert ref, f"Missing $ref schema on {method} {path}"
        schema_name = ref.rsplit("/", 1)[-1]
        assert schemas[schema_name].get("additionalProperties") is False, (
            f"{method} {path} -> {schema_name} is not strict (additionalProperties != False)"
        )


def test_round4_m1_reprojected_axis_aligned_strict_monotonicity():
    from shapely.geometry import LineString
    from app.services.analytics import _build_catchment_utm
    from app.services.spatial_store import SpatialStore

    ax, ay = 776220.0, 1822020.0  # exact 60 m grid corner
    cases = [
        ("vertical_walk", "walk", "", (ax, ay), (ax, ay + 600.0)),
        ("horizontal_walk", "walk", "", (ax, ay), (ax + 600.0, ay)),
        ("vertical_moto_oneway", "motorbike", "yes", (ax, ay), (ax, ay + 1800.0)),
    ]

    for name, mode, ow, start_pt, end_pt in cases:
        for reverse in (False, True):
            if mode == "walk":
                main_coords = [end_pt, start_pt] if reverse else [start_pt, end_pt]
                main_ow = ""
                origin_utm = start_pt
            else:
                # oneway=yes: inbound to end_pt traverses start_pt -> end_pt backwards (reverse=True),
                # oneway=-1: inbound to start_pt traverses start_pt -> end_pt forwards (reverse=False)
                if reverse:
                    main_coords = [start_pt, end_pt]
                    main_ow = ow
                    origin_utm = end_pt
                else:
                    main_coords = [start_pt, end_pt]
                    main_ow = "-1"
                    origin_utm = start_pt

            rows = [
                {
                    "road_id": f"{name}_main",
                    "name": name,
                    "road_class": "residential",
                    "oneway": main_ow,
                    "geometry": LineString(main_coords),
                }
            ]
            # Thirteen 15 m feeders connected to origin_utm -> 15 total nodes
            step_x, step_y = (0.0, -15.0) if name != "horizontal_walk" else (-15.0, 0.0)
            if mode == "motorbike" and reverse:
                step_x, step_y = 0.0, 15.0
            for k in range(13):
                p0 = (origin_utm[0] + step_x * k, origin_utm[1] + step_y * k)
                p1 = (origin_utm[0] + step_x * (k + 1), origin_utm[1] + step_y * (k + 1))
                rows.append(
                    {
                        "road_id": f"{name}_f{k}",
                        "name": f"Feeder {k}",
                        "road_class": "residential",
                        "oneway": "",
                        "geometry": LineString([p0, p1]),
                    }
                )

            s = SpatialStore()
            # Full EPSG:32648 -> EPSG:4326 -> EPSG:32648 round-trip reprojection noise
            s.roads_gdf = gpd.GeoDataFrame(rows, crs="EPSG:32648").to_crs("EPSG:4326")
            s.ensure_road_network()
            assert len(s.road_node_coords) == 15, (name, reverse, len(s.road_node_coords))
            assert len(s.road_snap_nodes) == 15, (name, reverse, len(s.road_snap_nodes))
            assert len(s.road_edges_mm) == len(s.road_edges)

            origin_wgs = gpd.GeoSeries([Point(origin_utm)], crs="EPSG:32648").to_crs("EPSG:4326").iloc[0]
            polys = {}
            for mins in (5, 10, 15):
                poly, dt, _, _, fb = _build_catchment_utm(
                    s, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode=mode, travel_minutes=mins
                )
                assert dt == f"network_isochrone_{mode}" and fb is False, (name, reverse, mins, dt, fb)
                polys[mins] = poly

            assert polys[5].area <= polys[10].area <= polys[15].area, (name, reverse, polys[5].area, polys[10].area, polys[15].area)
            assert polys[5].difference(polys[10]).area <= 1e-6, (name, reverse, polys[5].difference(polys[10]).area)
            assert polys[10].difference(polys[15]).area <= 1e-6, (name, reverse, polys[10].difference(polys[15]).area)


def test_round4_m2_connected_closed_loops_preserved(client):
    from shapely.geometry import LineString
    from app.services.analytics import _build_catchment_utm, _project_geometry
    from app.services.spatial_store import SpatialStore, TO_UTM48N_TRANSFORMER

    # 1. Real API probe on 400.21 m connected loop in Hue
    lat, lon = 16.478438, 107.611929
    loop_mid_utm = _project_geometry(Point(107.6120272146, 16.4797189667), TO_UTM48N_TRANSFORMER)
    for mode, mins in (("walk", 5), ("motorbike", 5), ("motorbike", 10), ("motorbike", 15)):
        resp = client.get(
            "/api/analysis/radius",
            params={"lat": lat, "lon": lon, "radius_m": 500, "travel_mode": mode, "travel_minutes": mins},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["distance_type"] == f"network_isochrone_{mode}"
        assert data["isochrone_fallback"] is False
        catch_utm = _project_geometry(shape(data["buffer_geojson"]["features"][0]["geometry"]), TO_UTM48N_TRANSFORMER)
        assert catch_utm.distance(loop_mid_utm) == 0.0, (mode, mins, catch_utm.distance(loop_mid_utm))

    # 2. Synthetic connected 300x300 m square loop (two-way walk + oneway yes/-1 motorbike)
    cx, cy = 776000.0, 1822000.0
    sq_pts = [
        (cx, cy),
        (cx + 300.0, cy),
        (cx + 300.0, cy + 300.0),
        (cx, cy + 300.0),
        (cx, cy),
    ]
    mid_pt = Point(cx + 300.0, cy + 300.0)
    leg_pos_x = Point(cx + 150.0, cy)
    leg_pos_y = Point(cx, cy + 150.0)

    def _make_loop_store(oneway_val: str) -> SpatialStore:
        rows = [
            {
                "road_id": "loop",
                "name": "Square Loop",
                "road_class": "alley",
                "oneway": oneway_val,
                "geometry": LineString(sq_pts),
            }
        ]
        # 13 connected 15 m feeders at (cx, cy) -> 14 feeder/junction nodes + 1 anonymous midpoint = 15 nodes
        for k in range(13):
            rows.append(
                {
                    "road_id": f"f{k}",
                    "name": f"Feeder {k}",
                    "road_class": "alley",
                    "oneway": "",
                    "geometry": LineString([(cx - 15.0 * k, cy), (cx - 15.0 * (k + 1), cy)]),
                }
            )
        st = SpatialStore()
        st.roads_gdf = gpd.GeoDataFrame(rows, crs="EPSG:32648").to_crs("EPSG:4326")
        st.ensure_road_network()
        return st

    origin_wgs = gpd.GeoSeries([Point(cx, cy)], crs="EPSG:32648").to_crs("EPSG:4326").iloc[0]

    # Two-way walk (alley: 75 m/min -> 10 min = 750 m >= 600 m half-loop)
    s_walk = _make_loop_store("")
    assert len(s_walk.road_node_coords) == 15
    assert len(s_walk.road_snap_nodes) == 15
    assert len(s_walk.road_edges_mm) == len(s_walk.road_edges)
    p_walk, dt_walk, _, _, fb_walk = _build_catchment_utm(
        s_walk, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode="walk", travel_minutes=10
    )
    assert dt_walk == "network_isochrone_walk" and fb_walk is False
    assert p_walk.distance(mid_pt) == 0.0

    # Oneway "yes" vs "-1" motorbike (alley: 160 m/min)
    s_yes = _make_loop_store("yes")
    s_rev = _make_loop_store("-1")

    # 5 min = 800 m >= 600 m: midpoint covered in both directions
    for st in (s_yes, s_rev):
        p_full, dt_m, _, _, fb_m = _build_catchment_utm(
            st, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode="motorbike", travel_minutes=5
        )
        assert dt_m == "network_isochrone_motorbike" and fb_m is False
        assert p_full.distance(mid_pt) == 0.0

    # 2 min = 320 m: yes traverses backward from (cx, cy+300)->(cx, cy), -1 traverses forward from (cx, cy)->(cx+300, cy)
    p_yes_tight, _, _, _, fb_yes = _build_catchment_utm(
        s_yes, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode="motorbike", travel_minutes=2
    )
    p_rev_tight, _, _, _, fb_rev = _build_catchment_utm(
        s_rev, lon=origin_wgs.x, lat=origin_wgs.y, radius_m=500, travel_mode="motorbike", travel_minutes=2
    )
    assert fb_yes is False and fb_rev is False
    assert p_yes_tight.distance(leg_pos_y) == 0.0
    assert p_yes_tight.distance(leg_pos_x) > 50.0
    assert p_rev_tight.distance(leg_pos_x) == 0.0
    assert p_rev_tight.distance(leg_pos_y) > 50.0


def test_multi_source_pois_and_kim_tra_coverage(client):
    import json

    pois_path = Path(settings.processed_data_dir) / "pois.geojson"
    raw = json.loads(pois_path.read_text(encoding="utf-8"))
    feats = raw["features"]
    sources = {f["properties"].get("source", "") for f in feats}
    assert any("OpenStreetMap" in s for s in sources)
    assert any("Overture Maps Places" in s for s in sources)
    # osm_id must serialize cleanly as int or null (never float/str/NaN)
    for f in feats:
        oid = f["properties"].get("osm_id")
        assert oid is None or (isinstance(oid, int) and not isinstance(oid, bool))

    # /api/pois accepts page_size up to 25000
    r_all = client.get("/api/pois", params={"page_size": 25000})
    assert r_all.status_code == 200
    assert r_all.json()["meta"]["returned"] == len(feats)

    # All 40/40 wards have >= 5 POIs
    wards = client.get("/api/wards", params={"include_geometry": False}).json()["features"]
    assert len(wards) == 40
    coverage = client.get("/api/data-quality").json()["poi_data_coverage"]
    insufficient_codes = set(coverage["insufficient_data_ward_codes"])
    assert all(
        (w["properties"]["poi_count"] >= 5) == (w["properties"]["ward_code"] not in insufficient_codes)
        for w in wards
    )

    # Kim Tra has real F&B/cafe POIs and live radius competitor hits
    kt_pois = [f["properties"] for f in feats if f["properties"]["ward_code"] == "20017"]
    assert any(p["category"] == "food_beverage" for p in kt_pois)
    assert any(p["subcategory"] == "cafe" for p in kt_pois)

    r_kt = client.get(
        "/api/analysis/radius",
        params={"lat": 16.487, "lon": 107.516, "radius_m": 1500, "business_type": "cafe"},
    )
    assert r_kt.status_code == 200
    assert r_kt.json()["competitor_count"] > 0


def test_cross_source_overture_poi_and_osm_company_spatial_name_dedup():
    ward_poly = Polygon([(107.58, 16.45), (107.60, 16.45), (107.60, 16.48), (107.58, 16.48)])
    wards_gdf = gpd.GeoDataFrame(
        [{"ward_code": "1", "name": "Ward", "unit_type": "Phường", "area_km2": 1.0, "population": 1000, "geometry": ward_poly}],
        crs="EPSG:4326",
    )
    # Overture POI has nullable osm_id / osm_type
    pois_gdf = gpd.GeoDataFrame(
        [
            {
                "id": "poi_ovt_abc12345678901234567",
                "osm_type": None,
                "osm_id": None,
                "name": "Highlands Coffee - Huế",
                "category": "food_beverage",
                "category_vi": "Nhà hàng, quán ăn, cà phê",
                "subcategory": "cafe",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5905,
                "lat": 16.4674,
                "geometry": Point(107.5905, 16.4674),
            }
        ],
        crs="EPSG:4326",
    )
    # Company 1: same normalized name ~20 m away (must deduplicate!)
    # Company 2: same normalized name ~250 m away (distinct branch -> must keep!)
    companies_gdf = gpd.GeoDataFrame(
        [
            {
                "id": "comp_n_999",
                "osm_type": "node",
                "osm_id": 999,
                "name": "highlands coffee hue",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.59065,
                "lat": 16.46750,
                "geometry": Point(107.59065, 16.46750),
            },
            {
                "id": "comp_n_1000",
                "osm_type": "node",
                "osm_id": 1000,
                "name": "Highlands Coffee Hue",
                "industry": "Ẩm thực & F&B",
                "address": "",
                "ward_code": "1",
                "ward_name": "Ward",
                "lon": 107.5928,
                "lat": 16.4674,
                "geometry": Point(107.5928, 16.4674),
            },
        ],
        crs="EPSG:4326",
    )

    unique_comps, overlap_cnt = _deduplicate_company_entities(pois_gdf, companies_gdf)
    assert overlap_cnt == 1
    assert set(unique_comps["id"]) == {"comp_n_1000"}

    wards_utm = wards_gdf.to_crs("EPSG:32648")
    pois_utm = pois_gdf.to_crs("EPSG:32648")
    comps_utm = companies_gdf.to_crs("EPSG:32648")
    fake_store = SimpleNamespace(
        wards_gdf=wards_gdf,
        wards_utm_gdf=wards_utm,
        wards_utm_tree=STRtree(wards_utm.geometry.values),
        pois_gdf=pois_gdf,
        pois_utm_gdf=pois_utm,
        pois_utm_tree=STRtree(pois_utm.geometry.values),
        companies_gdf=companies_gdf,
        companies_utm_gdf=comps_utm,
        companies_utm_tree=STRtree(comps_utm.geometry.values),
    )

    comp_res = analyze_competitors(fake_store, "cafe")
    assert comp_res["total_competitors"] == 2
    assert {f["id"] for f in comp_res["geojson"]["features"]} == {
        "poi_ovt_abc12345678901234567",
        "comp_n_1000",
    }

    rad_res = analyze_radius(fake_store, lon=107.5905, lat=16.4674, radius_m=500, business_type="cafe")
    assert rad_res["competitor_count"] == 2
    assert {c["id"] for c in rad_res["competitors"]} == {
        "poi_ovt_abc12345678901234567",
        "comp_n_1000",
    }

    # Verify synthetic DataFrame without lon/lat columns still works unchanged
    no_coords_pois = pd.DataFrame([{"id": "poi_ovt_x", "osm_type": None, "osm_id": None, "name": "Same Name"}])
    no_coords_comps = pd.DataFrame([{"id": "comp_n_1", "osm_type": "node", "osm_id": 1, "name": "Same Name"}])
    uc, oc = _deduplicate_company_entities(no_coords_pois, no_coords_comps)
    assert oc == 0
    assert len(uc) == 1


def test_place_photos_endpoints_and_branch_isolation(client):
    # (a) Verified Hue Tourism Portal match for Bamboo Homestay Hue (56B Điện Biên Phủ)
    r_verified = client.get("/api/places/poi_ovt_6177b2a311fe40e2ac12/photos")
    assert r_verified.status_code == 200
    body_v = r_verified.json()
    assert body_v["place_id"] == "poi_ovt_6177b2a311fe40e2ac12"
    assert body_v["has_verified_photo"] is True
    assert len(body_v["photos"]) >= 1
    p0 = body_v["photos"][0]
    assert p0["source_name"] == "Khám phá Huế"
    assert "56B" in p0["verification_note"]
    assert p0["thumb_url"].startswith("https://")
    assert p0["page_url"].startswith("https://")

    # (b) Distinct branch Hue Bamboo Homestay (33 Tùng Thiện Vương) has zero cross-contamination
    r_branch = client.get("/api/places/poi_ovt_daff66af314649aaacc5/photos")
    assert r_branch.status_code == 200
    body_b = r_branch.json()
    assert body_b["place_id"] == "poi_ovt_daff66af314649aaacc5"
    assert body_b["has_verified_photo"] is False
    assert body_b["photos"] == []

    # (c) Landmark verified via Wikimedia Commons with Creative Commons license
    r_lm = client.get("/api/places/lm_dai_noi/photos")
    assert r_lm.status_code == 200
    body_lm = r_lm.json()
    assert body_lm["place_id"] == "lm_dai_noi"
    assert body_lm["has_verified_photo"] is True
    lm0 = body_lm["photos"][0]
    assert lm0["source_name"] == "Wikimedia Commons"
    assert "CC" in lm0["license"]
    assert lm0["thumb_url"].startswith("https://")
    assert lm0["page_url"].startswith("https://")

    # (d) Nonexistent place ID returns empty verified list cleanly
    r_missing = client.get("/api/places/nonexistent_place_id_xyz/photos")
    assert r_missing.status_code == 200
    body_m = r_missing.json()
    assert body_m["place_id"] == "nonexistent_place_id_xyz"
    assert body_m["has_verified_photo"] is False
    assert body_m["photos"] == []


def test_place_photos_dataset_integrity_and_safety():
    import json
    import re
    from urllib.parse import urlparse
    from unidecode import unidecode

    photo_path = Path(settings.processed_data_dir) / "place_photos.json"
    assert photo_path.exists()
    data = json.loads(photo_path.read_text(encoding="utf-8"))
    meta = data["_meta"]
    places = data["places"]

    assert meta["cost_usd"] == 0
    assert meta["total_places_with_photos"] >= 500
    assert meta["total_places_with_photos"] == len(places)

    adult_nsfw_re = re.compile(
        r"(?:sex[-_\s]?toy|dochoitinhduc|dochoitusuong|do[-_\s]?choi[-_\s]?nguoi[-_\s]?lon|"
        r"do[-_\s]?choi[-_\s]?tinh[-_\s]?duc|do[-_\s]?choi[-_\s]?tinh[-_\s]?yeu|"
        r"am[-_\s]?dao[-_\s]?gia|duong[-_\s]?vat[-_\s]?gia|bup[-_\s]?be[-_\s]?tinh[-_\s]?duc|"
        r"kich[-_\s]?duc|(?:shop|ban|cua[-_\s]?hang|do[-_\s]?choi|kich[-_\s]?duc|tu[-_\s]?suong|tinh[-_\s]?duc).{0,25}bao[-_\s]?cao[-_\s]?su|"
        r"bao[-_\s]?cao[-_\s]?su.{0,25}(?:shop|sex|tinh[-_\s]?duc|do[-_\s]?choi|kich[-_\s]?duc|tu[-_\s]?suong|am[-_\s]?dao|duong[-_\s]?vat)|"
        r"adult[-_\s]?shop|\bporn\b|\bxxx\b|\bescort\b)",
        re.I,
    )
    bad_template_re = re.compile(
        r"(?:citigo\.net/admin_merchant/seo/|citigo\.net/default_images/|"
        r"shared_link_website_default|fnb_share_image|share_fb_home|"
        r"default[-_]?share|og[-_]?image[-_]?default|noimage|no-img|"
        r"thumb-share|nct-share|=s96-c|icc__odi-world-cup|/img/cricket/)",
        re.I,
    )
    excluded_domains = {
        "tuoitre.vn", "vnexpress.net", "thanhnien.vn", "dantri.com.vn", "vietnamnet.vn",
        "baomoi.com", "kenh14.vn", "zingnews.vn", "znews.vn", "24h.com.vn", "laodong.vn",
        "nld.com.vn", "tienphong.vn", "sggp.org.vn", "cafef.vn", "cafebiz.vn",
        "vov.vn", "nguonluc.com.vn", "threads.com", "tinhte.vn", "toplist.vn",
        "riviu.vn", "zingmp3.vn", "nhaccuatui.com",
    }

    for pid, items in places.items():
        assert isinstance(items, list) and len(items) >= 1, pid
        for item in items:
            thumb = item["thumb_url"]
            page = item["page_url"]
            assert thumb.startswith(("http://", "https://")), f"Invalid thumb_url for {pid}: {thumb}"
            assert page.startswith(("http://", "https://")), f"Invalid page_url for {pid}: {page}"

            for text in (item.get("title", ""), item.get("author", ""), thumb, page):
                assert not adult_nsfw_re.search(text), f"NSFW raw match for {pid}: {text}"
                assert not adult_nsfw_re.search(unidecode(text)), f"NSFW unidecode match for {pid}: {text}"

            assert not bad_template_re.search(thumb), f"Generic template thumb for {pid}: {thumb}"

            host = (urlparse(page).hostname or "").lower().removeprefix("www.")
            assert not any(host == d or host.endswith("." + d) for d in excluded_domains), (
                f"Excluded domain for {pid}: {host}"
            )
