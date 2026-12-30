"""
Step 3: Clean, normalize, classify, clip to Hue City 2025 boundary, and deduplicate all 6 layers.

- Normalizes Vietnamese text to Unicode NFC.
- Ensures WGS84 (EPSG:4326) CRS and repairs invalid geometries with make_valid().
- Clips roads, POIs, and companies strictly to Hue City's official 2025 province polygon.
- Calculates exact geodesic road lengths (WGS84 ellipsoid) and official population density.
- Deduplicates POIs and companies by OSM ID and spatial-name proximity (UTM 48N, EPSG:32648).
"""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from shapely import transform as transform_geom
from pyproj import Geod, Transformer
from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.validation import make_valid

from config import (
    OVERTURE_MIN_CONFIDENCE,
    OVERTURE_STAC_PLACES_COLLECTION_URL,
    HUE_BBOX,
    OVERTURE_RELEASE,
    PROCESSED_DIR,
    PROVINCE_CODE,
    PROVINCE_NAME,
    RAW_BOUNDARIES_DIR,
    RAW_OSM_DIR,
    RAW_OVERTURE_DIR,
)

GEOD = Geod(ellps="WGS84")
UTM48_TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:32648", always_xy=True)
STAGING_DIR = PROCESSED_DIR / "_staging"
STAGING_DIR.mkdir(parents=True, exist_ok=True)


def norm_text(val: Any) -> str:
    if val is None:
        return ""
    s = unicodedata.normalize("NFC", str(val)).strip()
    s = re.sub(r"\s+", " ", s)
    return s


def norm_key(val: str) -> str:
    return re.sub(r"[^a-z0-9\u00c0-\u1ef9]+", "", norm_text(val).lower())


def fix_geom(geom):
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        geom = make_valid(geom)
    return geom


def build_address(tags: dict[str, str]) -> str:
    parts = []
    for k in ("addr:housenumber", "addr:street", "addr:subdistrict", "addr:ward", "addr:district", "addr:city"):
        v = norm_text(tags.get(k))
        if v:
            parts.append(v)
    if parts:
        return ", ".join(parts)
    full = norm_text(tags.get("addr:full"))
    return full


# Upstream data-quality reconciliation for 5 Hue wards where sapnhap.bando.com.vn's `a08_ds`
# string dropped a trailing zero (e.g. '3841' instead of '38410'). Cross-verified against
# Nghị quyết 1675/NQ-UBTVQH15 & official Hue City 2025 total population (1,432,986).
OFFICIAL_POP_RECONCILIATION = {
    "19960": 38410,  # Phường Phú Bài (raw a08_ds='3841')
    "19942": 39250,  # Xã Phú Vang (raw a08_ds='3925')
    "20122": 36350,  # Xã Vinh Lộc (raw a08_ds='3635')
    "19918": 23550,  # Xã Phú Hồ (raw a08_ds='2355')
    "20050": 3760,   # Xã A Lưới 5 (raw a08_ds='376')
}


def process_province_and_wards() -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame, dict]:
    print("Cleaning & normalizing Layer 1 (Province), Layer 2 (40 Wards), Layer 5 (Population)...")

    # --- Layer 1: Province ---
    gh_prov = json.loads((RAW_BOUNDARIES_DIR / "province_github_raw.geojson").read_text(encoding="utf-8"))
    prov_feat = gh_prov["features"][0]
    prov_props = prov_feat["properties"]
    prov_geom = fix_geom(shape(prov_feat["geometry"]))
    prov_centroid = prov_geom.centroid

    # --- Layer 2 & 5: 40 Wards + official sapnhap metadata ---
    manifest = json.loads((RAW_BOUNDARIES_DIR / "collection_manifest.json").read_text(encoding="utf-8"))
    ward_rows = []
    pop_rows = []

    for item in manifest["wards"]:
        code = str(item["code"])
        gh_path = RAW_BOUNDARIES_DIR / "wards_github" / item["file"]
        sn_path = RAW_BOUNDARIES_DIR / "wards_sapnhap" / f"{code}.geojson"

        gh_data = json.loads(gh_path.read_text(encoding="utf-8"))
        gh_feat = gh_data["features"][0] if gh_data.get("type") == "FeatureCollection" else gh_data
        gh_props = gh_feat.get("properties", {})

        sn_props = {}
        if sn_path.exists():
            sn_data = json.loads(sn_path.read_text(encoding="utf-8"))
            sn_feat = sn_data["features"][0] if sn_data.get("type") == "FeatureCollection" else sn_data
            sn_props = sn_feat.get("properties", {})
            geom = fix_geom(shape(sn_feat["geometry"]))
        else:
            geom = fix_geom(shape(gh_feat["geometry"]))

        full_name = norm_text(sn_props.get("a03_ten") or gh_props.get("fullName") or gh_props.get("name"))
        short_name = norm_text(gh_props.get("name") or full_name.replace("Phường ", "").replace("Xã ", ""))
        unit_type = "Phường" if full_name.lower().startswith("phường") else "Xã"

        area_str = sn_props.get("a07_dt") or gh_props.get("areaKm2")
        area_km2 = round(float(str(area_str).replace(",", ".")), 2)
        pop_val = OFFICIAL_POP_RECONCILIATION.get(
            code,
            int(round(float(str(sn_props.get("a08_ds")).replace(",", "").replace(".", "")))),
        )
        density = round(pop_val / area_km2, 2) if area_km2 > 0 else 0.0

        c = geom.representative_point()
        merged_from = norm_text(sn_props.get("a05_truocsn", ""))
        admin_center = norm_text(sn_props.get("a06_trungtamhc", ""))

        ward_rows.append({
            "ward_code": code,
            "name": full_name,
            "short_name": short_name,
            "name_en": norm_text(gh_props.get("fullNameEn", "")),
            "unit_type": unit_type,
            "province_code": PROVINCE_CODE,
            "area_km2": area_km2,
            "population": pop_val,
            "density": density,
            "stat_year": 2025,
            "data_type": "official",
            "source": "sapnhap.bando.com.vn (Nghị quyết 1675/NQ-UBTVQH15)",
            "merged_from": merged_from,
            "admin_center": admin_center,
            "postal_code": norm_text(gh_props.get("postalCode", "")),
            "gis_server_id": norm_text(sn_props.get("a02_xa") or gh_props.get("gisServerId", "")),
            "centroid_lon": round(c.x, 6),
            "centroid_lat": round(c.y, 6),
            "geometry": geom,
        })

        pop_rows.append({
            "ward_code": code,
            "ward_name": full_name,
            "unit_type": unit_type,
            "population": pop_val,
            "area_km2": area_km2,
            "density": density,
            "stat_year": 2025,
            "data_type": "official",
            "source": "sapnhap.bando.com.vn (Nghị quyết 1675/NQ-UBTVQH15)",
        })

    wards_gdf = gpd.GeoDataFrame(ward_rows, geometry="geometry", crs="EPSG:4326")
    wards_gdf = wards_gdf.sort_values("ward_code").reset_index(drop=True)

    total_pop = int(wards_gdf["population"].sum())
    official_area_km2 = round(float(prov_props.get("areaKm2", wards_gdf["area_km2"].sum())), 2)
    prov_density = round(total_pop / official_area_km2, 2) if official_area_km2 > 0 else 0.0
    minx, miny, maxx, maxy = prov_geom.bounds

    prov_gdf = gpd.GeoDataFrame(
        [{
            "province_code": PROVINCE_CODE,
            "name": PROVINCE_NAME,
            "name_en": "Hue City",
            "area_km2": official_area_km2,
            "ward_sum_area_km2": round(float(wards_gdf["area_km2"].sum()), 2),
            "population": total_pop,
            "density": prov_density,
            "ward_count": int(len(wards_gdf)),
            "phuong_count": int((wards_gdf["unit_type"] == "Phường").sum()),
            "xa_count": int((wards_gdf["unit_type"] == "Xã").sum()),
            "stat_year": 2025,
            "decree": "Nghị quyết 202/2025/QH15 & 1675/NQ-UBTVQH15",
            "source": "sapnhap.bando.com.vn & vietnamese-provinces-database",
            "centroid_lon": round(prov_centroid.x, 6),
            "centroid_lat": round(prov_centroid.y, 6),
            "bbox": json.dumps([round(minx, 6), round(miny, 6), round(maxx, 6), round(maxy, 6)]),
            "geometry": prov_geom,
        }],
        geometry="geometry",
        crs="EPSG:4326",
    )

    pop_df = pd.DataFrame(pop_rows).sort_values("population", ascending=False).reset_index(drop=True)
    pop_df.to_csv(PROCESSED_DIR / "population.csv", index=False, encoding="utf-8-sig")

    prov_gdf.to_file(STAGING_DIR / "province.geojson", driver="GeoJSON")
    wards_gdf.to_file(STAGING_DIR / "wards.geojson", driver="GeoJSON")

    stats = {
        "province_area_km2": official_area_km2,
        "province_population": total_pop,
        "ward_count": int(len(wards_gdf)),
        "phuong_count": int((wards_gdf["unit_type"] == "Phường").sum()),
        "xa_count": int((wards_gdf["unit_type"] == "Xã").sum()),
    }
    print(f"  ✓ Province: {PROVINCE_NAME} ({official_area_km2:,.2f} km², {total_pop:,} dân, {len(wards_gdf)} xã/phường).")
    return prov_gdf, wards_gdf, stats


