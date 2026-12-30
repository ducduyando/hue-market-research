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
import threading
from collections import deque
from pathlib import Path
from typing import Any, Optional

import geopandas as gpd
import pandas as pd
import psycopg2
from pyproj import Transformer
from shapely import STRtree, line_interpolate_point
from shapely.geometry import LineString, Point, box, mapping
from shapely.ops import unary_union
from unidecode import unidecode

from app.config import settings

logger = logging.getLogger(__name__)

TO_UTM48N_TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True)
TO_WGS84_TRANSFORMER = Transformer.from_crs("EPSG:32648", "EPSG:4326", always_xy=True)
WARD_DISPLAY_SIMPLIFY_METERS = 5.0
MIN_ROAD_COMPONENT_NODES = 15

WALK_SPEED_M_PER_MIN: dict[str, float] = {
    "expressway": 0.0,
    "national": 75.0,
    "provincial": 75.0,
    "main": 78.0,
    "residential": 80.0,
    "internal": 80.0,
    "alley": 75.0,
}

MOTORBIKE_SPEED_M_PER_MIN: dict[str, float] = {
    "expressway": 0.0,
    "national": 550.0,
    "provincial": 480.0,
    "main": 400.0,
    "residential": 300.0,
    "internal": 220.0,
    "alley": 160.0,
}


def _extract_linestrings(geom) -> list[LineString]:
    if geom is None or geom.is_empty:
        return []
    gtype = geom.geom_type
    if gtype == "LineString":
        return [geom] if len(geom.coords) >= 2 else []
    if hasattr(geom, "geoms"):
        out: list[LineString] = []
        for part in geom.geoms:
            out.extend(_extract_linestrings(part))
        return out
    return []


def _split_closed_loop(
    pts: tuple[tuple[float, float], ...],
) -> list[tuple[tuple[float, float], ...]]:
    cum: list[float] = [0.0]
    acc = 0.0
    for k in range(len(pts) - 1):
        acc += math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1])
        cum.append(acc)
    if acc <= 0.0:
        return []
    half = acc * 0.5
    for k in range(len(pts) - 1):
        if cum[k + 1] < half:
            continue
        seg_len = cum[k + 1] - cum[k]
        if seg_len <= 0.0:
            continue
        frac = (half - cum[k]) / seg_len
        if frac <= 1e-9:
            first, second = pts[: k + 1], pts[k:]
        elif frac >= 1.0 - 1e-9:
            first, second = pts[: k + 2], pts[k + 1 :]
        else:
            mid = (
                pts[k][0] + (pts[k + 1][0] - pts[k][0]) * frac,
                pts[k][1] + (pts[k + 1][1] - pts[k][1]) * frac,
            )
            first = pts[: k + 1] + (mid,)
            second = (mid,) + pts[k + 1 :]
        if len(first) >= 2 and len(second) >= 2:
            return [first, second]
        return []
    return []


def normalize_search(text: str) -> str:
    return unidecode(str(text or "")).lower().strip()


def place_provenance(row: pd.Series) -> dict[str, str | None]:
    return {
        key: None if pd.isna(row.get(key)) else str(row[key]).strip() or None
        for key in ("source", "source_ref")
    }


