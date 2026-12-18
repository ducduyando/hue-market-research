"""
Step 2: Collect OpenStreetMap real-world data for Hue City (Layers 3, 4, 6).

Source: Geofabrik Vietnam Daily Extract (vietnam-latest.osm.pbf, ODbL 1.0).
Extracts all Roads, POIs, and Commercial/Corporate Entities within Hue City's bounding box
using pyosmium (C++ streaming parser) and stores raw GeoJSON/JSON files before cleaning/clipping.
"""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import requests
import osmium

from config import (
    GEOFABRIK_PBF_LOCAL,
    GEOFABRIK_VIETNAM_PBF_URL,
    HUE_BBOX,
    RAW_OSM_DIR,
    USER_AGENT,
)

MIN_LON, MIN_LAT, MAX_LON, MAX_LAT = HUE_BBOX

ROAD_HIGHWAY_TYPES = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
    "living_street",
    "service",
    "track",
}

POI_AMENITIES = {
    "restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "ice_cream", "biergarten",
    "marketplace", "school", "university", "college", "kindergarten", "language_school",
    "hospital", "clinic", "doctors", "pharmacy", "dentist",
    "bank", "atm", "townhall", "courthouse", "police", "post_office", "public_building",
    "community_centre", "library", "cinema", "theatre", "fuel", "bus_station", "ferry_terminal",
    "place_of_worship",
}

POI_SHOPS = {
    "supermarket", "convenience", "department_store", "mall", "greengrocer", "general",
    "bakery", "beverages", "butcher", "seafood", "clothes", "shoes", "electronics",
    "mobile_phone", "computer", "hardware", "furniture", "cosmetics", "jewelry",
    "books", "stationery", "gift", "bicycle", "motorcycle", "car", "car_repair",
    "optician", "hairdresser", "beauty", "laundry", "florist", "pet", "toys",
}

POI_TOURISM = {
    "hotel", "motel", "guest_house", "hostel", "resort", "apartment", "chalet",
    "attraction", "museum", "viewpoint", "theme_park", "gallery", "artwork", "information",
}

POI_LEISURE = {
    "park", "stadium", "sports_centre", "water_park", "amusement_arcade", "fitness_centre",
    "swimming_pool", "golf_course", "marina", "garden",
}

COMPANY_NAME_PATTERN = re.compile(
    r"(công\s*ty|tnhh|cổ\s*phần|\bcp\b|\bcty\b|doanh\s*nghiệp|chi\s*nhánh|tập\s*đoàn|"
    r"xí\s*nghiệp|nhà\s*máy|hợp\s*tác\s*xã|\bhtx\b|ngân\s*hàng|bảo\s*hiểm|viễn\s*thông|"
    r"bất\s*động\s*sản|vận\s*tải|xây\s*dựng|du\s*lịch|thương\s*mại|dịch\s*vụ|"
    r"\bco\.,?\s*ltd\b|\bjsc\b|\bcorp\b|\bgroup\b|viettel|vnpt|mobifone|fpt|vietcombank|"
    r"bidv|vietinbank|agribank|sacombank|techcombank|mb\s*bank|vpbank|acb|shb|hdbank|"
    r"tpbank|vib|ocb|eximbank|seabank|baoviet|prudential|manulife|sun\s*life|aia|"
    r"petrolimex|pvoil|vinmart|winmart|coopmart|go!\s*huế|big\s*c|lotte|aeon|"
    r"the\s*gioi\s*di\s*dong|thế\s*giới\s*di\s*động|điện\s*máy\s*xanh|bách\s*hóa\s*xanh|"
    r"long\s*châu|pharmacity|highlands|trung\s*nguyên|phúc\s*long|kfc|lotteria|jollibee)",
    re.IGNORECASE,
)


def in_bbox(lon: float, lat: float) -> bool:
    return MIN_LON <= lon <= MAX_LON and MIN_LAT <= lat <= MAX_LAT


