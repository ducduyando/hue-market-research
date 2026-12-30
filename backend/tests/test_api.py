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
from app.schemas import GeoJSONFeatureModel  # noqa: E402
from app.services.analytics import (  # noqa: E402
    analyze_competitors,
    analyze_radius,
    _deduplicate_company_entities,
    _match_business_type,
)
from app.services.spatial_store import store  # noqa: E402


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
    assert data["estimated_population"] == 79875
    assert data["poi_count"] == 885
    assert data["competitor_count"] == 154
    assert data["buffer_coverage_pct"] == 100.0
    assert data["is_partially_outside_province"] is False
    assert len(data["intersecting_wards"]) >= 1
    assert data["buffer_geojson"]["type"] == "FeatureCollection"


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
    assert {
        "cafe",
        "hue_specialty",
        "restaurant",
        "homestay",
        "convenience",
        "pharmacy",
        "hotel",
        "bank",
        "education",
    }.issubset(keys)
    hotel = next(item for item in presets if item["key"] == "hotel")
    assert hotel["default_weights"]["poi_density"] == 0.35
    assert sum(hotel["default_weights"].values()) == pytest.approx(1.0)
    for preset in presets:
        assert sum(preset["default_weights"].values()) == pytest.approx(1.0)

    # Tourism-specific presets return investor decision evidence (strength & main_risk)
    for bt in ("hue_specialty", "homestay"):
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
    sparse_wards = [row for row in data["rankings"] if row["poi_count"] < 5]
    assert sparse_wards
    assert all(row["data_status"] == "thiếu dữ liệu" for row in sparse_wards)
    assert all(row["components"]["low_competition"] == 50 for row in sparse_wards)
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
    assert baseline["rankings"][0]["market_potential_score"] == 80.0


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
    assert len(results) == 1
    assert results[0]["id"] == "poi_n_5182931945"
    assert results[0]["name"] == "Hoàng Thành Huế"
    assert "Đại Nội" in results[0]["subtitle"]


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
    supported = {"cafe", "restaurant", "hue_specialty", "homestay", "hotel", "convenience"}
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
    assert data["rankings"][0]["market_potential_score"] == pytest.approx(80.0)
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

    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    doc = openapi.json()
    schemas = doc["components"]["schemas"]
    assert {
        "DataQualityResponse",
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
    assert len(api_get_ops) == 20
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
