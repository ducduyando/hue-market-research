import importlib.util
import os
import sys
from pathlib import Path

import pytest
import geopandas as gpd
from shapely.geometry import Point

PIPELINE_DIR = Path(__file__).resolve().parents[2] / "pipeline"
sys.path.insert(0, str(PIPELINE_DIR))

import config as pipeline_config  # noqa: E402
from app.services.analytics import LOW_POI_COUNT_THRESHOLD  # noqa: E402

spec = importlib.util.spec_from_file_location(
    "pipeline_geocode_companies", PIPELINE_DIR / "04_geocode_companies.py"
)
geocode_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(geocode_module)

load_spec = importlib.util.spec_from_file_location(
    "pipeline_load_postgis", PIPELINE_DIR / "06_load_postgis.py"
)
load_module = importlib.util.module_from_spec(load_spec)
load_spec.loader.exec_module(load_module)

clean_spec = importlib.util.spec_from_file_location(
    "pipeline_clean_normalize", PIPELINE_DIR / "03_clean_normalize.py"
)
clean_module = importlib.util.module_from_spec(clean_spec)
clean_spec.loader.exec_module(clean_module)


def test_pipeline_loads_env_file_without_overriding_existing_environment(
    monkeypatch, tmp_path
):
    env_file = tmp_path / ".env"
    env_file.write_text("PIPELINE_TEST_SETTING=from_file\n", encoding="utf-8")
    monkeypatch.delenv("PIPELINE_TEST_SETTING", raising=False)

    pipeline_config.load_pipeline_environment(env_file)

    assert os.environ["PIPELINE_TEST_SETTING"] == "from_file"

    monkeypatch.setenv("PIPELINE_TEST_SETTING", "from_process")
    pipeline_config.load_pipeline_environment(env_file)
    assert os.environ["PIPELINE_TEST_SETTING"] == "from_process"


def test_geocoder_rejects_out_of_bbox_result_and_uses_fallback(monkeypatch, tmp_path):
    geocoder = geocode_module.CachedGeocoder(cache_path=tmp_path / "cache.json")
    monkeypatch.setattr(
        geocoder,
        "_geocode_photon",
        lambda address: {
            "lon": 109.0,
            "lat": 16.4,
            "method": "photon_osm",
            "accuracy": "high",
        },
    )
    monkeypatch.setattr(
        geocoder,
        "_geocode_nominatim",
        lambda address: {
            "lon": 107.6,
            "lat": 16.4,
            "method": "nominatim_osm",
            "accuracy": "high",
        },
    )

    result = geocoder.geocode("sample address")

    assert result["method"] == "nominatim_osm"
    assert geocoder.provider_stats["rejected_outside_bbox"] == {"photon_osm": 1}
    assert geocoder.provider_stats["successes"] == {"nominatim_osm": 1}


def test_geocoder_requests_and_report_paths_use_hue_bounds(monkeypatch):
    assert pipeline_config.GEOCODE_CACHE_REPORT_PATH == "data/raw/geocode_cache.json"
    assert not Path(pipeline_config.GEOCODE_CACHE_REPORT_PATH).is_absolute()
    assert pipeline_config.LOW_POI_COUNT_THRESHOLD == LOW_POI_COUNT_THRESHOLD

    class Response:
        status_code = 200

        def json(self):
            return {"features": []}

    requests_seen = []

    def fake_get(url, **kwargs):
        requests_seen.append((url, kwargs["params"]))
        return Response() if "openstreetmap.org" not in url else NominatimResponse()

    class NominatimResponse(Response):
        def json(self):
            return []

    geocoder = geocode_module.CachedGeocoder(wemap_api_key="test-key")
    monkeypatch.setattr(geocode_module.requests, "get", fake_get)
    monkeypatch.setattr(geocode_module.time, "sleep", lambda _: None)
    geocoder._geocode_wemap("sample address")
    geocoder._geocode_photon("sample address")
    geocoder._geocode_nominatim("sample address")

    wemap_params = next(params for url, params in requests_seen if "wemap.asia" in url)
    photon_params = next(params for url, params in requests_seen if "photon.komoot" in url)
    nominatim_params = next(params for url, params in requests_seen if "openstreetmap.org" in url)
    min_lon, min_lat, max_lon, max_lat = pipeline_config.HUE_BBOX

    assert wemap_params["boundary.rect.min_lon"] == min_lon
    assert wemap_params["boundary.rect.min_lat"] == min_lat
    assert wemap_params["boundary.rect.max_lon"] == max_lon
    assert wemap_params["boundary.rect.max_lat"] == max_lat
    assert photon_params["bbox"] == ",".join(str(value) for value in pipeline_config.HUE_BBOX)
    assert nominatim_params["viewbox"] == f"{min_lon},{max_lat},{max_lon},{min_lat}"
    assert nominatim_params["bounded"] == 1