def classify_road(highway: str, name: str, ref: str) -> tuple[str, str]:
    ref_up = ref.upper()
    name_low = name.lower()
    if highway in ("motorway", "motorway_link"):
        return "expressway", "Đường cao tốc"
    if highway in ("trunk", "trunk_link") or re.search(r"\b(QL|AH)\s*\d", ref_up) or "quốc lộ" in name_low:
        return "national", "Quốc lộ"
    if re.search(r"\b(TL|ĐT|DT|PR)\s*\d", ref_up) or "tỉnh lộ" in name_low or "đường tỉnh" in name_low:
        return "provincial", "Tỉnh lộ"
    if highway in ("primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link"):
        return "main", "Đường chính"
    if highway in ("living_street", "track") or re.match(r"^(kiệt|ngõ|ngách|hẻm)\b", name_low):
        return "alley", "Ngõ, ngách"
    if highway == "service":
        return "internal", "Đường nội bộ"
    return "residential", "Đường dân sinh"


def process_roads(prov_geom) -> dict:
    print("Cleaning & clipping Layer 3 (Road Network)...")
    raw_roads = json.loads((RAW_OSM_DIR / "hue_roads_raw.json").read_text(encoding="utf-8"))
    raw_count = len(raw_roads)

    seen_ids = set()
    rows = []
    for r in raw_roads:
        oid = r["osm_id"]
        if oid in seen_ids:
            continue
        seen_ids.add(oid)
        coords = r.get("coords", [])
        if len(coords) < 2:
            continue
        geom = LineString(coords)
        if not geom.is_valid or geom.is_empty:
            continue
        if not geom.intersects(prov_geom):
            continue
        clipped = geom.intersection(prov_geom)
        if clipped.is_empty:
            continue
        if clipped.geom_type == "GeometryCollection":
            lines = [g for g in clipped.geoms if g.geom_type in ("LineString", "MultiLineString")]
            if not lines:
                continue
            clipped = lines[0] if len(lines) == 1 else MultiLineString(
                [l for g in lines for l in (g.geoms if g.geom_type == "MultiLineString" else [g])]
            )
        if clipped.geom_type not in ("LineString", "MultiLineString"):
            continue

        # Light simplification (~3m) for smooth WebGL performance while keeping topology
        clipped_simple = clipped.simplify(0.00003, preserve_topology=True)
        if clipped_simple.is_empty:
            continue

        length_m = abs(GEOD.geometry_length(clipped))
        if length_m < 5.0:
            continue

        name = norm_text(r.get("name", ""))
        ref = norm_text(r.get("ref", ""))
        road_class, road_class_vi = classify_road(r.get("highway", ""), name, ref)

        rows.append({
            "road_id": f"osm_w_{oid}",
            "osm_id": oid,
            "name": name or (ref if ref else f"{road_class_vi} (không tên)"),
            "ref": ref,
            "highway_raw": r.get("highway", ""),
            "road_class": road_class,
            "road_class_vi": road_class_vi,
            "length_m": round(length_m, 1),
            "length_km": round(length_m / 1000.0, 3),
            "surface": norm_text(r.get("surface", "")),
            "oneway": norm_text(r.get("oneway", "")),
            "source": "OpenStreetMap (Geofabrik Vietnam)",
            "geometry": clipped_simple,
        })

    roads_gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    roads_gdf.to_file(STAGING_DIR / "roads.geojson", driver="GeoJSON")
    by_class = roads_gdf["road_class"].value_counts().to_dict()
    total_km = round(float(roads_gdf["length_km"].sum()), 2)
    print(f"  ✓ Roads: {raw_count:,} raw -> {len(roads_gdf):,} cleaned inside Hue ({total_km:,.1f} km). Classes: {by_class}")
    return {"raw_count": raw_count, "clean_count": int(len(roads_gdf)), "total_km": total_km, "by_class": by_class}


