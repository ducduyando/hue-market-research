"""
Step 3: Clean, normalize, classify, clip to Hue City 2025 boundary, and deduplicate all 6 layers.

- Normalizes Vietnamese text to Unicode NFC.
- Ensures WGS84 (EPSG:4326) CRS and repairs invalid geometries with make_valid().
- Clips roads, POIs, and companies strictly to Hue City's official 2025 province polygon.
- Calculates exact geodesic road lengths (WGS84 ellipsoid) and official population density.
- Deduplicates POIs and companies by OSM ID and spatial-name proximity (UTM 48N, EPSG:32648).
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import geopandas as gpd
import pandas as pd
from pyproj import Geod
from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.validation import make_valid

from config import (
    PROCESSED_DIR,
    PROVINCE_CODE,
    PROVINCE_NAME,
    RAW_BOUNDARIES_DIR,
    RAW_OSM_DIR,
)

GEOD = Geod(ellps="WGS84")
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
    seen_buckets: dict[tuple, list[tuple[float, float]]] = {}

    for idx, row in gdf.iterrows():
        nkey = norm_key(row["name"])
        if not nkey or nkey in ("khongten", "unnamed"):
            continue
        bucket_key = tuple([nkey] + [str(row[c]) for c in key_cols])
        pt = utm.geometry.iloc[idx]
        x, y = pt.x, pt.y
        dup = False
        for px, py in seen_buckets.get(bucket_key, []):
            if (x - px) ** 2 + (y - py) ** 2 <= radius_m ** 2:
                dup = True
                break
        if dup:
            keep_mask[idx] = False
        else:
            seen_buckets.setdefault(bucket_key, []).append((x, y))

    deduped = gdf.loc[keep_mask].reset_index(drop=True)
    removed = before - len(deduped)
    return deduped, removed


def process_pois(prov_geom) -> dict:
    print("Cleaning, clipping & deduplicating Layer 4 (POIs)...")
    raw_pois = json.loads((RAW_OSM_DIR / "hue_pois_raw.json").read_text(encoding="utf-8"))
    raw_count = len(raw_pois)

    rows = []
    for p in raw_pois:
        lon, lat = float(p["lon"]), float(p["lat"])
        pt = Point(lon, lat)
        if not prov_geom.contains(pt):
            continue
        tags = p.get("tags", {})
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
            if sub_tag in ("atm", "fuel", "pharmacy", "bank", "school", "hospital", "marketplace", "supermarket", "hotel", "cafe", "restaurant"):
                name = f"{cat_vi} ({sub_tag})"
            else:
                continue

        rows.append({
            "id": f"poi_{p['osm_type'][0]}_{p['osm_id']}",
            "osm_id": int(p["osm_id"]),
            "osm_type": p["osm_type"],
            "name": name,
            "category": cat_code,
            "category_vi": cat_vi,
            "subcategory": norm_text(sub_tag),
            "address": build_address(tags),
            "phone": norm_text(tags.get("phone") or tags.get("contact:phone", "")),
            "website": norm_text(tags.get("website") or tags.get("contact:website", "")),
            "opening_hours": norm_text(tags.get("opening_hours", "")),
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "source": "OpenStreetMap (Geofabrik Vietnam)",
            "geometry": pt,
        })

    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    gdf, dup_removed = dedup_points_gdf(gdf, key_cols=["category"], radius_m=35.0)
    gdf.to_file(STAGING_DIR / "pois.geojson", driver="GeoJSON")
    by_cat = gdf["category"].value_counts().to_dict()
    print(f"  ✓ POIs: {raw_count:,} raw -> {len(gdf):,} clean inside Hue ({dup_removed} duplicates removed).")
    return {
        "raw_count": raw_count,
        "clean_count": int(len(gdf)),
        "duplicates_removed": int(dup_removed),
        "by_category": by_cat,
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
    raw_count = len(raw_companies)

    rows = []
    for c in raw_companies:
        lon, lat = float(c["lon"]), float(c["lat"])
        pt = Point(lon, lat)
        if not prov_geom.contains(pt):
            continue
        tags = c.get("tags", {})
        name = norm_text(tags.get("name") or tags.get("operator") or tags.get("brand"))
        if not name:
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
            "address": build_address(tags),
            "phone": norm_text(tags.get("phone") or tags.get("contact:phone", "")),
            "website": norm_text(tags.get("website") or tags.get("contact:website", "")),
            "status": "Đang hoạt động (OSM)",
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "geocode_method": "exact_osm_geometry",
            "geocode_accuracy": "high",
            "source": "OpenStreetMap Commercial & Enterprise Entities (Geofabrik Vietnam)",
            "geometry": pt,
        })

    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    gdf, dup_removed = dedup_points_gdf(gdf, key_cols=["industry"], radius_m=40.0)
    gdf.to_file(STAGING_DIR / "companies.geojson", driver="GeoJSON")
    by_ind = gdf["industry"].value_counts().to_dict()
    print(f"  ✓ Companies: {raw_count:,} raw -> {len(gdf):,} clean inside Hue ({dup_removed} duplicates removed).")
    return {
        "raw_count": raw_count,
        "clean_count": int(len(gdf)),
        "duplicates_removed": int(dup_removed),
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