def test_postgis_loader_supports_legacy_company_ids():
    assert load_module._company_osm_type("comp_n_123") == "node"
    assert load_module._company_osm_type("comp_w_123") == "way"
    assert load_module._company_osm_type("comp_r_123") == "relation"
    with pytest.raises(ValueError):
        load_module._company_osm_type("invalid-id")


@pytest.mark.parametrize(
    ("region", "address", "expected"),
    [
        ("vn-hue", "Phường Kim Trà, Huế", False),
        ("unknown-region", "Phường Kim Trà, Huế", True),
        ("", "22 Nguyễn Huệ, Đà Nẵng", True),
        ("", "90 Nguyễn Huệ, Bến Nghé, Quận 1, Hồ Chí MinhHồ Chí Minh, 736464", True),
        ("", "Phường Kim Trà, Huế", False),
        ("", "Locality, Phường Kim Trà, Huế", False),
    ],
)
def test_overture_location_guard_rejects_unknown_or_foreign_localities(
    region, address, expected
):
    assert clean_module.conflicting_location(region, address) is expected


@pytest.mark.parametrize(
    "name",
    ["Xã Hương Chữ", "Phường Kim Trà", "Thôn Phụ Ổ", "Huyện Hương Trà"],
)
def test_overture_place_filter_rejects_administrative_labels(name):
    assert not clean_module.eligible_place(name, "other")


def test_overture_non_place_locality_category_is_excluded():
    assert "locality" in clean_module.OVERTURE_EXCLUDED_BASIC_CATEGORIES
    assert clean_module.classify_overture_poi("restaurant", "", "Quán Ăn") == (
        "food_beverage",
        "Nhà hàng, quán ăn, cà phê",
        "restaurant",
    )


def test_overture_known_imperial_city_location_exception_uses_local_landmark():
    source_id = "923bc9cb-6b0e-446b-97cd-40ea7fb1dda9"
    assert clean_module.known_overture_location_outlier(source_id, 107.072735, 16.396959)
    assert not clean_module.known_overture_location_outlier(source_id, 107.578127, 16.468973)
    assert not clean_module.known_overture_location_outlier("unrelated-place", 107.072735, 16.396959)


def test_poi_dedup_uses_name_category_subcategory_and_distance():
    rows = [
        {"id": "a", "name": "Cafe Huế", "category": "food_beverage", "category_vi": "Ẩm thực", "subcategory": "cafe", "address": "", "osm_id": 1, "geometry": Point(107.60, 16.46)},
        {"id": "b", "name": "Cafe Hue", "category": "food_beverage", "category_vi": "Ẩm thực", "subcategory": "cafe", "address": "", "osm_id": 2, "geometry": Point(107.60001, 16.46)},
        {"id": "c", "name": "Cafe Hue", "category": "food_beverage", "category_vi": "Ẩm thực", "subcategory": "restaurant", "address": "", "osm_id": 3, "geometry": Point(107.60001, 16.46)},
        {"id": "d", "name": "Cafe Hue", "category": "food_beverage", "category_vi": "Ẩm thực", "subcategory": "cafe", "address": "", "osm_id": 4, "geometry": Point(107.61, 16.46)},
    ]
    pois = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")

    deduped, removed = clean_module.dedup_points_gdf(
        pois, key_cols=["category"], radius_m=60
    )

    assert removed == 1
    assert set(deduped["id"]) == {"a", "c", "d"}


def test_overture_food_category_conflicts_reject_obvious_electronics_shop():
    assert clean_module.overture_category_conflict(
        "KING Laptop", "food_beverage", "http://kinglaptop.com/"
    )
    guarded = clean_module.classify_overture_with_name_guard(
        "restaurant", "chinese_restaurant", "KING Laptop"
    )
    assert guarded[0] == "other"
    assert guarded[2:] == ("electronics_retail", True)
    for name in (
        "Pukcom - Ứng dụng đặt cơm văn phòng",
        "SON - Ship thức uống tận nơi tại Huế",
        "Shop Hoa Tươi Tại Huế",
        "Thuận Mobile - Phụ Kiện Công Nghệ T&T",
        "Royal Spa Hue",
        "May Shoes - Giày Dép Nữ",
    ):
        assert clean_module.overture_category_conflict(name, "food_beverage")
    for name in ("Shop Hoa Tươi Tại Huế", "Royal Spa Hue", "May Shoes - Giày Dép Nữ"):
        assert clean_module.classify_overture_with_name_guard(
            "restaurant", "restaurant", name
        )[2] == "non_venue_service"
    assert not clean_module.overture_category_conflict(
        "Ốc cay", "food_beverage", "https://shopeefood.vn/hue/oc-cay-ho-dac-di"
    )