def classify_poi(tags: dict[str, str]) -> tuple[str, str]:
    amenity = tags.get("amenity", "")
    shop = tags.get("shop", "")
    tourism = tags.get("tourism", "")
    leisure = tags.get("leisure", "")
    historic = tags.get("historic", "")
    office = tags.get("office", "")
    industrial = tags.get("industrial", "")
    landuse = tags.get("landuse", "")

    if amenity in ("restaurant", "cafe", "fast_food", "bar", "pub", "food_court", "ice_cream", "biergarten"):
        return "food_beverage", "Nhà hàng, quán ăn, cà phê"
    if shop == "mall":
        return "shopping_mall", "Trung tâm thương mại"
    if shop in ("supermarket", "convenience", "department_store", "greengrocer", "general", "bakery", "beverages", "butcher", "seafood") or amenity == "marketplace":
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi"
    if amenity in ("school", "university", "college", "kindergarten", "language_school"):
        return "education", "Trường học, đại học"
    if amenity in ("hospital", "clinic", "doctors", "pharmacy", "dentist"):
        return "healthcare", "Bệnh viện, nhà thuốc"
    if amenity in ("bank", "atm"):
        return "finance", "Ngân hàng, ATM"
    if tourism in ("hotel", "motel", "guest_house", "hostel", "resort", "apartment", "chalet"):
        return "accommodation", "Khách sạn, cơ sở lưu trú"
    if tourism in ("attraction", "museum", "viewpoint", "theme_park", "gallery", "artwork", "information") or historic or leisure:
        return "tourism_leisure", "Địa điểm du lịch, vui chơi"
    if amenity in ("townhall", "courthouse", "police", "post_office", "public_building", "community_centre") or office == "government":
        return "government", "Cơ quan hành chính"
    if landuse == "industrial" or industrial:
        return "industrial", "Khu công nghiệp"
    return "other", "Dịch vụ & bán lẻ khác"


def dedup_points_gdf(gdf: gpd.GeoDataFrame, key_cols: list[str], radius_m: float = 35.0) -> tuple[gpd.GeoDataFrame, int]:
    """Deduplicate point records that share normalized name+category within radius_m."""
    if gdf.empty:
        return gdf, 0
    before = len(gdf)
    # 1. Exact osm_id dedup
    gdf = gdf.drop_duplicates(subset=["id"]).reset_index(drop=True)

    # 2. Spatial + normalized key dedup using UTM 48N (meters)
    utm = gdf.to_crs("EPSG:32648")
    keep_mask = [True] * len(gdf)
    seen_buckets: dict[tuple, list[tuple[float, float, int]]] = {}

    for idx, row in gdf.iterrows():
        is_poi = "category" in key_cols
        if is_poi and row["name"] == f"{row['category_vi']} ({row['subcategory']})":
            continue  # A generated label is not a business identity.
        nkey = norm_key(_strip_accents_lower(row["name"]) if is_poi else row["name"])
        if not nkey or nkey in ("khongten", "unnamed"):
            continue
        bucket_key = tuple([nkey] + [str(row[c]) for c in key_cols])
        pt = utm.geometry.iloc[idx]
        x, y = pt.x, pt.y
        dup = False
        for px, py, previous in seen_buckets.get(bucket_key, []):
            limit = radius_m
            if is_poi:
                other = gdf.iloc[previous]
                if row["subcategory"] != other["subcategory"]:
                    continue
                if pd.notna(row["osm_id"]) and pd.notna(other["osm_id"]):
                    limit = min(35, limit)
                # Accents can also distinguish names. Require a near-identical location
                # or corroboration from an address for accent-only matches.
                def address_key(value):
                    return norm_key(_strip_accents_lower(value or ""))
                addr = address_key(row.get("address"))
                if norm_key(row["name"]) != norm_key(other["name"]) and (
                    not addr or addr != address_key(other.get("address"))
                ):
                    limit = min(10, limit)
                numbers = [re.match(r"^\d+[a-z]?", r.get("address", "").lower()) for r in (row, other)]
                if all(numbers) and numbers[0][0] != numbers[1][0]:
                    continue
            if (x - px) ** 2 + (y - py) ** 2 <= limit ** 2:
                dup = True
                break
        if dup:
            keep_mask[idx] = False
        else:
            seen_buckets.setdefault(bucket_key, []).append((x, y, idx))

    deduped = gdf.loc[keep_mask].reset_index(drop=True)
    removed = before - len(deduped)
    return deduped, removed


OVERTURE_EXCLUDED_BASIC_CATEGORIES = {
    "river",
    "mountain",
    "bridge",
    "lake",
    "ocean",
    "forest",
    "island",
    "cave",
    "waterfall",
    "stream",
    "valley",
    "bay",
    "cape",
    "canal",
    "dam",
    "reservoir",
    "neighborhood",
    "locality",
    "city",
    "town",
    "village",
    "region",
    "country",
    "street",
    "road",
    "highway",
    "intersection",
    "parking",
    "bus_stop",
    "train_stop",
    "residential_building",
    "apartment_or_condo_building",
    "real_estate_development",
    "cemetery",
    "funeral_services_and_cemeteries",
}

# Overture place 923bc9cb-6b0e-446b-97cd-40ea7fb1dda9 is labelled Hue Imperial
# City but is located in the western mountains. The app's independently stored
# Đại Nội landmark in tourism.py is (lon=107.578127, lat=16.468973); retain this place only
# within 10 km of that reference. This is a source-ID-specific location guard.
OVERTURE_LOCATION_EXCEPTIONS = {
    "923bc9cb-6b0e-446b-97cd-40ea7fb1dda9": (107.578127, 16.468973, 10_000),
}


def known_overture_location_outlier(source_id: str, lon: float, lat: float) -> bool:
    reference = OVERTURE_LOCATION_EXCEPTIONS.get(str(source_id))
    if reference is None:
        return False
    ref_lon, ref_lat, max_distance_m = reference
    point = gpd.GeoSeries([Point(lon, lat)], crs="EPSG:4326").to_crs("EPSG:32648").iloc[0]
    landmark = gpd.GeoSeries([Point(ref_lon, ref_lat)], crs="EPSG:4326").to_crs("EPSG:32648").iloc[0]
    return point.distance(landmark) > max_distance_m

