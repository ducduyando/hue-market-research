"""
Dual-mode Spatial Store for Hue City Market Research GIS.

- Mode 1 (PostGIS): When DATABASE_URL is configured and reachable, queries PostgreSQL + PostGIS (GIST spatial indexes)
  and hydrates spatial structures on startup.
- Mode 2 (Local R-Tree): When running without Docker/PostGIS, loads processed EPSG:4326 GeoJSON datasets and builds
  Shapely STRtree (R-tree) spatial indexes in both WGS84 (for bbox queries) and EPSG:32648 UTM 48N (for exact metric
  radius buffers & area-weighted demographic intersection).
"""

from __future__ import annotations

import json
import logging
import math
from pathlib import Path
from typing import Any, Optional

import geopandas as gpd
import pandas as pd
import psycopg2
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import Point, box, mapping
from unidecode import unidecode

from app.config import settings

logger = logging.getLogger(__name__)

TO_UTM48N_TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True)
TO_WGS84_TRANSFORMER = Transformer.from_crs("EPSG:32648", "EPSG:4326", always_xy=True)
WARD_DISPLAY_SIMPLIFY_METERS = 5.0


def normalize_search(text: str) -> str:
    return unidecode(str(text or "")).lower().strip()


def clean_props(row: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in row.items():
        if k == "geometry":
            continue
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            out[k] = None
        elif pd.isna(v):
            out[k] = None
        else:
            out[k] = v
    return out


class SpatialStore:
    def __init__(self) -> None:
        self.storage_engine: str = "uninitialized"
        self.province_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.wards_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.wards_utm_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.roads_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.pois_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.pois_utm_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.companies_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.companies_utm_gdf: gpd.GeoDataFrame = gpd.GeoDataFrame()
        self.radar_rows: Optional[list[dict[str, Any]]] = None
        self.quality_report: dict[str, Any] = {}

        # R-tree spatial indexes (WGS84 & UTM 48N)
        self.roads_tree: Optional[STRtree] = None
        self.pois_tree: Optional[STRtree] = None
        self.pois_utm_tree: Optional[STRtree] = None
        self.companies_tree: Optional[STRtree] = None
        self.companies_utm_tree: Optional[STRtree] = None
        self.wards_utm_tree: Optional[STRtree] = None

        # Pre-serialized GeoJSON dictionaries for fast serving
        self.province_geojson: dict[str, Any] = {"type": "FeatureCollection", "features": []}
        self.wards_features: list[dict[str, Any]] = []
        self.wards_by_code: dict[str, dict[str, Any]] = {}
        self.poi_features: list[dict[str, Any]] = []
        self.company_features: list[dict[str, Any]] = []
        self.road_features: list[dict[str, Any]] = []

    def load(self) -> None:
        data_dir = Path(settings.processed_data_dir)

        # Try PostGIS first if DATABASE_URL is configured
        if settings.database_url:
            try:
                self._load_from_postgis(settings.database_url)
                self.storage_engine = "PostgreSQL + PostGIS (GIST) + STRtree cache"
            except Exception as exc:
                logger.warning(
                    "PostGIS unavailable or not populated (%s); falling back to GeoJSON "
                    "at %s.",
                    exc,
                    data_dir,
                )
                self._load_from_geojson(data_dir)
                self.storage_engine = "Local GeoJSON + Shapely STRtree (R-tree)"
        else:
            self._load_from_geojson(data_dir)
            self.storage_engine = "Local GeoJSON + Shapely STRtree (R-tree)"

        qr_path = data_dir / "data_quality_report.json"
        if qr_path.exists():
            self.quality_report = json.loads(qr_path.read_text(encoding="utf-8"))

        self._build_indexes_and_caches()
        self.radar_rows = None

    def _load_from_postgis(self, db_url: str) -> None:
        conn = psycopg2.connect(db_url)
        try:
            self.province_gdf = gpd.read_postgis("SELECT * FROM provinces", conn, geom_col="geom")
            self.province_gdf = self.province_gdf.rename_geometry("geometry").set_crs("EPSG:4326")

            self.wards_gdf = gpd.read_postgis("SELECT * FROM wards ORDER BY ward_code", conn, geom_col="geom")
            self.wards_gdf = self.wards_gdf.rename_geometry("geometry").set_crs("EPSG:4326")

            self.roads_gdf = gpd.read_postgis("SELECT * FROM roads", conn, geom_col="geom")
            self.roads_gdf = self.roads_gdf.rename_geometry("geometry").set_crs("EPSG:4326")

            self.pois_gdf = gpd.read_postgis("SELECT * FROM pois", conn, geom_col="geom")
            self.pois_gdf = self.pois_gdf.rename_geometry("geometry").set_crs("EPSG:4326")

            self.companies_gdf = gpd.read_postgis("SELECT * FROM companies", conn, geom_col="geom")
            self.companies_gdf = self.companies_gdf.rename_geometry("geometry").set_crs("EPSG:4326")

            datasets = {
                "provinces": self.province_gdf,
                "wards": self.wards_gdf,
                "roads": self.roads_gdf,
                "pois": self.pois_gdf,
                "companies": self.companies_gdf,
            }
            empty_tables = [name for name, dataset in datasets.items() if dataset.empty]
            if empty_tables:
                raise RuntimeError(
                    f"PostGIS tables contain no data: {', '.join(empty_tables)}"
                )
        finally:
            conn.close()

    def _load_from_geojson(self, data_dir: Path) -> None:
        self.province_gdf = gpd.read_file(data_dir / "province.geojson")
        self.wards_gdf = gpd.read_file(data_dir / "wards.geojson")
        self.roads_gdf = gpd.read_file(data_dir / "roads.geojson")
        self.pois_gdf = gpd.read_file(data_dir / "pois.geojson")
        self.companies_gdf = gpd.read_file(data_dir / "companies.geojson")

    def _build_indexes_and_caches(self) -> None:
        # Ensure string ward_code
        for gdf in (self.wards_gdf, self.pois_gdf, self.companies_gdf):
            if "ward_code" in gdf.columns:
                gdf["ward_code"] = gdf["ward_code"].astype(str)

        # Searchable normalized text columns
        self.wards_gdf["_search"] = self.wards_gdf["name"].map(normalize_search)
        self.pois_gdf["_search"] = (
            self.pois_gdf["name"].fillna("") + " " + self.pois_gdf["address"].fillna("") + " " + self.pois_gdf["category_vi"].fillna("")
        ).map(normalize_search)
        self.companies_gdf["_search"] = (
            self.companies_gdf["name"].fillna("") + " " + self.companies_gdf["address"].fillna("") + " " + self.companies_gdf["industry"].fillna("")
        ).map(normalize_search)

        # Metric projections (UTM 48N — Hue City)
        self.wards_utm_gdf = self.wards_gdf.to_crs("EPSG:32648")
        self.pois_utm_gdf = self.pois_gdf.to_crs("EPSG:32648")
        self.companies_utm_gdf = self.companies_gdf.to_crs("EPSG:32648")

        # Build STRtree spatial indexes
        self.roads_tree = STRtree(self.roads_gdf.geometry.values)
        self.pois_tree = STRtree(self.pois_gdf.geometry.values)
        self.pois_utm_tree = STRtree(self.pois_utm_gdf.geometry.values)
        self.companies_tree = STRtree(self.companies_gdf.geometry.values)
        self.companies_utm_tree = STRtree(self.companies_utm_gdf.geometry.values)
        self.wards_utm_tree = STRtree(self.wards_utm_gdf.geometry.values)

        # Pre-serialize features for ultra-fast API responses
        prov_row = clean_props(self.province_gdf.iloc[0].to_dict())
        prov_geom = self.province_gdf.geometry.iloc[0]
        if isinstance(prov_row.get("bbox"), str):
            try:
                prov_row["bbox"] = json.loads(prov_row["bbox"])
            except Exception:
                prov_row["bbox"] = list(prov_geom.bounds)
        elif "bbox" not in prov_row:
            prov_row["bbox"] = [round(c, 6) for c in prov_geom.bounds]

        self.province_geojson = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": prov_row.get("province_code", "46"),
                    "properties": prov_row,
                    "geometry": mapping(prov_geom),
                }
            ],
        }

        self.wards_features = []
        self.wards_by_code = {}
        wards_display_gdf = self.wards_gdf.to_crs("EPSG:32648").copy()
        wards_display_gdf.geometry = wards_display_gdf.geometry.simplify(
            WARD_DISPLAY_SIMPLIFY_METERS,
            preserve_topology=True,
        )
        wards_display_gdf = wards_display_gdf.to_crs("EPSG:4326")
        if not wards_display_gdf.geometry.is_valid.all():
            raise RuntimeError("Simplified ward display geometry contains invalid polygons")

        for _, row in self.wards_gdf.iterrows():
            props = clean_props({k: v for k, v in row.items() if not k.startswith("_")})
            display_geom = wards_display_gdf.loc[row.name].geometry
            feat = {
                "type": "Feature",
                "id": props["ward_code"],
                "properties": props,
                "geometry": mapping(display_geom),
            }
            self.wards_features.append(feat)
            self.wards_by_code[props["ward_code"]] = feat

        self.poi_features = []
        for _, row in self.pois_gdf.iterrows():
            props = clean_props({k: v for k, v in row.items() if not k.startswith("_")})
            self.poi_features.append({
                "type": "Feature",
                "id": props["id"],
                "properties": props,
                "geometry": mapping(row.geometry),
            })

        self.company_features = []
        for _, row in self.companies_gdf.iterrows():
            props = clean_props({k: v for k, v in row.items() if not k.startswith("_")})
            self.company_features.append({
                "type": "Feature",
                "id": props["id"],
                "properties": props,
                "geometry": mapping(row.geometry),
            })

        self.road_features = []
        for _, row in self.roads_gdf.iterrows():
            props = clean_props({k: v for k, v in row.items() if not k.startswith("_")})
            self.road_features.append({
                "type": "Feature",
                "id": props["road_id"],
                "properties": props,
                "geometry": mapping(row.geometry),
            })

    @staticmethod
    def parse_bbox(bbox_str: Optional[str]):
        if not bbox_str:
            return None
        parts = [float(x.strip()) for x in bbox_str.split(",")]
        if len(parts) != 4:
            raise ValueError("bbox must have 4 comma-separated floats: minLon,minLat,maxLon,maxLat")
        minx, miny, maxx, maxy = parts
        if minx >= maxx or miny >= maxy:
            raise ValueError("Invalid bbox coordinates: min must be less than max")
        return box(minx, miny, maxx, maxy)

    def query_indices_by_bbox(self, tree: STRtree, bbox_geom) -> set[int]:
        idxs = tree.query(bbox_geom, predicate="intersects")
        return set(int(i) for i in idxs)


store = SpatialStore()
