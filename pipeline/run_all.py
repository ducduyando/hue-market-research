"""Orchestrator script to run the entire reproducible ETL pipeline end-to-end."""

import subprocess
import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
STEPS = [
    "01_collect_boundaries.py",
    "02_collect_osm.py",
    "02b_collect_overture.py",
    "03_clean_normalize.py",
    "04_geocode_companies.py",
    "05_spatial_join_validate.py",
    "06_load_postgis.py",
]


def main():
    for step in STEPS:
        script = PIPELINE_DIR / step
        print(f"\n{'=' * 70}\nRunning {step}\n{'=' * 70}")
        subprocess.run([sys.executable, str(script)], check=True)
    print("\n✓ Full ETL pipeline completed successfully.")


if __name__ == "__main__":
    main()