# Address components, never brand names or navigation instructions.
OTHER_PROVINCE_PATTERN = re.compile(
    r"^(?:(?:tp|thanh pho|tinh)\s*)?(?:ha ?noi|hn|ho chi minh|hcmc?|sai gon|"
    r"da ?nang|hai phong|can tho|dong nai|binh duong|khanh hoa|quang nam|quang binh|"
    r"quang tri|nghe an|thanh hoa|bac ninh|long an|tien giang|an giang|lam dong|"
    r"ba ria|vung tau|quang ngai|binh dinh|phu yen|dak lak|gia lai|kon tum|ha tinh|"
    r"ninh binh|nam dinh|thai binh|quang ninh|hai duong|hung yen|vinh phuc|thai nguyen|"
    r"bac giang|tay ninh|kien giang)(?: viet ?nam)?$"
)


_LANGUAGE_SCHOOL_KEYWORDS = ("anh ngu", "ngoai ngu", "english", "language", "ielts")


def _strip_accents_lower(text: str) -> str:
    nfd = unicodedata.normalize("NFD", norm_text(text).lower())
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn").replace("đ", "d")


def conflicting_location(region: str, address: str) -> bool:
    if region and _strip_accents_lower(region) not in {"vn-26", "vn-hue", "tth", "hue", "thua thien hue"}:
        return True
    location = re.sub(r"\([^)]*\)", "", _strip_accents_lower(address))
    components = [re.sub(r"[.\s]+", " ", part).strip() for part in re.split(r"[,;|]|\s+-\s+", location)]
    for part in components:
        collapsed = re.sub(r"(?:ho chi minh\s*){2,}", "ho chi minh", part)
        if OTHER_PROVINCE_PATTERN.fullmatch(collapsed):
            return True
        if re.search(r"(?:ho chi minh\s*){1,2}\s*\d{5,6}$", collapsed):
            return True
    return False


def eligible_place(name: str, category: str) -> bool:
    folded = _strip_accents_lower(name)
    if re.match(r"^(xa |tp\.?\s*hue$|thanh pho hue$|cuu (hoc|sinh) vien|cuu hoc sinh|hoi dong huong|hoi cuu |alumni\b)", folded):
        return False
    if re.match(r"^(phường|thôn|huyện|thị trấn|thị xã) ", name.lower()):
        return False
    if category in {"food_beverage", "accommodation", "healthcare", "education"}:
        if re.search(r"\b(bat dong san|ban dat|bds|alumni|confessions?)\b", folded):
            return False
        if (name.lower().startswith("làng ") or " village - lang " in folded) and not re.search(
            r"\b(nha hang|quan|coffee|resort|homestay|hotel|khach san|lang nghe|du lich)\b", folded
        ):
            return False
    return True


OVERTURE_CATEGORY_CONFLICT_RULES = {
    "food_beverage": re.compile(
        r"\b(laptop|computer|computers|dien thoai|mobile|electronics|dien may|"
        r"may tinh|linh kien|sua chua may tinh|ban hang online|pukcom|"
        r"ung dung dat com|ship thuc uong|giao do an|giao thuc uong|"
        r"shop hoa|hoa tuoi|flower shop|shoes|shoe shop|giay dep|"
        r"bike shop|xe dap|xe may|spa|beauty|clinic|thanh my|"
        r"vietnamobile|phu kien cong nghe|re cay shop|royal spa|"
        r"gaming|cho thue xe(?: tu lai)?|thue xe)\b"
    ),
    "healthcare": re.compile(r"\b(laptop|computer|gaming|internet cafe|cybercore)\b"),
    "education": re.compile(
        r"\b(ve may bay|chi doan|doan truong|clb|cau lac bo|"
        r"thong tin tuyen sinh|tuyen sinh)\b"
    ),
}
OVERTURE_ELECTRONICS_NAME_PATTERN = re.compile(
    r"\b(laptop|computer|computers|dien thoai|mobile|electronics|dien may|may tinh|linh kien)\b"
)
# Overture 8366b2f2-e7c8-4a9b-b5c4-db2935850571 is tagged as a restaurant despite its
# KING Laptop name; this Hue computer-service listing supports the name-based retail signal:
# https://huetoplist.vn/top-11-dia-chi-ve-sinh-may-tinh-o-hue-lam-sach-nhanh-ky-cang/


def overture_category_conflict(name: str, category: str, website: str = "") -> bool:
    # Websites are intentionally ignored: Foody and ShopeeFood often link to real venues.
    folded = _strip_accents_lower(name)
    pattern = OVERTURE_CATEGORY_CONFLICT_RULES.get(category)
    return bool(pattern and pattern.search(folded))


def classify_overture_with_name_guard(basic_category: str, taxonomy_primary: str, name: str):
    category, category_vi, subcategory = classify_overture_poi(basic_category, taxonomy_primary, name)
    if overture_category_conflict(name, category):
        folded = _strip_accents_lower(name)
        is_electronics = bool(OVERTURE_ELECTRONICS_NAME_PATTERN.search(folded))
        _, other_category_vi, _ = classify_overture_poi("unknown", "", "")
        return "other", other_category_vi, "electronics_retail" if is_electronics else "non_venue_service", True
    return category, category_vi, subcategory, False

OVERTURE_ADDRESS_CORRECTIONS = {
    "b3af9d89-c9ac-44c5-a144-3327fe2e9f5a": (
        "3 Kiệt 38 Hồ Đắc Di",
        "https://www.tripi.vn/blog/vi/doi-song/7-quan-an-tuyet-voi-tren-duong-ho-dac-di-tp-hue-thua-thien-hue-tripi; "
        "https://shopeefood.vn/hue/oc-cay-ho-dac-di",
    ),
}


def corrected_overture_address(source_id: str, original_address: str) -> tuple[str, str, str]:
    correction = OVERTURE_ADDRESS_CORRECTIONS.get(str(source_id))
    if correction is None:
        return original_address, "", "source_point"
    corrected_address, sources = correction
    return corrected_address, sources, "approximate_source_point"


def _street_key(value: str) -> str:
    folded = _strip_accents_lower(value)
    folded = re.sub(r"^\s*(?:duong|d\.?)\s+", "", folded)
    return norm_key(folded)


def matching_numbered_street(address: str) -> str:
    """Return a street key only for a clearly numbered civic address and named street."""
    match = re.match(r"^\s*\d+[a-z]?(?:\s*,\s*|\s+|/)([^,;|]+)", _strip_accents_lower(address))
    if not match:
        return ""
    street = match.group(1).strip()
    if re.match(r"^(?:hem|kiet|ngo|ngach|xom|thon|to dan pho|khu pho|gan|doi dien|ben canh)\b", street):
        return ""
    key = _street_key(street)
    return key if len(key) >= 5 and len(street.split()) >= 2 else ""