def download_geofabrik_pbf() -> None:
    if GEOFABRIK_PBF_LOCAL.exists() and GEOFABRIK_PBF_LOCAL.stat().st_size > 100_000_000:
        size_mb = GEOFABRIK_PBF_LOCAL.stat().st_size / (1024 * 1024)
        print(f"Using cached Geofabrik PBF ({size_mb:.1f} MB): {GEOFABRIK_PBF_LOCAL}")
        return

    print(f"Downloading Geofabrik Vietnam OSM PBF from {GEOFABRIK_VIETNAM_PBF_URL} ...")
    t0 = time.time()
    head = requests.head(
        GEOFABRIK_VIETNAM_PBF_URL,
        headers={"User-Agent": USER_AGENT},
        allow_redirects=True,
        timeout=30,
    )
    head.raise_for_status()
    final_url = head.url
    total = int(head.headers.get("content-length", 0))
    accept_ranges = "bytes" in head.headers.get("accept-ranges", "").lower()

    tmp_path = GEOFABRIK_PBF_LOCAL.with_suffix(".pbf.part")
    if accept_ranges and total > 20_000_000:
        num_parts = 4
        part_size = (total + num_parts - 1) // num_parts
        part_files = [GEOFABRIK_PBF_LOCAL.with_suffix(f".part{i}") for i in range(num_parts)]

        def fetch_part(idx: int) -> None:
            start = idx * part_size
            end = min(total - 1, (idx + 1) * part_size - 1)
            expected = end - start + 1
            pf = part_files[idx]
            if pf.exists() and pf.stat().st_size == expected:
                return
            for attempt in range(1, 4):
                try:
                    with requests.get(
                        final_url,
                        headers={"User-Agent": USER_AGENT, "Range": f"bytes={start}-{end}"},
                        stream=True,
                        timeout=60,
                    ) as resp:
                        resp.raise_for_status()
                        with open(pf, "wb") as f:
                            for chunk in resp.iter_content(chunk_size=512 * 1024):
                                if chunk:
                                    f.write(chunk)
                    if pf.stat().st_size == expected:
                        print(f"  ✓ Part {idx + 1}/{num_parts} complete ({expected / 1e6:.1f} MB)")
                        return
                except Exception as exc:
                    if attempt == 3:
                        raise
                    print(f"  [WARN] Retry part {idx + 1} (attempt {attempt}): {exc}")
                    time.sleep(2 * attempt)

        with ThreadPoolExecutor(max_workers=num_parts) as pool:
            list(pool.map(fetch_part, range(num_parts)))

        with open(tmp_path, "wb") as out_f:
            for pf in part_files:
                with open(pf, "rb") as in_f:
                    while True:
                        buf = in_f.read(4 * 1024 * 1024)
                        if not buf:
                            break
                        out_f.write(buf)
                pf.unlink(missing_ok=True)
        tmp_path.rename(GEOFABRIK_PBF_LOCAL)
        print(f"  ✓ Download complete in {time.time() - t0:.1f}s ({total / 1e6:.1f} MB).")
        return

    downloaded = 0
    with requests.get(
        final_url,
        headers={"User-Agent": USER_AGENT},
        stream=True,
        timeout=120,
    ) as resp:
        resp.raise_for_status()
        with open(tmp_path, "wb") as f:
            for chunk in resp.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    f.write(chunk)
                    downloaded += len(chunk)
    tmp_path.rename(GEOFABRIK_PBF_LOCAL)
    print(f"  ✓ Download complete in {time.time() - t0:.1f}s ({downloaded / 1e6:.1f} MB).")


