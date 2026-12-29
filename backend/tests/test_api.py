"""Automated pytest suite verifying all 6 layers, data integrity, and Market Research APIs."""

import sys
from pathlib import Path
from types import SimpleNamespace

import geopandas as gpd
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from shapely import STRtree
from shapely.geometry import Point, Polygon, shape

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.services.analytics import (  # noqa: E402
    analyze_competitors,
    analyze_radius,
    compute_unit_economics,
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


def test_tourism_overview_clusters_scenarios_and_radius_context(client):
    base_res = client.get("/api/tourism/overview")
    assert base_res.status_code == 200
    base = base_res.json()

    assert len(base["wards"]) == 40
    assert len(base["clusters"]) == 5
    assert sum(c["ward_count"] for c in base["clusters"]) == 40
    assert len(base["landmarks_geojson"]["features"]) >= 10
    assert len(base["fb_segments"]) >= 4
    assert base["macro_2025"]["total_visitors"] == 6_300_000

    # Verify Phu Xuan's heritage-vs-lodging gap is flagged with honest plain wording
    phu_xuan = next(w for w in base["wards"] if w["ward_code"] == "19753")
    assert phu_xuan["attraction_count"] > 50
    assert phu_xuan["accommodation_count"] <= 10
    assert phu_xuan["service_gap_label"] == "Ít chỗ ở được ghi nhận quanh cụm di sản"

    # Unnamed fallback restaurants must not inflate cafe_tea segment
    cafe_seg = next(s for s in base["fb_segments"] if s["key"] == "cafe_tea")
    assert 250 <= cafe_seg["count"] <= 350

    # Zero-tourism-POI wards receive 0 estimated visitors and accurate insufficient-data copy
    zero_poi_wards = [w for w in base["wards"] if w["tourism_poi_count"] == 0]
    if zero_poi_wards:
        assert all(w["estimated_visitors_year"] == 0 for w in zero_poi_wards)
        assert all(
            w["service_gap_label"] in {"Dữ liệu bản đồ còn thưa", "Dữ liệu du lịch còn thưa"}
            for w in zero_poi_wards
        )
        # Wards with >=5 non-tourism POIs (e.g. Huong An, Phu Vang) must NOT claim "dưới 5 điểm"
        poi_counts = store.pois_gdf.groupby("ward_code").size().to_dict()
        for w in zero_poi_wards:
            if poi_counts.get(w["ward_code"], 0) >= 5:
                assert w["service_gap_label"] == "Dữ liệu du lịch còn thưa"
                assert "dưới 5 điểm" not in w["service_gap_advice"].lower()

    # Seasonality: peak > all > rainy (and monthly totals exposed for seasonal comparison)
    peak = client.get("/api/tourism/overview", params={"season": "peak"}).json()
    rainy = client.get("/api/tourism/overview", params={"season": "rainy"}).json()
    assert peak["scenario"]["estimated_annual_visitors"] > base["scenario"]["estimated_annual_visitors"]
    assert rainy["scenario"]["estimated_annual_visitors"] < base["scenario"]["estimated_annual_visitors"]
    assert peak["scenario"]["estimated_monthly_tourist_spending_bn"] > rainy["scenario"]["estimated_monthly_tourist_spending_bn"]

    # Day vs Night shifts share between Phu Xuan (heritage) and Thuan Hoa (hospitality/nightlife)
    day = client.get("/api/tourism/overview", params={"time_of_day": "day"}).json()
    night = client.get("/api/tourism/overview", params={"time_of_day": "night"}).json()
    day_px = next(w for w in day["wards"] if w["ward_code"] == "19753")["estimated_tourist_spending_bn"]
    night_px = next(w for w in night["wards"] if w["ward_code"] == "19753")["estimated_tourist_spending_bn"]
    assert day_px > night_px

    # Radius endpoint includes easy-to-understand tourism_context and honors active scenario
    rad_all = client.get("/api/analysis/radius", params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "cafe"}).json()
    rad_rainy = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "cafe", "season": "rainy"},
    ).json()
    tc = rad_all["tourism_context"]
    assert tc["nearby_accommodations"] > 0
    assert len(tc["nearest_landmarks"]) == 3
    assert tc["estimated_monthly_total_spending_bn"] > 0
    assert tc["simple_advice"]
    assert rad_rainy["tourism_context"]["scenario_applied"]["season"] == "rainy"
    assert (
        rad_rainy["tourism_context"]["estimated_monthly_tourist_spending_bn"]
        < tc["estimated_monthly_tourist_spending_bn"]
    )

    # Dense tourist core (Pho Tay) must outrank sparse residential area in tourist spending
    sparse = client.get(
        "/api/analysis/radius",
        params={"lat": 16.456, "lon": 107.589, "radius_m": 500, "business_type": "cafe"},
    ).json()
    assert (
        tc["estimated_monthly_tourist_spending_bn"]
        > sparse["tourism_context"]["estimated_monthly_tourist_spending_bn"]
    )