def build_osm_street_index(raw_roads: list[dict]) -> dict[str, list]:
    keys: list[str] = []
    lines: list[LineString] = []
    for road in raw_roads:
        name = norm_text(road.get("name", ""))
        key = _street_key(name)
        coords = road.get("coords", [])
        if key and len(key) >= 5 and len(coords) >= 2:
            try:
                line = LineString(coords)
                keys.append(key)
                lines.append(line)
            except (TypeError, ValueError):
                continue
    if not lines:
        return {}
    index: dict[str, list] = {}
    for key, line in zip(keys, lines):
        index.setdefault(key, []).append(
            transform_geom(line, UTM48_TRANSFORMER.transform, interleaved=False)
        )
    return index


def numbered_street_pin_conflicts(address: str, point: Point, street_index: dict[str, list], max_distance_m: float = 500.0) -> bool:
    key = matching_numbered_street(address)
    segments = street_index.get(key, []) if key else []
    if not segments:
        return False
    metric_point = transform_geom(point, UTM48_TRANSFORMER.transform, interleaved=False)
    for metric_segment in segments:
        if metric_segment.distance(metric_point) <= max_distance_m:
            return False
    return True


def quarantine_distant_name_address_duplicates(
    gdf: gpd.GeoDataFrame, distance_m: float = 60.0
) -> tuple[gpd.GeoDataFrame, int]:
    """Remove every member of a repeated specific address/name group with conflicting pins.

    Distinct addresses remain distinct branches, even when the normalized name matches.
    Missing and generic addresses are not considered sufficient location evidence.
    """
    if gdf.empty:
        return gdf, 0
    candidates: dict[tuple[str, str], list[int]] = {}
    for idx, row in gdf.iterrows():
        name_key = norm_key(_strip_accents_lower(row.get("name", "")))
        if str(row.get("name", "")) == f"{row.get('category_vi', '')} ({row.get('subcategory', '')})":
            continue
        address = norm_text(row.get("address", ""))
        address_key = norm_key(_strip_accents_lower(address))
        # Require a house number so street-only addresses do not collapse real branches.
        if name_key and address_key and re.search(r"\b\d+[a-z]?\b", _strip_accents_lower(address)):
            candidates.setdefault((name_key, address_key), []).append(idx)
    projected = gdf.to_crs("EPSG:32648")
    quarantine: set[int] = set()
    for indexes in candidates.values():
        if len(indexes) < 2:
            continue
        points = [projected.geometry.iloc[gdf.index.get_loc(i)] for i in indexes]
        if any(a.distance(b) > distance_m for pos, a in enumerate(points) for b in points[pos + 1:]):
            osm_indexes = [
                i for i in indexes
                if "OpenStreetMap" in str(gdf.loc[i].get("source", ""))
            ]
            if osm_indexes and len(osm_indexes) < len(indexes):
                quarantine.update(set(indexes) - set(osm_indexes))
                osm_points = [projected.geometry.iloc[gdf.index.get_loc(i)] for i in osm_indexes]
                if any(a.distance(b) > distance_m for pos, a in enumerate(osm_points) for b in osm_points[pos + 1:]):
                    quarantine.update(osm_indexes)
            else:
                quarantine.update(indexes)
    return gdf.drop(index=list(quarantine)).reset_index(drop=True), len(quarantine)


def validated_overture(path: Path) -> list[dict]:
    manifest = json.loads(path.with_name("overture_manifest.json").read_text(encoding="utf8"))
    payload = path.read_bytes()
    if (manifest["release"] != OVERTURE_RELEASE or manifest["source_url"] != OVERTURE_STAC_PLACES_COLLECTION_URL
            or manifest["bbox_prefilter"] != list(HUE_BBOX) or manifest["min_confidence"] != OVERTURE_MIN_CONFIDENCE
            or hashlib.sha256(payload).hexdigest() != manifest.get("sha256")):
        raise ValueError("Overture snapshot mismatch. Recollect the configured release with step 02b.")
    records = json.loads(payload)
    if len(records) != manifest["raw_count"]:
        raise ValueError("Overture record count mismatch")
    return records


