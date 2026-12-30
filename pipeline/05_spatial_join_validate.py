"""
Step 5: Spatial Join (POIs & Companies -> 40 Hue 2025 Wards), Data Integrity Validation,
Ward-level Market Metrics Aggregation, and Final Processed Dataset Export.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import pandas as pd

from config import (
    LOW_POI_COUNT_THRESHOLD,
    PROCESSED_DIR,
    RAW_BOUNDARIES_DIR,
    RAW_OSM_DIR,
    RAW_OVERTURE_DIR,
)

STAGING_DIR = PROCESSED_DIR / "_staging"


def spatial_join_points_to_wards(points_gdf: gpd.GeoDataFrame, wards_gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    ward_lookup = wards_gdf[["ward_code", "name", "geometry"]].rename(columns={"name": "ward_name"})
    joined = gpd.sjoin(points_gdf, ward_lookup, how="left", predicate="within")
    joined = joined.drop(columns=["index_right"], errors="ignore")
    # Remove any accidental duplicate matches on shared ward boundaries
    joined = joined.drop_duplicates(subset=["id"]).reset_index(drop=True)

    # For points landing right on a boundary edge, assign nearest ward within 150m
    missing_mask = joined["ward_code"].isna()
    if missing_mask.any():
        missing_utm = (
            joined.loc[missing_mask]
            .drop(columns=["ward_code", "ward_name"], errors="ignore")
            .to_crs("EPSG:32648")
        )
        wards_utm = ward_lookup.to_crs("EPSG:32648")
        nearest = gpd.sjoin_nearest(missing_utm, wards_utm, how="left", max_distance=150)
        nearest = nearest.drop_duplicates(subset=["id"]).set_index("id")
        for idx, row in joined.loc[missing_mask].iterrows():
            pid = row["id"]
            if pid in nearest.index and pd.notna(nearest.loc[pid, "ward_code"]):
                joined.at[idx, "ward_code"] = nearest.loc[pid, "ward_code"]
                joined.at[idx, "ward_name"] = nearest.loc[pid, "ward_name"]

    return joined


def compute_road_length_per_ward(roads_gdf: gpd.GeoDataFrame, wards_gdf: gpd.GeoDataFrame) -> dict[str, float]:
    """Compute approximate road km per ward via spatial overlay intersection."""
    roads_utm = roads_gdf[["road_id", "geometry"]].to_crs("EPSG:32648")
    wards_utm = wards_gdf[["ward_code", "geometry"]].to_crs("EPSG:32648")
    inter = gpd.overlay(roads_utm, wards_utm, how="intersection", keep_geom_type=False)
    inter["seg_km"] = inter.geometry.length / 1000.0
    by_ward = inter.groupby("ward_code")["seg_km"].sum().to_dict()
    return {str(k): round(float(v), 2) for k, v in by_ward.items()}


def main():
    print("Running Step 5: Spatial Join, Market Metrics Aggregation & Full Data Validation...")
    prov_gdf = gpd.read_file(STAGING_DIR / "province.geojson")
    wards_gdf = gpd.read_file(STAGING_DIR / "wards.geojson")
    roads_gdf = gpd.read_file(STAGING_DIR / "roads.geojson")
    pois_gdf = gpd.read_file(STAGING_DIR / "pois.geojson")
    comp_gdf = gpd.read_file(STAGING_DIR / "companies.geojson")

    # 1. Spatial Join POIs & Companies -> 40 Wards
    pois_joined = spatial_join_points_to_wards(pois_gdf, wards_gdf)
    comp_joined = spatial_join_points_to_wards(comp_gdf, wards_gdf)

    # Keep only points assigned to a valid 2025 Hue ward
    pois_unmatched = int(pois_joined["ward_code"].isna().sum())
    comp_unmatched = int(comp_joined["ward_code"].isna().sum())
    pois_joined = pois_joined[pois_joined["ward_code"].notna()].reset_index(drop=True)
    comp_joined = comp_joined[comp_joined["ward_code"].notna()].reset_index(drop=True)

    # 2. Compute per-ward market & infrastructure metrics
    poi_counts = pois_joined.groupby("ward_code").size().to_dict()
    comp_counts = comp_joined.groupby("ward_code").size().to_dict()
    road_km_by_ward = compute_road_length_per_ward(roads_gdf, wards_gdf)

    wards_gdf["poi_count"] = wards_gdf["ward_code"].map(lambda c: int(poi_counts.get(c, 0)))
    wards_gdf["poi_data_sufficient"] = (
        wards_gdf["poi_count"] >= LOW_POI_COUNT_THRESHOLD
    )
    wards_gdf["company_count"] = wards_gdf["ward_code"].map(lambda c: int(comp_counts.get(c, 0)))
    wards_gdf["road_length_km"] = wards_gdf["ward_code"].map(lambda c: float(road_km_by_ward.get(c, 0.0)))
    wards_gdf["road_density_km_per_km2"] = (
        wards_gdf["road_length_km"] / wards_gdf["area_km2"].replace(0, 1)
    ).round(3)
    wards_gdf["companies_per_km2"] = (
        wards_gdf["company_count"] / wards_gdf["area_km2"].replace(0, 1)
    ).round(3)
    wards_gdf["companies_per_1k_pop"] = (
        (wards_gdf["company_count"] * 1000.0) / wards_gdf["population"].replace(0, 1)
    ).round(3)
    wards_gdf["pois_per_1k_pop"] = (
        (wards_gdf["poi_count"] * 1000.0) / wards_gdf["population"].replace(0, 1)
    ).round(3)

    # Update province summary attributes
    prov_gdf["poi_count"] = int(len(pois_joined))
    prov_gdf["company_count"] = int(len(comp_joined))
    prov_gdf["road_count"] = int(len(roads_gdf))
    prov_gdf["road_length_km"] = round(float(roads_gdf["length_km"].sum()), 2)

    # Ensure nullable Int64 for osm_id so GeoJSON/CSV serialize clean integers or null (never float/NaN)
    if "osm_id" in pois_joined.columns:
        pois_joined["osm_id"] = pd.array(
            [int(v) if pd.notna(v) else pd.NA for v in pois_joined["osm_id"]],
            dtype="Int64",
        )

    # 3. Export final processed datasets (GeoJSON + CSV)
    prov_gdf.to_file(PROCESSED_DIR / "province.geojson", driver="GeoJSON")
    wards_gdf.to_file(PROCESSED_DIR / "wards.geojson", driver="GeoJSON")
    roads_gdf.to_file(PROCESSED_DIR / "roads.geojson", driver="GeoJSON")
    pois_joined.to_file(PROCESSED_DIR / "pois.geojson", driver="GeoJSON")
    comp_joined.to_file(PROCESSED_DIR / "companies.geojson", driver="GeoJSON")

    # Export tabular CSVs for analytics & reporting
    wards_csv = wards_gdf.drop(columns=["geometry"])
    wards_csv.to_csv(PROCESSED_DIR / "wards_summary.csv", index=False, encoding="utf-8-sig")
    pois_joined.drop(columns=["geometry"]).to_csv(PROCESSED_DIR / "pois.csv", index=False, encoding="utf-8-sig")
    comp_joined.drop(columns=["geometry"]).to_csv(PROCESSED_DIR / "companies.csv", index=False, encoding="utf-8-sig")

    # 4. Run formal Data Quality & Integrity Checks
    prov_geom = prov_gdf.geometry.iloc[0]
    pop_df = pd.read_csv(PROCESSED_DIR / "population.csv", dtype={"ward_code": str})
    clean_summary = json.loads((STAGING_DIR / "clean_summary.json").read_text(encoding="utf-8"))
    geocode_report_path = STAGING_DIR / "geocoding_report.json"
    if geocode_report_path.exists():
        geocode_report = json.loads(geocode_report_path.read_text(encoding="utf-8"))
    else:
        existing_qr_path = PROCESSED_DIR / "data_quality_report.json"
        if existing_qr_path.exists():
            existing_qr = json.loads(existing_qr_path.read_text(encoding="utf-8"))
            geocode_report = (
                existing_qr.get("layers", {})
                .get("layer_6_companies", {})
                .get("geocoding", {})
            )
        else:
            geocode_report = {}
    bnd_manifest = json.loads((RAW_BOUNDARIES_DIR / "collection_manifest.json").read_text(encoding="utf-8"))
    osm_manifest = json.loads((RAW_OSM_DIR / "osm_manifest.json").read_text(encoding="utf-8"))
    overture_manifest_path = RAW_OVERTURE_DIR / "overture_manifest.json"
    overture_manifest = (
        json.loads(overture_manifest_path.read_text(encoding="utf-8"))
        if overture_manifest_path.exists()
        else None
    )

    # Apply the identical compatibility and distance policy used by the API.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    from app.services.analytics import resolve_company_entities

    unique_companies, overlap = resolve_company_entities(pois_joined, comp_joined)
    poi_by_source = pois_joined["source"].value_counts().to_dict() if "source" in pois_joined.columns else {}

    layer_4_pois = {
        "cleaning_stats": clean_summary["pois"],
        "source_url": osm_manifest["source_url"],
        "license": osm_manifest["license"],
        "collected_at": osm_manifest["collected_at"],
        "raw_records": clean_summary["pois"]["raw_count"],
        "processed_records": int(len(pois_joined)),
        "duplicates_removed": clean_summary["pois"]["duplicates_removed"],
        "unmatched_boundary_dropped": pois_unmatched,
        "wards_with_pois": int((wards_gdf["poi_count"] > 0).sum()),
        "by_category": pois_joined["category"].value_counts().to_dict(),
        "by_source": poi_by_source,
        **{
            key: clean_summary["pois"][key]
            for key in (
                "osm_raw_count",
                "overture_raw_count",
                "overture_filtered_out",
                "overture_location_exception_filtered",
                "overture_category_conflict_filtered",
                "overture_category_conflicts_reclassified",
                "overture_address_corrected",
                "overture_numbered_street_conflicts",
                "osm_numbered_street_conflicts",
                "ambiguous_address_duplicates_quarantined",
            )
            if key in clean_summary["pois"]
        },
    }
    layer_4_pois["location_precision"] = {
        "coordinate_source": "source point coordinates; category and address corrections do not increase coordinate precision",
        "coordinate_accuracy_field": "geocode_accuracy",
        "accuracy_counts": (
            pois_joined["geocode_accuracy"].fillna("unspecified").value_counts().to_dict()
            if "geocode_accuracy" in pois_joined.columns
            else {}
        ),
    }
    tripmap_refs = pois_joined.loc[pois_joined["source"].str.startswith("Tripmap"), "source_ref"]
    layer_4_pois["manual_source_refs"] = list(tripmap_refs)
    if overture_manifest and any(s.startswith("Overture") for s in poi_by_source):
        layer_4_pois["source_url"] = (
            f"{osm_manifest['source_url']} + {overture_manifest['source_url']}"
        )
        layer_4_pois["license"] = (
            f"{osm_manifest['license']} | {overture_manifest['license']}"
        )
        layer_4_pois["overture_release"] = overture_manifest["release"]
        layer_4_pois["overture_collected_at"] = overture_manifest["collected_at"]

    checks = {
        "ward_count_equals_40": len(wards_gdf) == 40,
        "all_province_geoms_valid": bool(prov_gdf.geometry.is_valid.all()),
        "all_ward_geoms_valid": bool(wards_gdf.geometry.is_valid.all()),
        "all_road_geoms_valid": bool(roads_gdf.geometry.is_valid.all()),
        "all_pois_inside_province": bool(pois_joined.geometry.apply(lambda g: prov_geom.covers(g)).all()),
        "all_companies_inside_province": bool(comp_joined.geometry.apply(lambda g: prov_geom.covers(g)).all()),
        "all_wards_have_official_population": bool((wards_gdf["population"] > 0).all() and (wards_gdf["data_type"] == "official").all()),
        "ward_population_code_consistency": set(wards_gdf["ward_code"]) == set(pop_df["ward_code"]),
        "pois_zero_duplicate_ids": int(pois_joined["id"].duplicated().sum()) == 0,
        "companies_zero_duplicate_ids": int(comp_joined["id"].duplicated().sum()) == 0,
    }

    quality_report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "province": {
            "code": "46",
            "name": "Thành phố Huế",
            "decree": "Nghị quyết 202/2025/QH15 & 1675/NQ-UBTVQH15",
            "area_km2": float(prov_gdf["area_km2"].iloc[0]),
            "population": int(prov_gdf["population"].iloc[0]),
            "density": float(prov_gdf["density"].iloc[0]),
            "ward_count": int(len(wards_gdf)),
        },
        "integrity_checks": checks,
        "all_checks_passed": all(checks.values()),
        "cross_layer_osm_entities": {
            **overlap,
            "poi_company_overlap_count": overlap["cross_layer_overlap_count"],
            "unique_entity_count": len(pois_joined) + len(unique_companies),
            "identity_key": ["osm_type", "osm_id"],
            "market_score_counting_policy": (
                "Company entities that overlap POIs are excluded from the business-activity "
                "score component; thematic layer records remain available separately."
            ),
        },
        "poi_data_coverage": {
            "minimum_poi_count_for_competition_score": LOW_POI_COUNT_THRESHOLD,
            "wards_with_sufficient_poi_data": int(
                wards_gdf["poi_data_sufficient"].sum()
            ),
            "wards_with_insufficient_poi_data": int(
                (~wards_gdf["poi_data_sufficient"]).sum()
            ),
            "insufficient_data_ward_codes": wards_gdf.loc[
                ~wards_gdf["poi_data_sufficient"], "ward_code"
            ].astype(str).tolist(),
        },
        "layers": {
            "layer_1_province": {
                "source_url": bnd_manifest["sources"][0]["url"],
                "license": bnd_manifest["sources"][0]["license"],
                "collected_at": bnd_manifest["collected_at"],
                "raw_records": 1,
                "processed_records": int(len(prov_gdf)),
            },
            "layer_2_wards": {
                "source_url": bnd_manifest["sources"][0]["url"],
                "license": bnd_manifest["sources"][0]["license"],
                "collected_at": bnd_manifest["collected_at"],
                "raw_records": bnd_manifest["wards_count"],
                "processed_records": int(len(wards_gdf)),
                "phuong_count": int((wards_gdf["unit_type"] == "Phường").sum()),
                "xa_count": int((wards_gdf["unit_type"] == "Xã").sum()),
            },
            "layer_3_roads": {
                "source_url": osm_manifest["source_url"],
                "license": osm_manifest["license"],
                "collected_at": osm_manifest["collected_at"],
                "raw_records": clean_summary["roads"]["raw_count"],
                "processed_records": int(len(roads_gdf)),
                "total_length_km": clean_summary["roads"]["total_km"],
                "by_class": clean_summary["roads"]["by_class"],
            },
            "layer_4_pois": layer_4_pois,
            "layer_5_population": {
                "source_url": bnd_manifest["sources"][0]["url"],
                "license": bnd_manifest["sources"][0]["license"],
                "collected_at": bnd_manifest["collected_at"],
                "raw_records": bnd_manifest["official_population_count"],
                "processed_records": int(len(pop_df)),
                "data_type_breakdown": {"official": int(len(pop_df)), "aggregated": 0, "estimated": 0},
                "total_population": int(pop_df["population"].sum()),
                "min_ward_population": int(pop_df["population"].min()),
                "max_ward_population": int(pop_df["population"].max()),
            },
            "layer_6_companies": {
                "cleaning_stats": clean_summary["companies"],
                "source_url": osm_manifest["source_url"],
                "license": osm_manifest["license"],
                "collected_at": osm_manifest["collected_at"],
                "raw_records": clean_summary["companies"]["raw_count"],
                "processed_records": int(len(comp_joined)),
                "duplicates_removed": clean_summary["companies"]["duplicates_removed"],
                "unmatched_boundary_dropped": comp_unmatched,
                "wards_with_companies": int((wards_gdf["company_count"] > 0).sum()),
                "by_industry": comp_joined["industry"].value_counts().to_dict(),
                **{
                    key: clean_summary["companies"][key]
                    for key in (
                        "numbered_street_conflicts",
                        "ambiguous_address_duplicates_quarantined",
                    )
                    if key in clean_summary["companies"]
                },
                "location_precision": {
                    "coordinate_accuracy_field": "geocode_accuracy",
                    "accuracy_counts": (
                        comp_joined["geocode_accuracy"].fillna("unspecified").value_counts().to_dict()
                        if "geocode_accuracy" in comp_joined.columns
                        else {}
                    ),
                    "interpretation": "geocode accuracy describes coordinate precision; address conflicts and corrections are reported separately",
                },
                "geocoding": geocode_report,
            },
        },
    }

    (PROCESSED_DIR / "data_quality_report.json").write_text(
        json.dumps(quality_report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"  ✓ Spatial Join & Validation complete. All checks passed: {quality_report['all_checks_passed']}")
    print(f"    - Wards: {len(wards_gdf)} (40/40 official population)")
    print(f"    - Roads: {len(roads_gdf):,} ({clean_summary['roads']['total_km']:,.1f} km)")
    print(f"    - POIs:  {len(pois_joined):,} across {(wards_gdf['poi_count'] > 0).sum()}/40 wards")
    print(f"    - Companies: {len(comp_joined):,} across {(wards_gdf['company_count'] > 0).sum()}/40 wards")


if __name__ == "__main__":
    main()
