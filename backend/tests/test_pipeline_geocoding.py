import importlib.util
import os
import sys
from pathlib import Path

import pytest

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