def classify_overture_poi(
    basic_category: str,
    taxonomy_primary: str,
    name: str,
) -> tuple[str, str, str]:
    bc = norm_text(basic_category).lower()
    tx = norm_text(taxonomy_primary).lower()
    name_ascii = _strip_accents_lower(name)

    # food_beverage
    if bc in {"coffee_shop", "cafe", "non_alcoholic_beverage_venue", "smoothie_juice_bar"}:
        sub = "ice_cream" if tx in {"ice_cream_shop", "frozen_yogurt_shop"} else "cafe"
        return "food_beverage", "Nhà hàng, quán ăn, cà phê", sub
    if bc in {"fast_food_restaurant", "food_truck_stand"}:
        return "food_beverage", "Nhà hàng, quán ăn, cà phê", "fast_food"
    if bc in {"bar", "alcoholic_beverage_venue"}:
        return "food_beverage", "Nhà hàng, quán ăn, cà phê", "bar"
    if bc == "casual_eatery":
        if tx == "bakery":
            return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "bakery"
        if tx in {"ice_cream_shop", "frozen_yogurt_shop"}:
            return "food_beverage", "Nhà hàng, quán ăn, cà phê", "ice_cream"
        return "food_beverage", "Nhà hàng, quán ăn, cà phê", "restaurant"
    if bc in {"restaurant", "food_and_drink"}:
        return "food_beverage", "Nhà hàng, quán ăn, cà phê", "restaurant"

    # shopping_mall
    if bc == "shopping_mall":
        return "shopping_mall", "Trung tâm thương mại", "mall"

    # retail_market
    if bc == "convenience_store":
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "convenience"
    if bc in {"supermarket", "grocery_store", "warehouse_club_store"} or tx in {
        "supermarket",
        "grocery_store",
        "organic_grocery_store",
    }:
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "supermarket"
    if bc in {"market", "farmers_market", "public_market", "flea_market"}:
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "marketplace"
    if bc == "bakery":
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "bakery"
    if bc == "department_store":
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", "department_store"
    if bc == "food_and_beverage_store":
        if tx == "produce_store":
            sub = "greengrocer"
        elif tx == "butcher_shop":
            sub = "butcher"
        elif tx == "liquor_store":
            sub = "beverages"
        else:
            sub = "general"
        return "retail_market", "Siêu thị, chợ, cửa hàng tiện lợi", sub

    # education
    if bc == "tutoring_service":
        return "education", "Trường học, đại học", "tutoring_service"
    if bc == "college_university":
        return "education", "Trường học, đại học", "university"
    if bc == "preschool":
        return "education", "Trường học, đại học", "kindergarten"
    if bc in {"specialty_school", "educational_service"} and any(
        kw in name_ascii for kw in _LANGUAGE_SCHOOL_KEYWORDS
    ):
        return "education", "Trường học, đại học", "language_school"
    if bc in {"school", "education", "educational_service", "specialty_school", "place_of_learning", "campus_building"} or "school" in bc or "education" in bc:
        return "education", "Trường học, đại học", "school"

    # healthcare
    if bc == "pharmacy_and_drug_store":
        return "healthcare", "Bệnh viện, nhà thuốc", "pharmacy"
    if bc == "dental_clinic":
        return "healthcare", "Bệnh viện, nhà thuốc", "dentist"
    if bc == "hospital":
        return "healthcare", "Bệnh viện, nhà thuốc", "hospital"
    if bc in {
        "health_care",
        "medical_or_health_service",
        "clinic",
        "primary_care_or_general_clinic",
        "doctor",
        "diagnostics_imaging_or_lab_service",
        "medical_center",
    }:
        return "healthcare", "Bệnh viện, nhà thuốc", "clinic"

    # finance (keep financial_service in other so bank competitor counts aren't inflated)
    if bc == "atm":
        return "finance", "Ngân hàng, ATM", "atm"
    if bc == "bank_or_credit_union":
        return "finance", "Ngân hàng, ATM", "bank"

    # accommodation
    if bc == "resort":
        return "accommodation", "Khách sạn, cơ sở lưu trú", "resort"
    if bc == "hotel":
        return "accommodation", "Khách sạn, cơ sở lưu trú", "hotel"
    if bc == "motel":
        return "accommodation", "Khách sạn, cơ sở lưu trú", "motel"
    if bc in {"private_lodging", "bed_and_breakfast", "hostel", "lodging"}:
        if tx == "hostel":
            sub = "hostel"
        elif tx in {"service_apartment", "vacation_rental"}:
            sub = "apartment"
        elif tx in {"cottage", "cabin"}:
            sub = "chalet"
        else:
            sub = "guest_house"
        return "accommodation", "Khách sạn, cơ sở lưu trú", sub

    # tourism_leisure
    if bc == "museum":
        return "tourism_leisure", "Địa điểm du lịch, vui chơi", "museum"
    if bc in {"park", "beach", "botanical_garden", "national_park"}:
        return "tourism_leisure", "Địa điểm du lịch, vui chơi", "park"
    if bc in {
        "historic_site",
        "landmark_and_historical_building",
        "monument",
        "tourist_attraction",
        "amusement_park",
        "water_park",
        "arts_and_entertainment",
        "gallery",
        "art_gallery",
    }:
        return "tourism_leisure", "Địa điểm du lịch, vui chơi", "attraction"
    if bc in {"sport_or_fitness_facility", "gym", "sports_and_recreation", "swimming_pool", "golf_course"}:
        return "tourism_leisure", "Địa điểm du lịch, vui chơi", "sports_centre"

    # government
    if bc == "police_station":
        return "government", "Cơ quan hành chính", "police"
    if bc == "post_office":
        return "government", "Cơ quan hành chính", "post_office"
    if bc in {"government_office", "community_and_government", "courthouse", "city_hall", "embassy"}:
        return "government", "Cơ quan hành chính", "government"

    # industrial
    if bc in {"manufacturer", "industrial_company", "factory"}:
        return "industrial", "Khu công nghiệp", "industrial"

    # other
    if bc in {
        "buddhist_place_of_worship",
        "christian_place_of_worship",
        "place_of_worship",
        "religious_organization",
    }:
        return "other", "Dịch vụ & bán lẻ khác", "place_of_worship"
    if bc == "gas_station":
        return "other", "Dịch vụ & bán lẻ khác", "fuel"
    generic = {"", "other", "business", "local_service", "local_business", "establishment", "place", "unknown"}
    return "other", "Dịch vụ & bán lẻ khác", "unknown" if bc in generic else bc


