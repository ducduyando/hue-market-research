"""Runtime access to the optional ward-normalized population point grid."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from zipfile import BadZipFile

import numpy as np
from shapely import intersects_xy


@dataclass
class PopulationGrid:
    x: np.ndarray
    y: np.ndarray
    weight: np.ndarray
    ward_code: np.ndarray

    def estimate(self, geom_utm, ward_code: str) -> float:
        if geom_utm is None or geom_utm.is_empty:
            return 0.0
        indices = np.flatnonzero(self.ward_code == str(ward_code))
        if not len(indices):
            return 0.0
        selected = intersects_xy(geom_utm, self.x[indices], self.y[indices])
        return float(self.weight[indices[selected]].sum())


def load_population_grid(data_dir: Path, wards_gdf) -> PopulationGrid | None:
    """Load compatible local data, returning None when absent or incompatible."""
    path = Path(data_dir) / "population_grid.npz"
    if not path.is_file() or wards_gdf is None or "ward_code" not in wards_gdf:
        return None
    try:
        with np.load(path, allow_pickle=False) as stored:
            x, y, weight, codes = (stored[name] for name in ("x", "y", "weight", "ward_code"))
        if not all(a.ndim == 1 for a in (x, y, weight, codes)) or not (len(x) == len(y) == len(weight) == len(codes)):
            return None
        if not len(x) or not all(np.isfinite(a).all() for a in (x, y, weight)) or np.any(weight < 0):
            return None
        grid_codes = set(map(str, codes))
        ward_codes = set(wards_gdf.ward_code.astype(str))
        if grid_codes != ward_codes:
            return None
        if "population" in wards_gdf:
            totals = {str(row.ward_code): float(row.population) for row in wards_gdf[["ward_code", "population"]].itertuples(index=False)}
            for code in grid_codes:
                actual = float(weight[codes.astype(str) == code].sum())
                expected = totals[code]
                if not np.isfinite(expected) or not np.isclose(actual, expected, rtol=1e-6, atol=1e-5):
                    return None
        return PopulationGrid(x.astype(float), y.astype(float), weight.astype(float), codes.astype(str))
    except (OSError, BadZipFile, ValueError, KeyError, TypeError, AttributeError):
        return None