class HueOSMExtractor(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.roads: list[dict] = []
        self.pois: list[dict] = []
        self.companies: list[dict] = []

    @staticmethod
    def _tags_dict(tags) -> dict[str, str]:
        return {t.k: t.v for t in tags}

    def _classify_point_record(self, osm_type: str, osm_id: int, lon: float, lat: float, tags: dict[str, str]):
        amenity = tags.get("amenity", "")
        shop = tags.get("shop", "")
        tourism = tags.get("tourism", "")
        leisure = tags.get("leisure", "")
        historic = tags.get("historic", "")
        office = tags.get("office", "")
        industrial = tags.get("industrial", "")
        landuse = tags.get("landuse", "")
        craft = tags.get("craft", "")
        railway = tags.get("railway", "")
        name = tags.get("name", "").strip()

        is_poi = (
            amenity in POI_AMENITIES
            or shop in POI_SHOPS
            or tourism in POI_TOURISM
            or leisure in POI_LEISURE
            or bool(historic and name)
            or (landuse == "industrial" and bool(name))
            or bool(industrial)
            or (office == "government")
            or (railway in ("station", "halt"))
        )

        if is_poi:
            self.pois.append({
                "osm_type": osm_type,
                "osm_id": osm_id,
                "lon": round(lon, 6),
                "lat": round(lat, 6),
                "tags": tags,
            })

        is_company = (
            (bool(office) and office != "government")
            or bool(tags.get("company"))
            or bool(industrial)
            or (landuse == "industrial" and bool(name))
            or bool(craft)
            or (bool(name) and bool(COMPANY_NAME_PATTERN.search(name)))
            or (amenity in ("bank", "pharmacy", "fuel") and bool(name))
            or (tourism in ("hotel", "resort") and bool(name))
            or (shop in ("supermarket", "mall", "department_store", "car", "electronics", "mobile_phone") and bool(name))
        )

        if is_company and (name or office or industrial or craft):
            self.companies.append({
                "osm_type": osm_type,
                "osm_id": osm_id,
                "lon": round(lon, 6),
                "lat": round(lat, 6),
                "tags": tags,
            })

    def node(self, n):
        if not n.location.valid():
            return
        lon, lat = n.location.lon, n.location.lat
        if not in_bbox(lon, lat):
            return
        if len(n.tags) == 0:
            return
        tags = self._tags_dict(n.tags)
        self._classify_point_record("node", n.id, lon, lat, tags)

    def way(self, w):
        if len(w.tags) == 0 or len(w.nodes) < 2:
            return
        tags = self._tags_dict(w.tags)
        highway = tags.get("highway")

        # Extract roads
        if highway in ROAD_HIGHWAY_TYPES:
            coords = []
            any_in = False
            for nd in w.nodes:
                if nd.location.valid():
                    lon, lat = nd.location.lon, nd.location.lat
                    if in_bbox(lon, lat):
                        any_in = True
                    coords.append([round(lon, 6), round(lat, 6)])
            if any_in and len(coords) >= 2:
                self.roads.append({
                    "osm_id": w.id,
                    "highway": highway,
                    "name": tags.get("name", ""),
                    "ref": tags.get("ref", ""),
                    "oneway": tags.get("oneway", ""),
                    "surface": tags.get("surface", ""),
                    "lanes": tags.get("lanes", ""),
                    "coords": coords,
                })
            return

        # Extract polygon/building POIs and companies by centroid of valid nodes
        relevant = any(
            k in tags
            for k in ("amenity", "shop", "tourism", "leisure", "historic", "office", "industrial", "craft", "company", "landuse", "railway")
        )
        if not relevant:
            return
        lons, lats = [], []
        for nd in w.nodes:
            if nd.location.valid():
                lons.append(nd.location.lon)
                lats.append(nd.location.lat)
        if not lons:
            return
        clon = sum(lons) / len(lons)
        clat = sum(lats) / len(lats)
        if not in_bbox(clon, clat):
            return
        self._classify_point_record("way", w.id, clon, clat, tags)


def run_extraction():
    download_geofabrik_pbf()
    print("Extracting Hue City roads, POIs, and commercial/enterprise records from PBF...")
    t0 = time.time()
    handler = HueOSMExtractor()
    handler.apply_file(str(GEOFABRIK_PBF_LOCAL), locations=True, idx="flex_mem")
    elapsed = time.time() - t0
    print(
        f"  ✓ Extracted in {elapsed:.1f}s: "
        f"{len(handler.roads):,} roads, {len(handler.pois):,} POIs, {len(handler.companies):,} companies/enterprises (bbox pre-clip)."
    )

    (RAW_OSM_DIR / "hue_roads_raw.json").write_text(
        json.dumps(handler.roads, ensure_ascii=False), encoding="utf-8"
    )
    (RAW_OSM_DIR / "hue_pois_raw.json").write_text(
        json.dumps(handler.pois, ensure_ascii=False), encoding="utf-8"
    )
    (RAW_OSM_DIR / "hue_companies_raw.json").write_text(
        json.dumps(handler.companies, ensure_ascii=False), encoding="utf-8"
    )

    manifest = {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "source_name": "OpenStreetMap via Geofabrik Vietnam Daily Extract",
        "source_url": GEOFABRIK_VIETNAM_PBF_URL,
        "license": "Open Database License (ODbL 1.0) — © OpenStreetMap contributors",
        "bbox_prefilter": HUE_BBOX,
        "extraction_seconds": round(elapsed, 2),
        "raw_counts": {
            "roads": len(handler.roads),
            "pois": len(handler.pois),
            "companies": len(handler.companies),
        },
    }
    (RAW_OSM_DIR / "osm_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("  ✓ Saved raw OSM JSON files and manifest.")


if __name__ == "__main__":
    run_extraction()
