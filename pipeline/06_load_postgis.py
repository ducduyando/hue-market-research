"""
Step 6: Load processed GeoJSON datasets into PostgreSQL + PostGIS (when DATABASE_URL is configured).

Idempotent: applies `database/schema.sql`, truncates tables in dependency order,
and bulk-inserts all 6 layers with GIST spatial indexes.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
import psycopg2
from psycopg2.extras import execute_values

from config import DATABASE_URL, PROCESSED_DIR, ROOT_DIR


def _company_osm_type(company_id: str) -> str:
    parts = str(company_id).split("_", 2)
    if len(parts) != 3 or parts[0] != "comp":
        raise ValueError(f"Cannot determine OSM type from company id: {company_id}")
    try:
        return {"n": "node", "w": "way", "r": "relation"}[parts[1]]
    except KeyError as exc:
        raise ValueError(f"Unknown OSM type prefix in company id: {company_id}") from exc


def load_to_postgis(db_url: str) -> None:
    schema_sql = (ROOT_DIR / "database" / "schema.sql").read_text(encoding="utf-8")
    conn = psycopg2.connect(db_url)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            print("Applying PostgreSQL + PostGIS schema...")
            cur.execute(schema_sql)
            cur.execute("TRUNCATE TABLE companies, pois, roads, population_stats, wards, provinces RESTART IDENTITY CASCADE;")

            # 1. Province
            prov_gdf = gpd.read_file(PROCESSED_DIR / "province.geojson")
            for _, r in prov_gdf.iterrows():
                cur.execute(
                    """
                    INSERT INTO provinces (
                        province_code, name, name_en, area_km2, population, density,
                        ward_count, stat_year, decree, source, centroid_lon, centroid_lat, geom
                    ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, ST_Multi(ST_SetSRID(ST_GeomFromText(%s), 4326)))
                    """,
                    (
                        r["province_code"], r["name"], r["name_en"], float(r["area_km2"]),
                        int(r["population"]), float(r["density"]), int(r["ward_count"]),
                        int(r["stat_year"]), r["decree"], r["source"],
                        float(r["centroid_lon"]), float(r["centroid_lat"]), r.geometry.wkt,
                    ),
                )

            # 2. Wards & 5. Population Stats
            wards_gdf = gpd.read_file(PROCESSED_DIR / "wards.geojson")
            for _, r in wards_gdf.iterrows():
                cur.execute(
                    """
                    INSERT INTO wards (
                        ward_code, province_code, name, short_name, name_en, unit_type,
                        area_km2, population, density, stat_year, data_type, source,
                        merged_from, admin_center, postal_code, gis_server_id,
                        centroid_lon, centroid_lat, poi_count, company_count, road_length_km,
                        road_density_km_per_km2, companies_per_km2, companies_per_1k_pop,
                        pois_per_1k_pop, geom
                    ) VALUES (
                        %s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,
                        ST_Multi(ST_SetSRID(ST_GeomFromText(%s), 4326))
                    )
                    """,
                    (
                        r["ward_code"], r["province_code"], r["name"], r["short_name"],
                        r["name_en"], r["unit_type"], float(r["area_km2"]), int(r["population"]),
                        float(r["density"]), int(r["stat_year"]), r["data_type"], r["source"],
                        r["merged_from"], r["admin_center"], r["postal_code"], r["gis_server_id"],
                        float(r["centroid_lon"]), float(r["centroid_lat"]), int(r["poi_count"]),
                        int(r["company_count"]), float(r["road_length_km"]),
                        float(r["road_density_km_per_km2"]), float(r["companies_per_km2"]),
                        float(r["companies_per_1k_pop"]), float(r["pois_per_1k_pop"]),
                        r.geometry.wkt,
                    ),
                )
                cur.execute(
                    """
                    INSERT INTO population_stats (
                        ward_code, ward_name, unit_type, population, area_km2, density,
                        stat_year, data_type, source
                    ) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    """,
                    (
                        r["ward_code"], r["name"], r["unit_type"], int(r["population"]),
                        float(r["area_km2"]), float(r["density"]), int(r["stat_year"]),
                        r["data_type"], r["source"],
                    ),
                )

            # 3. Roads (bulk insert)
            roads_gdf = gpd.read_file(PROCESSED_DIR / "roads.geojson")
            road_values = [
                (
                    r["road_id"], int(r["osm_id"]), r["name"], r["ref"] or "",
                    r["highway_raw"], r["road_class"], r["road_class_vi"],
                    float(r["length_m"]), float(r["length_km"]), r["surface"] or "",
                    r["oneway"] or "", r["source"], r.geometry.wkt,
                )
                for _, r in roads_gdf.iterrows()
            ]
            execute_values(
                cur,
                """
                INSERT INTO roads (
                    road_id, osm_id, name, ref, highway_raw, road_class, road_class_vi,
                    length_m, length_km, surface, oneway, source, geom
                ) VALUES %s
                """,
                road_values,
                template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, ST_Multi(ST_SetSRID(ST_GeomFromText(%s), 4326)))",
                page_size=1000,
            )

            # 4. POIs (bulk insert)
            pois_gdf = gpd.read_file(PROCESSED_DIR / "pois.geojson")
            poi_values = [
                (
                    r["id"],
                    int(r["osm_id"]) if pd.notna(r["osm_id"]) else None,
                    str(r["osm_type"]).strip() if pd.notna(r["osm_type"]) and str(r["osm_type"]).strip() else None,
                    r["name"], r["category"],
                    r["category_vi"], r["subcategory"], r["address"] or "",
                    r["phone"] or "", r["website"] or "", r["opening_hours"] or "",
                    float(r["lon"]), float(r["lat"]), r["ward_code"], r["ward_name"],
                    r["source"], r.get("source_ref") or "", r.geometry.wkt,
                )
                for _, r in pois_gdf.iterrows()
            ]
            execute_values(
                cur,
                """
                INSERT INTO pois (
                    id, osm_id, osm_type, name, category, category_vi, subcategory,
                    address, phone, website, opening_hours, lon, lat, ward_code, ward_name,
                    source, source_ref, geom
                ) VALUES %s
                """,
                poi_values,
                template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, ST_SetSRID(ST_GeomFromText(%s), 4326))",
                page_size=1000,
            )

            # 6. Companies (bulk insert)
            comp_gdf = gpd.read_file(PROCESSED_DIR / "companies.geojson")
            if "osm_type" not in comp_gdf.columns:
                comp_gdf["osm_type"] = comp_gdf["id"].map(_company_osm_type)
            comp_values = [
                (
                    r["id"], int(r["osm_id"]), r["osm_type"],
                    r["tax_code"] if r["tax_code"] else None,
                    r["name"], r["industry"], r["address"] or "", r["phone"] or "",
                    r["website"] or "", r["status"], float(r["lon"]), float(r["lat"]),
                    r["ward_code"], r["ward_name"], r["geocode_method"], r["geocode_accuracy"],
                    r["source"], r.geometry.wkt,
                )
                for _, r in comp_gdf.iterrows()
            ]
            execute_values(
                cur,
                """
                INSERT INTO companies (
                    id, osm_id, osm_type, tax_code, name, industry, address, phone, website, status,
                    lon, lat, ward_code, ward_name, geocode_method, geocode_accuracy,
                    source, geom
                ) VALUES %s
                """,
                comp_values,
                template="(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, ST_SetSRID(ST_GeomFromText(%s), 4326))",
                page_size=1000,
            )

            cur.execute("ANALYZE;")
        conn.commit()
        print(
            f"✓ Loaded into PostGIS: 1 province, {len(wards_gdf)} wards, "
            f"{len(roads_gdf):,} roads, {len(pois_gdf):,} POIs, {len(comp_gdf):,} companies."
        )
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    url = os.getenv("DATABASE_URL", DATABASE_URL)
    if not url:
        print("DATABASE_URL is not set. Skipping PostGIS load (local GeoJSON + STRtree spatial engine is ready).")
        sys.exit(0)
    load_to_postgis(url)