def clean_props(row: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in row.items():
        if k == "geometry":
            continue
        if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
            out[k] = None
        elif pd.isna(v):
            out[k] = None
        elif k == "osm_id":
            out[k] = int(v)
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
        self.company_resolution: Optional[tuple[pd.DataFrame, dict[str, int]]] = None
        self.radar_rows: Optional[list[dict[str, Any]]] = None
        self.quality_report: dict[str, Any] = {}
        self.population_grid = None

        # R-tree spatial indexes (WGS84 & UTM 48N)
        self.province_utm_geom = None
        self.roads_utm_gdf: Optional[gpd.GeoDataFrame] = None
        self.roads_utm_tree: Optional[STRtree] = None
        self.roads_tree: Optional[STRtree] = None
        self.pois_tree: Optional[STRtree] = None
        self.pois_utm_tree: Optional[STRtree] = None
        self.companies_tree: Optional[STRtree] = None
        self.companies_utm_tree: Optional[STRtree] = None
        self.wards_utm_tree: Optional[STRtree] = None

        # Lazy road network routing graph (built on first isochrone request)
        self._road_graph_lock = threading.Lock()
        self._road_graph_ready: bool = False
        self.road_node_coords: list[tuple[float, float]] = []
        self.road_edges: list[tuple[tuple[float, float], ...]] = []
        self.road_edges_mm: list[tuple[tuple[int, int], ...]] = []
        self.road_edge_cumlens: list[tuple[float, ...]] = []
        self.adj_walk: list[list[tuple[int, float, int, bool]]] = []
        self.adj_moto_inbound: list[list[tuple[int, float, int, bool]]] = []
        self.road_snap_nodes: list[int] = []
        self.road_snap_tree: Optional[STRtree] = None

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

        self.population_grid = None
        try:
            from app.services.population_grid import load_population_grid

            self.population_grid = load_population_grid(data_dir, self.wards_gdf)
            if self.population_grid is None:
                logger.info("WorldPop 100 m population grid unavailable or incompatible; using ward area weighting.")
        except (ImportError, OSError, ValueError) as exc:
            logger.warning("Unable to load WorldPop 100 m population grid (%s); using ward area weighting.", exc)

        qr_path = data_dir / "data_quality_report.json"
        if qr_path.exists():
            self.quality_report = json.loads(qr_path.read_text(encoding="utf-8"))

        self.province_utm_geom = None
        self._build_indexes_and_caches()
        self.radar_rows = None
        with self._road_graph_lock:
            self.roads_utm_gdf = None
            self.roads_utm_tree = None
            self._road_graph_ready = False
            self.road_node_coords = []
            self.road_edges = []
            self.road_edges_mm = []
            self.road_edge_cumlens = []
            self.adj_walk = []
            self.adj_moto_inbound = []
            self.road_snap_nodes = []
            self.road_snap_tree = None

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

        # Rebuild once per immutable data snapshot, before any spatial filtering.
        from app.services.analytics import resolve_company_entities

        self.company_resolution = resolve_company_entities(self.pois_gdf, self.companies_gdf)

        # Searchable normalized text columns
        self.wards_gdf["_search"] = self.wards_gdf["name"].map(normalize_search)
        self.pois_gdf["_search"] = (
            self.pois_gdf["name"].fillna("") + " " + self.pois_gdf["address"].fillna("") + " " + self.pois_gdf["category_vi"].fillna("")
        ).map(normalize_search)
        self.companies_gdf["_search"] = (
            self.companies_gdf["name"].fillna("") + " " + self.companies_gdf["address"].fillna("") + " " + self.companies_gdf["industry"].fillna("")
        ).map(normalize_search)

        # Metric projections (UTM 48N — Hue City)
        self.province_utm_geom = (
            self.province_gdf.to_crs("EPSG:32648").geometry.iloc[0]
            if not self.province_gdf.empty
            else None
        )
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

    def _ensure_roads_utm_unlocked(self) -> None:
        if self.roads_utm_gdf is not None and self.roads_utm_tree is not None:
            return
        if self.roads_gdf is None or self.roads_gdf.empty:
            self.roads_utm_gdf = None
            self.roads_utm_tree = None
            return
        roads_utm = self.roads_gdf.to_crs("EPSG:32648")
        self.roads_utm_gdf = roads_utm
        self.roads_utm_tree = STRtree(roads_utm.geometry.values)

    def ensure_roads_utm(self) -> None:
        if self.roads_utm_gdf is not None and self.roads_utm_tree is not None:
            return
        with self._road_graph_lock:
            self._ensure_roads_utm_unlocked()

    def ensure_road_network(self) -> None:
        if self._road_graph_ready:
            return
        with self._road_graph_lock:
            if self._road_graph_ready:
                return
            self._build_road_network_unlocked()
            self._road_graph_ready = True

    def _build_road_network_unlocked(self) -> None:
        self.road_node_coords = []
        self.road_edges = []
        self.road_edges_mm = []
        self.road_edge_cumlens = []
        self.adj_walk = []
        self.adj_moto_inbound = []
        self.road_snap_nodes = []
        self.road_snap_tree = None

        self._ensure_roads_utm_unlocked()
        roads_utm = self.roads_utm_gdf
        if roads_utm is None or roads_utm.empty:
            return
        raw_geoms = roads_utm.geometry.values
        if "road_class" in roads_utm.columns:
            raw_classes = roads_utm["road_class"].fillna("residential").astype(str).tolist()
        else:
            raw_classes = ["residential"] * len(roads_utm)
        if "oneway" in roads_utm.columns:
            raw_oneways = roads_utm["oneway"].fillna("").astype(str).str.strip().str.lower().tolist()
        else:
            raw_oneways = [""] * len(roads_utm)

        src_geoms = []
        road_classes: list[str] = []
        oneways: list[str] = []
        for g, rc, ow in zip(raw_geoms, raw_classes, raw_oneways):
            if g is not None and not g.is_empty:
                src_geoms.append(g)
                road_classes.append(rc)
                oneways.append(ow)

        if not src_geoms:
            return

        noded = unary_union(src_geoms)
        lines = _extract_linestrings(noded)
        if not lines:
            return

        mids = line_interpolate_point(lines, 0.5, normalized=True)
        src_tree = STRtree(src_geoms)
        nearest_src_idxs = src_tree.nearest(mids)

        node_key_to_id: dict[tuple[float, float], int] = {}
        coords: list[tuple[float, float]] = []
        road_edges: list[tuple[tuple[float, float], ...]] = []
        road_edges_mm: list[tuple[tuple[int, int], ...]] = []
        road_edge_cumlens: list[tuple[float, ...]] = []
        adj_walk: list[list[tuple[int, float, int, bool]]] = []
        adj_moto_inbound: list[list[tuple[int, float, int, bool]]] = []

        def _get_node(pt_xy: tuple[float, float]) -> int:
            nid = node_key_to_id.get(pt_xy)
            if nid is None:
                nid = len(coords)
                node_key_to_id[pt_xy] = nid
                coords.append(pt_xy)
                adj_walk.append([])
                adj_moto_inbound.append([])
            return nid

        def _add_edge_segment(
            seg_pts: tuple[tuple[float, float], ...],
            u: int,
            v: int,
            rc: str,
            ow: str,
            src_geom,
        ) -> None:
            walk_speed = WALK_SPEED_M_PER_MIN.get(rc, 78.0)
            moto_speed = MOTORBIKE_SPEED_M_PER_MIN.get(rc, 250.0)
            if walk_speed <= 0.0 and moto_speed <= 0.0:
                return
            cum_list = [0.0]
            acc = 0.0
            for k in range(len(seg_pts) - 1):
                acc += math.hypot(seg_pts[k + 1][0] - seg_pts[k][0], seg_pts[k + 1][1] - seg_pts[k][1])
                cum_list.append(acc)
            if acc <= 0.0:
                return
            pts_mm = tuple((int(round(p[0] * 1000.0)), int(round(p[1] * 1000.0))) for p in seg_pts)
            edge_id = len(road_edges)
            road_edges.append(seg_pts)
            road_edges_mm.append(pts_mm)
            road_edge_cumlens.append(tuple(cum_list))

            if walk_speed > 0.0:
                t_walk = acc / walk_speed
                adj_walk[u].append((v, t_walk, edge_id, True))
                adj_walk[v].append((u, t_walk, edge_id, False))

            if moto_speed > 0.0:
                t_moto = acc / moto_speed
                if ow in ("yes", "true", "1", "-1"):
                    seg_line = LineString(seg_pts)
                    q1 = seg_line.interpolate(0.25, normalized=True)
                    q2 = seg_line.interpolate(0.75, normalized=True)
                    p1 = float(src_geom.project(q1))
                    p2 = float(src_geom.project(q2))
                    delta = p2 - p1
                    if src_geom.is_ring and abs(delta) > src_geom.length * 0.5:
                        forward_u_to_v = delta < 0
                    else:
                        forward_u_to_v = delta >= 0
                    if ow == "-1":
                        forward_u_to_v = not forward_u_to_v
                    # Store reversed edge so Dijkstra outward from destination finds inbound reachability
                    if forward_u_to_v:
                        adj_moto_inbound[v].append((u, t_moto, edge_id, False))
                    else:
                        adj_moto_inbound[u].append((v, t_moto, edge_id, True))
                else:
                    adj_moto_inbound[u].append((v, t_moto, edge_id, True))
                    adj_moto_inbound[v].append((u, t_moto, edge_id, False))

        for line, src_idx_raw in zip(lines, nearest_src_idxs):
            src_idx = int(src_idx_raw)
            length_m = float(line.length)
            if length_m <= 0.0:
                continue
            rc = road_classes[src_idx]
            walk_speed = WALK_SPEED_M_PER_MIN.get(rc, 78.0)
            moto_speed = MOTORBIKE_SPEED_M_PER_MIN.get(rc, 250.0)
            if walk_speed <= 0.0 and moto_speed <= 0.0:
                continue
            ow = oneways[src_idx]
            sg = src_geoms[src_idx]

            line_coords = line.coords
            c0 = line_coords[0]
            c1 = line_coords[-1]
            u_key = (round(float(c0[0]), 1), round(float(c0[1]), 1))
            v_key = (round(float(c1[0]), 1), round(float(c1[1]), 1))
            pts = tuple((float(p[0]), float(p[1])) for p in line_coords)

            if u_key == v_key:
                halves = _split_closed_loop(pts)
                if len(halves) == 2:
                    u = _get_node(u_key)
                    mid_pt = halves[0][-1]
                    mid_id = len(coords)
                    coords.append((round(mid_pt[0], 1), round(mid_pt[1], 1)))
                    adj_walk.append([])
                    adj_moto_inbound.append([])
                    _add_edge_segment(halves[0], u, mid_id, rc, ow, sg)
                    _add_edge_segment(halves[1], mid_id, u, rc, ow, sg)
                continue

            u = _get_node(u_key)
            v = _get_node(v_key)
            _add_edge_segment(pts, u, v, rc, ow, sg)

        # Connected components over undirected edges: keep only components with >= 15 nodes for snapping
        n_nodes = len(coords)
        visited = [False] * n_nodes
        snap_nodes: list[int] = []
        for start in range(n_nodes):
            if visited[start]:
                continue
            comp: list[int] = []
            q: deque[int] = deque([start])
            visited[start] = True
            while q:
                cur = q.popleft()
                comp.append(cur)
                for nxt, *_ in adj_walk[cur]:
                    if not visited[nxt]:
                        visited[nxt] = True
                        q.append(nxt)
            if len(comp) >= MIN_ROAD_COMPONENT_NODES:
                snap_nodes.extend(comp)

        self.road_node_coords = coords
        self.road_edges = road_edges
        self.road_edges_mm = road_edges_mm
        self.road_edge_cumlens = road_edge_cumlens
        self.adj_walk = adj_walk
        self.adj_moto_inbound = adj_moto_inbound
        self.road_snap_nodes = snap_nodes
        if snap_nodes:
            self.road_snap_tree = STRtree([Point(coords[nid]) for nid in snap_nodes])


store = SpatialStore()