def process_pois(prov_geom) -> dict:
    print("Cleaning, clipping & deduplicating Layer 4 (POIs: OSM + Overture)...")
    raw_pois = json.loads((RAW_OSM_DIR / "hue_pois_raw.json").read_text(encoding="utf-8"))
    raw_roads_for_check = json.loads((RAW_OSM_DIR / "hue_roads_raw.json").read_text(encoding="utf-8"))
    osm_street_index = build_osm_street_index(raw_roads_for_check)
    osm_raw_count = len(raw_pois)
    osm_numbered_street_conflicts = 0

    rows = []
    seen_ids: set[str] = set()
    for p in raw_pois:
        lon, lat = float(p["lon"]), float(p["lat"])
        pt = Point(lon, lat)
        if not prov_geom.contains(pt):
            continue
        tags = p.get("tags", {})
        address = build_address(tags)
        if numbered_street_pin_conflicts(address, pt, osm_street_index):
            osm_numbered_street_conflicts += 1
            continue
        cat_code, cat_vi = classify_poi(tags)
        name = norm_text(tags.get("name") or tags.get("name:vi") or tags.get("brand") or tags.get("operator"))
        sub_tag = (
            tags.get("amenity")
            or tags.get("shop")
            or tags.get("tourism")
            or tags.get("leisure")
            or tags.get("historic")
            or tags.get("industrial")
            or tags.get("landuse")
            or tags.get("office")
            or tags.get("railway")
            or "other"
        )
        if not name:
            # Keep meaningful unnamed POIs (like ATMs, fuel stations, pharmacies) with clear label
            if sub_tag in ("atm", "fuel", "pharmacy", "bank", "convenience", "fast_food", "motel", "guest_house", "school", "hospital", "marketplace", "supermarket", "hotel", "cafe", "restaurant"):
                name = f"{cat_vi} ({sub_tag})"
            else:
                continue

        pid = f"poi_{p['osm_type'][0]}_{p['osm_id']}"
        seen_ids.add(pid)
        rows.append({
            "id": pid,
            "osm_id": int(p["osm_id"]),
            "osm_type": p["osm_type"],
            "name": name,
            "category": cat_code,
            "category_vi": cat_vi,
            "subcategory": norm_text(sub_tag),
            "address": address,
            "phone": norm_text(tags.get("phone") or tags.get("contact:phone", "")),
            "website": norm_text(tags.get("website") or tags.get("contact:website", "")),
            "opening_hours": norm_text(tags.get("opening_hours", "")),
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "source": "OpenStreetMap (Geofabrik Vietnam)",
            "source_ref": "",
            "geometry": pt,
        })

    # Manually checked public listing. Keep provenance, never infer a point from a ward centroid.
    venue = Point(107.5166085, 16.4851326)
    if prov_geom.covers(venue):
        rows.append({
            "id": "poi_tripmap_bbf7ab6a", "osm_id": pd.NA, "osm_type": None,
            "name": "Nhà Hàng Thủy Tiên", "category": "food_beverage",
            "category_vi": "Nhà hàng, quán ăn, cà phê", "subcategory": "restaurant",
            "address": "Tổ dân phố Phụ Ổ, Phường Kim Trà, Huế",
            "phone": "", "website": "", "opening_hours": "",
            "lon": venue.x, "lat": venue.y, "geometry": venue,
            "source": "Tripmap · 30/12/2026",
            "source_ref": "https://tripmap.vn/restaurant-nha_hang_thuy_tien-bbf7ab6a-phuong_kim_tra.html",
        })

    # Ingest Overture Maps Places last so OSM always wins dedup conflicts within 60 m
    overture_path = RAW_OVERTURE_DIR / "hue_places_raw.json"
    overture_raw_count = 0
    overture_filtered_out = 0
    overture_location_exception_filtered = 0
    overture_category_conflicts_reclassified = 0
    overture_address_corrected = 0
    ambiguous_address_duplicates_quarantined = 0
    overture_numbered_street_conflicts = 0
    overture_kept_pre_dedup = 0
    if overture_path.exists():
        raw_overture = validated_overture(overture_path)
        overture_raw_count = len(raw_overture)
        overture_source_label = f"Overture Maps Places ({OVERTURE_RELEASE})"
        for p in raw_overture:
            try:
                lon = float(p["lon"])
                lat = float(p["lat"])
                confidence = float(p.get("confidence", 0.0) or 0.0)
            except (TypeError, ValueError):
                overture_filtered_out += 1
                continue

            if confidence < OVERTURE_MIN_CONFIDENCE:
                overture_filtered_out += 1
                continue

            pt = Point(lon, lat)
            if not prov_geom.contains(pt):
                overture_filtered_out += 1
                continue

            if known_overture_location_outlier(p.get("id", ""), lon, lat):
                overture_filtered_out += 1
                overture_location_exception_filtered += 1
                continue

            basic_cat = norm_text(p.get("basic_category", "")).lower()
            tax_primary = norm_text(p.get("taxonomy_primary", "")).lower()
            if not basic_cat or basic_cat in OVERTURE_EXCLUDED_BASIC_CATEGORIES:
                overture_filtered_out += 1
                continue

            name = norm_text(p.get("name", ""))
            address = norm_text(p.get("address", ""))
            region = norm_text(p.get("region", ""))
            if not name:
                overture_filtered_out += 1
                continue

            if conflicting_location(region, address):
                overture_filtered_out += 1
                continue

            if numbered_street_pin_conflicts(address, pt, osm_street_index):
                overture_filtered_out += 1
                overture_numbered_street_conflicts += 1
                continue

            website = norm_text(p.get("website", ""))
            cat_code, cat_vi, sub_tag, name_guard_applied = classify_overture_with_name_guard(
                basic_cat, tax_primary, name
            )
            overture_category_conflicts_reclassified += int(name_guard_applied)
            if not eligible_place(name, cat_code):
                overture_filtered_out += 1
                continue
            contributors = json.loads(p.get("sources_json") or "[]") or []
            datasets = sorted({src["dataset"] for src in contributors if src.get("dataset")})
            contributor = ", ".join(datasets) or p.get("src_dataset") or "unknown"
            source_id = str(p["id"])
            original_address = address
            address, correction_sources, coordinate_accuracy = corrected_overture_address(source_id, address)
            if correction_sources:
                # Listings identify this source point's branch address; coordinates remain approximate.
                overture_address_corrected += 1
            base_id = f"poi_ovt_{re.sub(r'[^a-zA-Z0-9]', '', str(p['id']))[:20]}"
            pid = base_id
            suffix = 1
            while pid in seen_ids:
                pid = f"{base_id}_{suffix}"
                suffix += 1
            seen_ids.add(pid)

            rows.append({
                "id": pid,
                "osm_id": pd.NA,
                "osm_type": None,
                "name": name,
                "category": cat_code,
                "category_vi": cat_vi,
                "subcategory": norm_text(sub_tag),
                "address": address,
                "original_source_address": original_address,
                "correction_sources": correction_sources,
                "geocode_accuracy": coordinate_accuracy,
                "phone": norm_text(p.get("phone", "")),
                "website": website,
                "opening_hours": "",
                "lon": round(lon, 6),
                "lat": round(lat, 6),
                "source": f"{overture_source_label} · {contributor}",
                "source_ref": p["id"],
                "geometry": pt,
            })
            overture_kept_pre_dedup += 1
    else:
        print(f"  ! Overture file not found at {overture_path}; proceeding with OSM only.")

    raw_count = osm_raw_count + overture_raw_count + int(prov_geom.covers(venue))
    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    gdf["osm_id"] = pd.array(gdf["osm_id"], dtype="Int64")
    gdf, ambiguous_address_duplicates_quarantined = quarantine_distant_name_address_duplicates(gdf)
    gdf, dup_removed = dedup_points_gdf(gdf, key_cols=["category"], radius_m=60.0)
    gdf["osm_id"] = pd.array(gdf["osm_id"], dtype="Int64")
    gdf.to_file(STAGING_DIR / "pois.geojson", driver="GeoJSON")
    by_cat = gdf["category"].value_counts().to_dict()
    by_source = gdf["source"].value_counts().to_dict()
    print(
        f"  ✓ POIs: {raw_count:,} raw (OSM {osm_raw_count:,} + Overture {overture_raw_count:,}, "
        f"filtered out {overture_filtered_out:,} Overture) -> {len(gdf):,} clean inside Hue "
        f"({dup_removed} duplicates removed). Sources: {by_source}"
    )
    return {
        "raw_count": raw_count,
        "osm_raw_count": osm_raw_count,
        "overture_raw_count": overture_raw_count,
        "overture_filtered_out": overture_filtered_out,
        "overture_location_exception_filtered": overture_location_exception_filtered,
        "overture_category_conflicts_reclassified": overture_category_conflicts_reclassified,
        "overture_address_corrected": overture_address_corrected,
        "overture_numbered_street_conflicts": overture_numbered_street_conflicts,
        "osm_numbered_street_conflicts": osm_numbered_street_conflicts,
        "ambiguous_address_duplicates_quarantined": ambiguous_address_duplicates_quarantined,
        "clean_count": int(len(gdf)),
        "duplicates_removed": int(dup_removed),
        "by_category": by_cat,
        "by_source": by_source,
    }


