"""Shared configuration for the Hue City Market Research ETL Pipeline."""

from pathlib import Path
import os

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent


def load_pipeline_environment(env_path: Path = ROOT_DIR / ".env") -> None:
    load_dotenv(env_path, override=False)


load_pipeline_environment()

DATA_DIR = ROOT_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
RAW_BOUNDARIES_DIR = RAW_DIR / "boundaries"
RAW_OSM_DIR = RAW_DIR / "osm"
RAW_OVERTURE_DIR = RAW_DIR / "overture"
PROCESSED_DIR = DATA_DIR / "processed"
GEOCODE_CACHE_PATH = RAW_DIR / "geocode_cache.json"

PROVINCE_CODE = "46"
PROVINCE_NAME = "Thành phố Huế"
PROVINCE_GIS_ID = "diaphanhanhchinhcaptinh_sn.134"

# Conservative bounding box around Hue City (EPSG:4326: min_lon, min_lat, max_lon, max_lat)
# Used only as a fast pre-filter before exact polygon clipping against Layer 1.
HUE_BBOX = (106.95, 15.95, 108.25, 16.80)
LOW_POI_COUNT_THRESHOLD = 5
GEOCODE_CACHE_REPORT_PATH = GEOCODE_CACHE_PATH.relative_to(ROOT_DIR).as_posix()

# Data source URLs
GITHUB_PROVINCE_URL = (
    "https://raw.githubusercontent.com/thanglequoc/vietnamese-provinces-database/"
    "master/json/geojson/46_hue/46_hue.geojson"
)
GITHUB_WARDS_LIST_API = (
    "https://api.github.com/repos/thanglequoc/vietnamese-provinces-database/"
    "contents/json/geojson/46_hue/wards"
)
SAPNHAP_PREAD_URL = "https://sapnhap.bando.com.vn/pread_json"
GEOFABRIK_VIETNAM_PBF_URL = (
    "https://download.geofabrik.de/asia/vietnam/vietnam-latest.osm.pbf"
)
GEOFABRIK_PBF_LOCAL = RAW_OSM_DIR / "vietnam-latest.osm.pbf"

# Overture Maps Places configuration
OVERTURE_RELEASE = "2026-12-16.0"
OVERTURE_STAC_PLACES_COLLECTION_URL = (
    f"https://stac.overturemaps.org/{OVERTURE_RELEASE}/places/place/collection.json"
)
OVERTURE_MIN_CONFIDENCE = 0.60

# Optional API keys from environment (never hardcoded)
WEMAP_API_KEY = os.getenv("WEMAP_API_KEY", "").strip()
DATABASE_URL = os.getenv("DATABASE_URL", "").strip()

USER_AGENT = "HueCityMarketResearchGIS/1.0 (Academic Capstone Project)"

for d in (RAW_BOUNDARIES_DIR, RAW_OSM_DIR, RAW_OVERTURE_DIR, PROCESSED_DIR):
    d.mkdir(parents=True, exist_ok=True)
