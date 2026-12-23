"""
Step 4: Cached Geocoding & Address Verification Pipeline.

- Tries WeMap Geocoding API v2 when configured, then Photon, then OpenStreetMap Nominatim.
- Bounds all provider requests and accepted coordinates to Hue City's bounding box.
- Persists every geocoding result in `data/raw/geocode_cache.json` to avoid repeated API calls.
- Validates every geocoded coordinate against Hue City's official 2025 polygon boundary.
- Records geocoding method, accuracy level, and verification stats.
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import geopandas as gpd
import requests
from shapely.geometry import Point

from config import (
    GEOCODE_CACHE_PATH,
    GEOCODE_CACHE_REPORT_PATH,
    HUE_BBOX,
    PROCESSED_DIR,
    USER_AGENT,
    WEMAP_API_KEY,
)

STAGING_DIR = PROCESSED_DIR / "_staging"


class CachedGeocoder:
    """Reusable geocoder with persistent JSON cache & Hue City boundary validation."""

    def __init__(self, cache_path: Path = GEOCODE_CACHE_PATH, wemap_api_key: str = WEMAP_API_KEY):
        self.cache_path = cache_path
        self.wemap_api_key = wemap_api_key
        self.cache: dict[str, dict[str, Any]] = {}
        self.provider_stats: dict[str, dict[str, int]] = {
            "attempts": {},
            "successes": {},
            "rejected_outside_bbox": {},
            "cache_hits": {},
        }
        if cache_path.exists():
            try:
                self.cache = json.loads(cache_path.read_text(encoding="utf-8"))
            except Exception:
                self.cache = {}
        self._last_nominatim_ts = 0.0

    def _save_cache(self) -> None:
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        self.cache_path.write_text(
            json.dumps(self.cache, ensure_ascii=False, indent=2), encoding="utf-8"
        )

    def geocode(self, address: str, province_geom=None) -> dict[str, Any]:
        key = address.strip().lower()
        if key in self.cache:
            cached = self.cache[key]
            lon, lat = cached.get("lon"), cached.get("lat")
            if lon is None or lat is None or self._within_hue_bbox(lon, lat):
                provider = str(cached.get("method") or "unknown")
                self.provider_stats["cache_hits"][provider] = (
                    self.provider_stats["cache_hits"].get(provider, 0) + 1
                )
                return {**cached, "from_cache": True}
            self.cache.pop(key)

        result = None
        providers = []
        if self.wemap_api_key:
            providers.append(("wemap_geocoding_api", self._geocode_wemap))
        providers.extend([
            ("photon_osm", self._geocode_photon),
            ("nominatim_osm", self._geocode_nominatim),
        ])
        for provider, geocode_provider in providers:
            stats = self.provider_stats["attempts"]
            stats[provider] = stats.get(provider, 0) + 1
            candidate = geocode_provider(address)
            if candidate is None:
                continue
            if not self._within_hue_bbox(candidate["lon"], candidate["lat"]):
                rejected = self.provider_stats["rejected_outside_bbox"]
                rejected[provider] = rejected.get(provider, 0) + 1
                continue
            successes = self.provider_stats["successes"]
            successes[provider] = successes.get(provider, 0) + 1
            result = candidate
            break

        if result and province_geom is not None:
            pt = Point(result["lon"], result["lat"])
            result["inside_province"] = bool(province_geom.contains(pt))
            if not result["inside_province"]:
                result["accuracy"] = "out_of_bounds"

        entry = result or {
            "address_query": address,
            "lon": None,
            "lat": None,
            "display_name": None,
            "method": "failed",
            "accuracy": "failed",
            "inside_province": False,
            "geocoded_at": datetime.now(timezone.utc).isoformat(),
        }
        self.cache[key] = entry
        self._save_cache()
        return {**entry, "from_cache": False}

    @staticmethod
    def _within_hue_bbox(lon: float, lat: float) -> bool:
        min_lon, min_lat, max_lon, max_lat = HUE_BBOX
        return min_lon <= float(lon) <= max_lon and min_lat <= float(lat) <= max_lat

    def _geocode_wemap(self, address: str) -> dict[str, Any] | None:
        min_lon, min_lat, max_lon, max_lat = HUE_BBOX
        try:
            resp = requests.get(
                "https://apis.wemap.asia/geocode-1/search",
                params={
                    "text": address,
                    "key": self.wemap_api_key,
                    "boundary.country": "VN",
                    "boundary.rect.min_lon": min_lon,
                    "boundary.rect.min_lat": min_lat,
                    "boundary.rect.max_lon": max_lon,
                    "boundary.rect.max_lat": max_lat,
                    "size": 1,
                },
                headers={"User-Agent": USER_AGENT},
                timeout=10,
            )
            if resp.status_code == 200:
                data = resp.json()
                feats = data.get("features", [])
                if feats:
                    lon, lat = feats[0]["geometry"]["coordinates"][:2]
                    return {
                        "address_query": address,
                        "lon": round(float(lon), 6),
                        "lat": round(float(lat), 6),
                        "display_name": feats[0].get("properties", {}).get("label", ""),
                        "method": "wemap_geocoding_api",
                        "accuracy": "high",
                        "geocoded_at": datetime.now(timezone.utc).isoformat(),
                    }
        except Exception:
            pass
        return None

    def _geocode_photon(self, address: str) -> dict[str, Any] | None:
        bbox = ",".join(str(value) for value in HUE_BBOX)
        parts = [p.strip() for p in address.split(",") if p.strip()]
        candidates = [address]
        if len(parts) >= 2:
            candidates.append(f"{parts[0]}, Huế")
            tokens = parts[0].split(" ", 1)
            if len(tokens) == 2 and any(ch.isdigit() for ch in tokens[0]):
                candidates.append(f"{tokens[1]}, Huế")

        for idx, q in enumerate(candidates):
            time.sleep(0.25)
            try:
                resp = requests.get(
                    "https://photon.komoot.io/api/",
                    params={
                        "q": q,
                        "limit": 1,
                        "lat": 16.4637,
                        "lon": 107.5905,
                        "bbox": bbox,
                    },
                    headers={"User-Agent": USER_AGENT},
                    timeout=10,
                )
                if resp.status_code == 200:
                    feats = resp.json().get("features", [])
                    if feats:
                        lon, lat = feats[0]["geometry"]["coordinates"][:2]
                        props = feats[0].get("properties", {})
                        label = ", ".join(
                            str(props.get(k))
                            for k in ("name", "street", "district", "city", "country")
                            if props.get(k)
                        )
                        acc = "high" if idx == 0 else ("medium" if idx == 1 else "street_level")
                        return {
                            "address_query": address,
                            "matched_query": q,
                            "lon": round(float(lon), 6),
                            "lat": round(float(lat), 6),
                            "display_name": label,
                            "method": "photon_osm",
                            "accuracy": acc,
                            "geocoded_at": datetime.now(timezone.utc).isoformat(),
                        }
            except Exception:
                pass
        return None

    def _geocode_nominatim(self, address: str) -> dict[str, Any] | None:
        min_lon, min_lat, max_lon, max_lat = HUE_BBOX
        # Try exact query first, then simplified street + Hue query (helpful when 2025 ward names aren't in Nominatim yet)
        candidates = [address]
        parts = [p.strip() for p in address.split(",") if p.strip()]
        if len(parts) >= 2:
            street_part = parts[0]
            # Strip leading house number for street-level fallback if exact address fails
            candidates.append(f"{street_part}, Huế, Việt Nam")
            tokens = street_part.split(" ", 1)
            if len(tokens) == 2 and any(ch.isdigit() for ch in tokens[0]):
                candidates.append(f"{tokens[1]}, Huế, Việt Nam")

        for idx, q in enumerate(candidates):
            wait = 1.15 - (time.time() - self._last_nominatim_ts)
            if wait > 0:
                time.sleep(wait)
            self._last_nominatim_ts = time.time()
            try:
                resp = requests.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={
                        "q": q,
                        "format": "jsonv2",
                        "limit": 1,
                        "countrycodes": "vn",
                        "viewbox": f"{min_lon},{max_lat},{max_lon},{min_lat}",
                        "bounded": 1,
                    },
                    headers={"User-Agent": USER_AGENT},
                    timeout=12,
                )
                if resp.status_code == 200:
                    items = resp.json()
                    if items:
                        top = items[0]
                        acc = "high" if idx == 0 else ("medium" if idx == 1 else "street_level")
                        return {
                            "address_query": address,
                            "matched_query": q,
                            "lon": round(float(top["lon"]), 6),
                            "lat": round(float(top["lat"]), 6),
                            "display_name": top.get("display_name", ""),
                            "method": "nominatim_osm",
                            "accuracy": acc,
                            "geocoded_at": datetime.now(timezone.utc).isoformat(),
                        }
            except Exception:
                pass
        return None


def run_geocoding_step():
    print("Running Step 4: Geocoding & Coordinate Verification...")
    prov_gdf = gpd.read_file(STAGING_DIR / "province.geojson")
    prov_geom = prov_gdf.geometry.iloc[0]
    wards_gdf = gpd.read_file(STAGING_DIR / "wards.geojson")
    comp_gdf = gpd.read_file(STAGING_DIR / "companies.geojson")

    geocoder = CachedGeocoder()

    # Geocode a sample of official 2025 Hue ward admin center addresses (real addresses from sapnhap.bando.com.vn)
    # to validate the geocoding pipeline + cache + boundary check end-to-end without hammering public Nominatim.
    sample_wards = wards_gdf[wards_gdf["admin_center"].fillna("").str.len() > 5].head(10)
    geocode_audit = []
    provider_results_in_sample: dict[str, int] = {}
    success_count = 0
    in_bounds_count = 0

    for _, row in sample_wards.iterrows():
        raw_addr = row["admin_center"]
        query = f"{raw_addr}, Thành phố Huế, Việt Nam" if "huế" not in raw_addr.lower() else f"{raw_addr}, Việt Nam"
        res = geocoder.geocode(query, province_geom=prov_geom)
        if res.get("lon") is not None:
            success_count += 1
        if res.get("inside_province"):
            in_bounds_count += 1
        geocode_audit.append({
            "ward_code": row["ward_code"],
            "ward_name": row["name"],
            "query": query,
            "lon": res.get("lon"),
            "lat": res.get("lat"),
            "method": res.get("method"),
            "accuracy": res.get("accuracy"),
            "inside_province": res.get("inside_province"),
            "from_cache": res.get("from_cache"),
        })
        provider = str(res.get("method") or "unknown")
        provider_results_in_sample[provider] = provider_results_in_sample.get(provider, 0) + 1

    # Verify all company coordinates are strictly within Hue City 2025 polygon
    inside_mask = comp_gdf.geometry.apply(lambda g: bool(prov_geom.contains(g)))
    valid_companies = int(inside_mask.sum())
    total_companies = int(len(comp_gdf))

    report = {
        "wemap_api_key_configured": bool(WEMAP_API_KEY),
        "provider_attempts_this_run": geocoder.provider_stats["attempts"],
        "provider_successes_this_run": geocoder.provider_stats["successes"],
        "provider_results_rejected_outside_hue_bbox": geocoder.provider_stats["rejected_outside_bbox"],
        "cached_results_by_provider": geocoder.provider_stats["cache_hits"],
        "provider_results_in_sample": provider_results_in_sample,
        "cache_file": GEOCODE_CACHE_REPORT_PATH,
        "cache_entries": len(geocoder.cache),
        "company_records_total": total_companies,
        "company_records_exact_osm_coords": valid_companies,
        "company_inside_province_rate_pct": round(100.0 * valid_companies / max(total_companies, 1), 2),
        "address_geocode_verification_sample": {
            "tested_addresses": len(geocode_audit),
            "geocoded_success": success_count,
            "inside_province_verified": in_bounds_count,
            "success_rate_pct": round(100.0 * success_count / max(len(geocode_audit), 1), 2),
            "samples": geocode_audit,
        },
    }

    (STAGING_DIR / "geocoding_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"  ✓ Verified {valid_companies}/{total_companies} company geometries inside Hue City; "
        f"address geocoder sample: {success_count}/{len(geocode_audit)} resolved ({in_bounds_count} inside Hue)."
    )


if __name__ == "__main__":
    run_geocoding_step()
