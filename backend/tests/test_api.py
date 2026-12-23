"""Automated pytest suite verifying all 6 layers, data integrity, and Market Research APIs."""

import sys
from pathlib import Path
from types import SimpleNamespace

import geopandas as gpd
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from shapely.geometry import Point, shape

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402
from app.services.analytics import (  # noqa: E402
    analyze_competitors,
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
    assert data["competitor_count"] == 157
    assert len(data["intersecting_wards"]) >= 1
    assert data["buffer_geojson"]["type"] == "FeatureCollection"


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
