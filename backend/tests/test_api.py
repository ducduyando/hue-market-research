"""Automated pytest suite verifying all 6 layers, data integrity, and Market Research APIs."""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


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


def test_radius_analysis(client):
    # Central Hue (Truong Tien Bridge / Phu Hoi area)
    r = client.get("/api/analysis/radius", params={"lat": 16.4674, "lon": 107.5905, "radius_m": 1500, "business_type": "cafe"})
    assert r.status_code == 200
    data = r.json()
    assert data["radius_m"] == 1500
    assert data["distance_type"] == "straight_line_geodesic"
    assert data["poi_count"] > 0
    assert data["estimated_population"] > 0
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


def test_unified_search(client):
    r = client.get("/api/search", params={"q": "Thuan Hoa"})
    assert r.status_code == 200
    data = r.json()
    assert data["total"] > 0
    assert any(item["type"] == "ward" and "Thuận Hóa" in item["name"] for item in data["results"])
