import logging
import sys
from pathlib import Path

import geopandas as gpd

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings  # noqa: E402
from app.services.spatial_store import SpatialStore  # noqa: E402


def test_empty_postgis_falls_back_to_geojson(monkeypatch, caplog):
    class FakeConnection:
        def close(self):
            pass

    def empty_geodataframe(*args, **kwargs):
        geometry = gpd.GeoSeries([], crs="EPSG:4326")
        return gpd.GeoDataFrame({"geom": geometry}, geometry="geom", crs="EPSG:4326")

    monkeypatch.setattr(settings, "database_url", "postgresql://test")
    monkeypatch.setattr("app.services.spatial_store.psycopg2.connect", lambda _: FakeConnection())
    monkeypatch.setattr(gpd, "read_postgis", empty_geodataframe)
    store = SpatialStore()

    with caplog.at_level(logging.WARNING, logger="app.services.spatial_store"):
        store.load()

    assert store.storage_engine == "Local GeoJSON + Shapely STRtree (R-tree)"
    assert len(store.wards_gdf) == 40
    assert "PostGIS tables contain no data" in caplog.text
    assert "falling back to GeoJSON" in caplog.text
