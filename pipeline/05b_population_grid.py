"""Build a compact, ward-normalized population point grid from a WorldPop TIFF.

Example: python pipeline/05b_population_grid.py --raster path/to/vnm_pop_2025_CN_100m_R2025A_v1.tif
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import from_bounds
from shapely import contains_xy

SOURCE_URL = "https://hub.worldpop.org/geodata/summary?id=75407"
DOI = "10.5258/SOTON/WP00839"
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "processed" / "population_grid.npz"


def build_population_grid(raster_path: Path, wards_path: Path, output_path: Path) -> None:
    wards = gpd.read_file(wards_path)
    if wards.crs is None or "ward_code" not in wards or "population" not in wards:
        raise ValueError("wards must have a CRS, ward_code, and population columns")
    if len(wards) != 40 or wards.ward_code.astype(str).nunique() != 40:
        raise ValueError("expected exactly 40 unique wards")

    all_x: list[np.ndarray] = []
    all_y: list[np.ndarray] = []
    all_w: list[np.ndarray] = []
    all_codes: list[np.ndarray] = []
    assigned_cells: set[tuple[int, int]] = set()
    with rasterio.open(raster_path) as src:
        if src.crs is None:
            raise ValueError("population raster has no CRS")
        if (
            src.crs.to_epsg() != 4326
            or not math.isclose(abs(src.transform.a), 1 / 1200, rel_tol=0, abs_tol=1e-7)
            or not math.isclose(abs(src.transform.e), 1 / 1200, rel_tol=0, abs_tol=1e-7)
            or not math.isclose(src.transform.b, 0.0, abs_tol=1e-12)
            or not math.isclose(src.transform.d, 0.0, abs_tol=1e-12)
        ):
            raise ValueError("expected a geographic EPSG:4326 raster at 3 arc-second resolution")
        to_utm = Transformer.from_crs(src.crs, "EPSG:32648", always_xy=True)
        wards_src = wards.to_crs(src.crs)
        for _, ward in wards_src.iterrows():
            code = str(ward.ward_code)
            total = float(wards.loc[wards.ward_code.astype(str) == code, "population"].iloc[0])
            if not np.isfinite(total) or total < 0:
                raise ValueError(f"invalid population total for ward {code}")
            geom = ward.geometry
            raw_win = from_bounds(*geom.bounds, transform=src.transform)
            c0, r0 = math.floor(raw_win.col_off), math.floor(raw_win.row_off)
            c1, r1 = math.ceil(raw_win.col_off + raw_win.width), math.ceil(raw_win.row_off + raw_win.height)
            c0, r0 = max(0, c0), max(0, r0)
            c1, r1 = min(src.width, c1), min(src.height, r1)
            win = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
            if win.width <= 0 or win.height <= 0:
                raise ValueError(f"ward {code} lies outside raster")
            values = src.read(1, window=win, masked=True).astype("float64")
            transform = src.window_transform(win)
            rows, cols = np.indices(values.shape)
            sx = transform.c + (cols + 0.5) * transform.a + (rows + 0.5) * transform.b
            sy = transform.f + (cols + 0.5) * transform.d + (rows + 0.5) * transform.e
            valid = (~np.ma.getmaskarray(values)) & np.isfinite(values.filled(0)) & (values.filled(0) > 0)
            valid &= contains_xy(geom, sx, sy)
            rr, cc = np.where(valid)
            global_rows = rr + int(win.row_off)
            global_cols = cc + int(win.col_off)
            keep = np.fromiter(
                ((int(r), int(c)) not in assigned_cells for r, c in zip(global_rows, global_cols)),
                dtype=bool,
                count=len(rr),
            )
            rr, cc = rr[keep], cc[keep]
            global_rows, global_cols = global_rows[keep], global_cols[keep]
            if not len(rr):
                raise ValueError(f"ward {code} has no uniquely assigned positive population pixels")
            assigned_cells.update((int(r), int(c)) for r, c in zip(global_rows, global_cols))
            raw = values.data[rr, cc]
            # Cell centers fall in at most one ward; strict contains excludes shared boundaries.
            xx = transform.c + (cc + 0.5) * transform.a + (rr + 0.5) * transform.b
            yy = transform.f + (cc + 0.5) * transform.d + (rr + 0.5) * transform.e
            ux, uy = to_utm.transform(xx, yy)
            weights = raw * (total / float(raw.sum())) if raw.sum() else np.full(len(raw), total / len(raw))
            all_x.append(np.asarray(ux, dtype="float64")); all_y.append(np.asarray(uy, dtype="float64"))
            all_w.append(np.asarray(weights, dtype="float64")); all_codes.append(np.full(len(raw), code, dtype="U16"))

    output_path.parent.mkdir(parents=True, exist_ok=True)
    provenance = {
        "source_url": SOURCE_URL, "doi": DOI, "dataset": "Vietnam 2025 constrained population, 100m, R2025A v1",
        "source_file": raster_path.name, "source_crs": "EPSG:4326", "source_resolution": "3 arc-seconds", "output_crs": "EPSG:32648",
        "normalization": "positive pixel counts normalized within each ward to wards.geojson population total",
        "ward_count": 40,
    }
    np.savez_compressed(output_path, x=np.concatenate(all_x), y=np.concatenate(all_y),
                        weight=np.concatenate(all_w), ward_code=np.concatenate(all_codes),
                        provenance=np.asarray(json.dumps(provenance, sort_keys=True)))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raster", required=True, type=Path)
    parser.add_argument("--wards", type=Path, default=Path(__file__).resolve().parents[1] / "data/processed/wards.geojson")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    build_population_grid(args.raster, args.wards, args.output)
    print(f"Wrote {args.output}")


if __name__ == "__main__":
    main()
