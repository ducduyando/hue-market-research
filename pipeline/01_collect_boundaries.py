"""
Step 1: Collect official 2025 Hue City administrative boundaries & population.

Sources:
1. thanglequoc/vietnamese-provinces-database (MIT) — official 2025 codes & GeoJSON list for 46_hue (40 wards/communes).
2. sapnhap.bando.com.vn/pread_json (Vietnam Dept. of Survey, Mapping & GIS) — official 2025 geometry,
   official area (a07_dt), official population (a08_ds), pre-merger history (a05_truocsn), and HQ address (a06_trungtamhc).
"""

from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
import requests

from config import (
    GITHUB_PROVINCE_URL,
    GITHUB_WARDS_LIST_API,
    PROVINCE_CODE,
    PROVINCE_GIS_ID,
    RAW_BOUNDARIES_DIR,
    SAPNHAP_PREAD_URL,
    USER_AGENT,
)

HEADERS = {"User-Agent": USER_AGENT}


def fetch_json(url: str, timeout: int = 30) -> dict | list:
    resp = requests.get(url, headers=HEADERS, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


def fetch_sapnhap_feature(gis_id: str, retries: int = 3) -> dict | None:
    for attempt in range(1, retries + 1):
        try:
            resp = requests.post(
                SAPNHAP_PREAD_URL,
                data={"id": gis_id},
                headers=HEADERS,
                timeout=30,
            )
            if resp.status_code == 200:
                return resp.json()
        except Exception as exc:
            if attempt == retries:
                print(f"  [WARN] Failed sapnhap fetch for {gis_id}: {exc}")
            time.sleep(attempt * 0.7)
    return None


def collect_province() -> dict:
    print("Collecting Layer 1: Hue City (2025) province boundary...")
    gh_province = fetch_json(GITHUB_PROVINCE_URL)
    (RAW_BOUNDARIES_DIR / "province_github_raw.geojson").write_text(
        json.dumps(gh_province, ensure_ascii=False), encoding="utf-8"
    )

    sapnhap_province = fetch_sapnhap_feature(PROVINCE_GIS_ID)
    if sapnhap_province:
        (RAW_BOUNDARIES_DIR / "province_sapnhap_raw.geojson").write_text(
            json.dumps(sapnhap_province, ensure_ascii=False), encoding="utf-8"
        )
    print("  ✓ Saved raw province GeoJSON files.")
    return {"github": True, "sapnhap": sapnhap_province is not None}


def collect_wards() -> dict:
    print("Collecting Layer 2 & Layer 5: 40 Hue City wards/communes (2025) + official population...")
    wards_listing = fetch_json(GITHUB_WARDS_LIST_API)
    ward_files = [item for item in wards_listing if item["name"].endswith(".geojson")]
    print(f"  Found {len(ward_files)} ward files in GitHub dataset.")

    wards_raw_dir = RAW_BOUNDARIES_DIR / "wards_github"
    sapnhap_raw_dir = RAW_BOUNDARIES_DIR / "wards_sapnhap"
    wards_raw_dir.mkdir(parents=True, exist_ok=True)
    sapnhap_raw_dir.mkdir(parents=True, exist_ok=True)

    ward_index = []

    def process_one(item: dict) -> dict:
        fname = item["name"]
        download_url = item["download_url"]
        gh_data = fetch_json(download_url)
        (wards_raw_dir / fname).write_text(
            json.dumps(gh_data, ensure_ascii=False), encoding="utf-8"
        )
        feat = gh_data["features"][0] if gh_data.get("type") == "FeatureCollection" else gh_data
        props = feat.get("properties", {})
        code = str(props.get("code", fname.split("_")[0]))
        gis_id = props.get("gisServerId")

        sapnhap_ok = False
        sapnhap_props = {}
        if gis_id:
            sn_data = fetch_sapnhap_feature(gis_id)
            if sn_data:
                (sapnhap_raw_dir / f"{code}.geojson").write_text(
                    json.dumps(sn_data, ensure_ascii=False), encoding="utf-8"
                )
                sn_feat = (
                    sn_data["features"][0]
                    if sn_data.get("type") == "FeatureCollection"
                    else sn_data
                )
                sapnhap_props = sn_feat.get("properties", {})
                sapnhap_ok = True

        return {
            "file": fname,
            "code": code,
            "name": props.get("fullName") or props.get("name"),
            "gisServerId": gis_id,
            "sapnhap_ok": sapnhap_ok,
            "official_area_km2": sapnhap_props.get("a07_dt"),
            "official_population": sapnhap_props.get("a08_ds"),
            "merged_from": sapnhap_props.get("a05_truocsn"),
            "admin_center": sapnhap_props.get("a06_trungtamhc"),
        }

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [pool.submit(process_one, item) for item in ward_files]
        for fut in as_completed(futures):
            info = fut.result()
            ward_index.append(info)

    ward_index.sort(key=lambda x: x["code"])
    ok_count = sum(1 for w in ward_index if w["sapnhap_ok"])
    pop_count = sum(1 for w in ward_index if w.get("official_population"))
    print(f"  ✓ Collected {len(ward_index)} wards; sapnhap official metadata: {ok_count}/{len(ward_index)}; population: {pop_count}/{len(ward_index)}")

    meta = {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "province_code": PROVINCE_CODE,
        "province_gis_id": PROVINCE_GIS_ID,
        "sources": [
            {
                "name": "sapnhap.bando.com.vn (Cục Đo đạc, Bản đồ và Thông tin địa lý VN)",
                "url": SAPNHAP_PREAD_URL,
                "license": "Dữ liệu công khai của cơ quan Nhà nước (Nghị quyết 1675/NQ-UBTVQH15)",
            },
            {
                "name": "thanglequoc/vietnamese-provinces-database",
                "url": "https://github.com/thanglequoc/vietnamese-provinces-database",
                "license": "MIT License",
            },
        ],
        "wards_count": len(ward_index),
        "sapnhap_enriched_count": ok_count,
        "official_population_count": pop_count,
        "wards": ward_index,
    }
    (RAW_BOUNDARIES_DIR / "collection_manifest.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return meta


if __name__ == "__main__":
    collect_province()
    collect_wards()