def test_investor_economics_and_growth_poles(client):
    # 1. /api/tourism/overview exposes macro_2026, finance_season_definition, and 3 growth_poles summing to 40 wards
    overview = client.get("/api/tourism/overview").json()
    assert overview["macro_2026"]["grdp_growth_pct"] == 10.02
    assert overview["macro_2026"]["estimated_revenue_bn_vnd"] == 20_000.0
    assert overview["finance_season_definition"]["peak_months"] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert overview["finance_season_definition"]["rainy_months"] == [9, 10, 11, 12]
    assert len(overview["growth_poles"]) == 3
    assert sum(p["ward_count"] for p in overview["growth_poles"]) == 40
    assert sum(p["population"] for p in overview["growth_poles"]) == overview["kpis"]["total_population"]
    assert {p["focus_ward_code"] for p in overview["growth_poles"]} == {"19789", "20137", "19900"}

    # 2. /api/analysis/presets exposes finance_defaults for F&B/lodging presets and marks pharmacy/bank/education unsupported
    presets = client.get("/api/analysis/presets").json()["presets"]
    by_key = {p["key"]: p for p in presets}
    for key in ("cafe", "hue_specialty", "restaurant", "convenience"):
        assert by_key[key]["finance_defaults"]["supported"] is True
        assert by_key[key]["finance_defaults"]["mode"] == "orders"
    for key in ("homestay", "hotel"):
        assert by_key[key]["finance_defaults"]["supported"] is True
        assert by_key[key]["finance_defaults"]["mode"] == "rooms"
    for key in ("pharmacy", "bank", "education"):
        assert by_key[key]["finance_defaults"]["supported"] is False

    # 3. /api/analysis/radius returns unit_economics for cafe & homestay, unsupported for pharmacy,
    #    honors overrides, and prevents seasonal double-counting between season=all and season=rainy
    cafe_all = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "cafe", "season": "all"},
    ).json()
    cafe_rainy = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "cafe", "season": "rainy"},
    ).json()
    ue_all = cafe_all["unit_economics"]
    ue_rainy = cafe_rainy["unit_economics"]
    assert ue_all["status"] == "calculated"
    assert ue_all["mode"] == "orders"
    assert ue_all["assumptions"]["rent_tier"] == "prime"
    assert ue_all["assumptions"]["rent_source"] == "tier_assumption"
    assert ue_all["break_even"]["orders_per_day"] > 0
    assert (
        cafe_all["tourism_context"]["baseline_tourist_share_pct"]
        == cafe_rainy["tourism_context"]["baseline_tourist_share_pct"]
    )
    assert ue_all["rainy"]["retention_pct"] == ue_rainy["rainy"]["retention_pct"]

    cafe_override = client.get(
        "/api/analysis/radius",
        params={
            "lat": 16.469621,
            "lon": 107.594159,
            "radius_m": 500,
            "business_type": "cafe",
            "monthly_rent_million": 25,
        },
    ).json()["unit_economics"]
    assert cafe_override["assumptions"]["monthly_rent_million"] == 25.0
    assert cafe_override["assumptions"]["rent_source"] == "user_input"
    assert cafe_override["capital"]["deposit_million"] == 75.0

    homestay = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "homestay"},
    ).json()["unit_economics"]
    assert homestay["status"] == "calculated"
    assert homestay["mode"] == "rooms"
    assert homestay["assumptions"]["baseline_tourist_share_pct"] >= 70.0
    assert homestay["break_even"]["occupancy_pct"] is not None

    pharmacy = client.get(
        "/api/analysis/radius",
        params={"lat": 16.469621, "lon": 107.594159, "radius_m": 500, "business_type": "pharmacy"},
    ).json()["unit_economics"]
    assert pharmacy["status"] == "unsupported"
    assert "không áp dụng mẫu ước tính" in pharmacy["note"]

    # 4. /api/analysis/market-potential includes budget_fit on all 40 wards and keeps Phường Thuận Hóa score == 80.0
    mp = client.get("/api/analysis/market-potential", params={"business_type": "cafe"}).json()
    assert len(mp["rankings"]) == 40
    assert mp["rankings"][0]["ward_name"] == "Phường Thuận Hóa"
    assert mp["rankings"][0]["market_potential_score"] == 80.0
    valid_fits = {"comfortable", "tight", "over_budget", "unsupported"}
    for row in mp["rankings"]:
        bf = row["budget_fit"]
        assert bf["rent_tier"] in {"prime", "urban", "outer"}
        assert bf["required_capital_million"] is not None
        assert set(bf["fit_by_tier"].keys()) == {"under_300", "300_800", "over_800"}
        assert all(v in valid_fits for v in bf["fit_by_tier"].values())

    mp_pharm = client.get("/api/analysis/market-potential", params={"business_type": "pharmacy"}).json()
    assert all(row["budget_fit"]["required_capital_million"] is None for row in mp_pharm["rankings"])
    assert all(
        all(v == "unsupported" for v in row["budget_fit"]["fit_by_tier"].values())
        for row in mp_pharm["rankings"]
    )