def classify_company_industry(name: str, tags: dict[str, str]) -> str:
    office = tags.get("office", "").lower()
    amenity = tags.get("amenity", "").lower()
    tourism = tags.get("tourism", "").lower()
    shop = tags.get("shop", "").lower()
    industrial = tags.get("industrial", "").lower()
    craft = tags.get("craft", "").lower()
    landuse = tags.get("landuse", "").lower()
    n = name.lower()

    if amenity == "bank" or office in ("financial", "insurance", "accountant", "tax_advisor") or any(
        k in n for k in ("ngân hàng", "bank", "bảo hiểm", "chứng khoán", "tài chính", "prudential", "manulife", "baoviet")
    ):
        return "Tài chính - Ngân hàng - Bảo hiểm"
    if office in ("it", "telecommunication") or any(
        k in n for k in ("viễn thông", "viettel", "vnpt", "mobifone", "fpt", "công nghệ", "phần mềm", "cntt")
    ):
        return "Công nghệ & Viễn thông"
    if tourism in ("hotel", "resort") or office == "travel_agent" or any(k in n for k in ("du lịch", "lữ hành", "hotel", "khách sạn", "resort")):
        return "Du lịch & Lưu trú"
    if amenity == "pharmacy" or any(k in n for k in ("dược", "nhà thuốc", "y tế", "phòng khám", "bệnh viện", "long châu", "pharmacity")):
        return "Y tế & Dược phẩm"
    if office in ("estate_agent", "construction_company", "architect") or any(k in n for k in ("bất động sản", "xây dựng", "kiến trúc", "địa ốc")):
        return "Bất động sản & Xây dựng"
    if industrial or landuse == "industrial" or any(k in n for k in ("nhà máy", "xí nghiệp", "khu công nghiệp", "sản xuất", "chế biến", "cơ khí")):
        return "Sản xuất & Công nghiệp"
    if amenity == "fuel" or any(k in n for k in ("xăng dầu", "petrolimex", "pvoil", "điện lực", "năng lượng")):
        return "Năng lượng & Nhiên liệu"
    if office == "logistics" or any(k in n for k in ("vận tải", "logistics", "giao hàng", "chuyển phát", "bưu chính")):
        return "Vận tải & Logistics"
    if craft:
        return "Thủ công mỹ nghệ & Nghề truyền thống"
    if shop or any(k in n for k in ("siêu thị", "thương mại", "winmart", "coopmart", "thế giới di động", "điện máy", "bách hóa", "cửa hàng")):
        return "Thương mại & Bán lẻ"
    if amenity in ("restaurant", "cafe", "fast_food") or any(k in n for k in ("cà phê", "coffee", "highlands", "phúc long", "trung nguyên", "nhà hàng")):
        return "Ẩm thực & F&B"
    if office:
        return "Dịch vụ chuyên nghiệp & Văn phòng"
    return "Doanh nghiệp & Dịch vụ khác"


def process_companies(prov_geom) -> dict:
    print("Cleaning, clipping & deduplicating Layer 6 (Companies / Enterprises)...")
    raw_companies = json.loads((RAW_OSM_DIR / "hue_companies_raw.json").read_text(encoding="utf-8"))
    raw_roads = json.loads((RAW_OSM_DIR / "hue_roads_raw.json").read_text(encoding="utf-8"))
    osm_street_index = build_osm_street_index(raw_roads)
    raw_count = len(raw_companies)

    rows = []
    numbered_street_conflicts = 0
    for c in raw_companies:
        lon, lat = float(c["lon"]), float(c["lat"])
        pt = Point(lon, lat)
        if not prov_geom.contains(pt):
            continue
        tags = c.get("tags", {})
        name = norm_text(tags.get("name") or tags.get("operator") or tags.get("brand"))
        if not name:
            continue
        address = build_address(tags)
        if numbered_street_pin_conflicts(address, pt, osm_street_index):
            numbered_street_conflicts += 1
            continue
        industry = classify_company_industry(name, tags)
        tax_code = norm_text(tags.get("ref:vatin") or tags.get("tax_id") or "")

        rows.append({
            "id": f"comp_{c['osm_type'][0]}_{c['osm_id']}",
            "osm_id": int(c["osm_id"]),
            "osm_type": c["osm_type"],
            "tax_code": tax_code if tax_code else None,
            "name": name,
            "industry": industry,
            "address": address,
            "phone": norm_text(tags.get("phone") or tags.get("contact:phone", "")),
            "website": norm_text(tags.get("website") or tags.get("contact:website", "")),
            "status": "Chưa xác định (bản ghi OSM)",
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "geocode_method": "exact_osm_geometry",
            "geocode_accuracy": "high",
            "source": "OpenStreetMap Commercial & Enterprise Entities (Geofabrik Vietnam)",
            "geometry": pt,
        })

    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    gdf, ambiguous_address_duplicates_quarantined = quarantine_distant_name_address_duplicates(gdf)
    gdf, dup_removed = dedup_points_gdf(gdf, key_cols=["industry"], radius_m=40.0)
    gdf.to_file(STAGING_DIR / "companies.geojson", driver="GeoJSON")
    by_ind = gdf["industry"].value_counts().to_dict()
    print(f"  ✓ Companies: {raw_count:,} raw -> {len(gdf):,} clean inside Hue ({dup_removed} duplicates removed).")
    return {
        "raw_count": raw_count,
        "clean_count": int(len(gdf)),
        "duplicates_removed": int(dup_removed),
        "numbered_street_conflicts": numbered_street_conflicts,
        "ambiguous_address_duplicates_quarantined": ambiguous_address_duplicates_quarantined,
        "by_industry": by_ind,
    }


def main():
    prov_gdf, wards_gdf, admin_stats = process_province_and_wards()
    prov_geom = prov_gdf.geometry.iloc[0]
    road_stats = process_roads(prov_geom)
    poi_stats = process_pois(prov_geom)
    comp_stats = process_companies(prov_geom)

    summary = {
        "admin": admin_stats,
        "roads": road_stats,
        "pois": poi_stats,
        "companies": comp_stats,
    }
    (STAGING_DIR / "clean_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("✓ Step 3 complete.")


if __name__ == "__main__":
    main()