def test_overture_cross_category_name_conflicts_are_reclassified_conservatively():
    cases = [
        ("hospital", "healthcare", "Bệnh viện Laptop Linh Nhân - Huế"),
        ("school", "education", "Vé máy bay Tâm Như"),
        ("school", "education", "Chi đoàn Trường Đại học Huế"),
        ("school", "education", "Đoàn trường CĐ Huế"),
        ("school", "education", "CLB Y học cổ truyền Huế"),
        ("school", "education", "Trường Cao đẳng Huế - Thông tin tuyển sinh"),
        ("restaurant", "food_beverage", "Penta Gaming"),
        ("restaurant", "food_beverage", "MEME Gaming"),
        ("restaurant", "food_beverage", "CyberCore Gaming"),
        ("restaurant", "food_beverage", "Cho thuê xe tự lái tại Huế"),
        ("restaurant", "food_beverage", "Cho Thuê Xe Giá Rẻ- Huế"),
    ]
    for basic, expected_category, name in cases:
        assert clean_module.overture_category_conflict(name, expected_category)
        guarded = clean_module.classify_overture_with_name_guard(basic, "", name)
        assert guarded[0] == "other"
        assert guarded[3] is True

    assert not clean_module.overture_category_conflict("Hotel & Spa Riverside", "accommodation")
    assert not clean_module.overture_category_conflict("Café Mộc", "food_beverage")


def test_numbered_street_guard_accepts_number_comma_street_and_leaves_ambiguous_text():
    assert clean_module.matching_numbered_street("27, Hai Bà Trưng, Huế") == clean_module.matching_numbered_street(
        "27 Hai Bà Trưng, Huế"
    )
    assert not clean_module.matching_numbered_street("27, gần Hai Bà Trưng")

def test_numbered_street_check_only_uses_exact_named_osm_match():
    roads = clean_module.build_osm_street_index([
        {"name": "Nguyễn Huệ", "coords": [[107.60, 16.45], [107.601, 16.45]]},
        {"name": "Xóm 4", "coords": [[107.60, 16.45], [107.601, 16.45]]},
    ])
    assert clean_module.matching_numbered_street("90 Nguyễn Huệ, Bến Nghé, Quận 1")
    assert clean_module.numbered_street_pin_conflicts(
        "90 Nguyễn Huệ, Huế", Point(107.70, 16.45), roads
    )
    assert not clean_module.matching_numbered_street("Xóm 4, xã A")
    assert not clean_module.numbered_street_pin_conflicts(
        "90 Nguyễn Huệ, Huế", Point(107.6005, 16.45), roads
    )


def test_overture_address_correction_keeps_raw_address_and_marks_coordinates_approximate():
    source_id = "b3af9d89-c9ac-44c5-a144-3327fe2e9f5a"
    address, sources, accuracy = clean_module.corrected_overture_address(
        source_id, "38 Hồ Đắc Di"
    )
    assert address == "3 Kiệt 38 Hồ Đắc Di"
    assert sources.startswith("https://www.tripi.vn/")
    assert "https://shopeefood.vn/hue/oc-cay-ho-dac-di" in sources
    assert accuracy == "approximate_source_point"
    assert clean_module.corrected_overture_address("other-branch", "23 Thích Nữ Diệu Không") == (
        "23 Thích Nữ Diệu Không", "", "source_point"
    )


def test_distant_same_name_and_specific_address_are_quarantined_but_branches_remain():
    rows = [
        {"id": "conflict-a", "name": "Cafe Hue", "address": "44 Hồ Đắc Di", "geometry": Point(107.60, 16.45)},
        {"id": "conflict-b", "name": "Café Huế", "address": "44 Ho Đac Di", "geometry": Point(107.60, 16.4508)},
        {"id": "branch-a", "name": "Ốc Cay", "address": "38 Hồ Đắc Di", "geometry": Point(107.60, 16.45)},
        {"id": "branch-b", "name": "Ốc Cay", "address": "23 Thích Nữ Diệu Không", "geometry": Point(107.70, 16.45)},
    ]
    pois = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")

    kept, quarantined = clean_module.quarantine_distant_name_address_duplicates(pois)

    assert quarantined == 2
    assert set(kept["id"]) == {"branch-a", "branch-b"}


def test_population_grid_estimate_and_loader(tmp_path):
    import numpy as np
    from shapely.geometry import box
    from app.services.population_grid import load_population_grid

    grid_path = tmp_path / "population_grid.npz"
    np.savez_compressed(
        grid_path,
        x=np.array([500000.0, 500010.0, 500020.0]),
        y=np.array([1800000.0, 1800000.0, 1800000.0]),
        weight=np.array([2.5, 3.5, 7.0]),
        ward_code=np.array(["w1", "w1", "w2"]),
    )
    wards = gpd.GeoDataFrame(
        {"ward_code": ["w1", "w2"], "population": [6.0, 7.0], "geometry": [Point(107.0, 16.0), Point(107.1, 16.1)]},
        crs="EPSG:4326",
    )
    grid = load_population_grid(tmp_path, wards)
    assert grid is not None
    assert grid.estimate(box(499999, 1799999, 500011, 1800001), "w1") == pytest.approx(6.0)
    assert grid.estimate(box(499999, 1799999, 500011, 1800001), "w2") == 0.0
    assert load_population_grid(tmp_path / "missing", wards) is None