def test_radius_rent_tier_uses_center_ward_across_radii(client):
    # Phố Tây lies inside Phường Thuận Hóa (19789), so suggested rent must stay 45.0m at 500m, 2000m, and 5000m
    for radius_m in (500, 2000, 5000):
        res = client.get(
            "/api/analysis/radius",
            params={
                "lat": 16.469621,
                "lon": 107.594159,
                "radius_m": radius_m,
                "business_type": "cafe",
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["center_ward_code"] == "19789"
        assert body["unit_economics"]["assumptions"]["rent_tier"] == "prime"
        assert body["unit_economics"]["assumptions"]["monthly_rent_million"] == 45.0


def test_market_potential_strict_budget_ceilings(client):
    mp = client.get("/api/analysis/market-potential", params={"business_type": "cafe"}).json()
    for row in mp["rankings"]:
        bf = row["budget_fit"]
        req = bf["required_capital_million"]
        fits = bf["fit_by_tier"]
        if req > 300.0:
            assert fits["under_300"] == "over_budget", f"{row['ward_name']} req={req} fit={fits['under_300']}"
        elif req > 255.0:
            assert fits["under_300"] == "tight"
        else:
            assert fits["under_300"] == "comfortable"

        if req > 800.0:
            assert fits["300_800"] == "over_budget"
        elif req > 680.0:
            assert fits["300_800"] == "tight"
        else:
            assert fits["300_800"] == "comfortable"

        if req > 2500.0:
            assert fits["over_800"] == "over_budget"
        elif req > 1600.0:
            assert fits["over_800"] == "tight"
        else:
            assert fits["over_800"] == "comfortable"


def test_unit_economics_golden_fixture_full_precision():
    # Golden fixture shared with frontend tests:
    # Unrounded annual cashflow is -0.066m (8 * 9.35 + 4 * -18.7165), whereas rounding intermediates flips sign to +0.4m.
    ue = compute_unit_economics(
        business_type="cafe",
        ward_code="19789",
        density=5000.0,
        baseline_tourist_share_pct=72.4,
        peak_orders_per_day=75,
        monthly_rent_million=23.4,
        initial_capex_million=180,
        avg_ticket_vnd=45000,
    )
    assert ue["status"] == "calculated"
    assert ue["assumptions"]["contribution_margin_pct"] == 60.0
    assert ue["assumptions"]["fixed_staff_overhead_million"] == 28.0
    assert ue["assumptions"]["deposit_months"] == 3
    assert ue["assumptions"]["baseline_tourist_share_pct"] == 72.4
    assert ue["break_even"]["revenue_million"] == 85.7
    assert ue["break_even"]["orders_per_day"] == 64
    assert ue["peak"]["revenue_million"] == 101.3
    assert ue["peak"]["cashflow_million"] == 9.4
    assert ue["rainy"]["retention_pct"] == 53.8
    assert ue["rainy"]["revenue_million"] == 54.5
    assert ue["rainy"]["cashflow_million"] == -18.7
    assert ue["rainy"]["four_month_deficit_million"] == 74.9
    assert ue["capital"]["deposit_million"] == 70.2
    assert ue["capital"]["reserve_million"] == 154.2
    assert ue["capital"]["required_million"] == 404.4
    assert ue["annual_cashflow_million"] == -0.1
    assert ue["payback_months"] is None
    assert ue["warnings"] == ["NEGATIVE_ANNUAL_CASHFLOW", "RAINY_SEASON_LOSS"]

    # Second midpoint parity fixture (50% tourist share, 125 orders, 22m rent -> 473.3m annual)
    ue2 = compute_unit_economics(
        business_type="cafe",
        ward_code="19753",
        density=5000.0,
        baseline_tourist_share_pct=50.0,
        peak_orders_per_day=125,
        monthly_rent_million=22.0,
        initial_capex_million=180,
        avg_ticket_vnd=45000,
    )
    assert ue2["annual_cashflow_million"] == 473.3


def test_tourism_rainy_season_label_matches_finance(client):
    rainy = client.get("/api/tourism/overview", params={"season": "rainy"}).json()
    assert rainy["scenario"]["season_label"] == "Mùa mưa Huế (T9–T12)"
