"""
Step 2b: Collect Overture Maps Places (schema v2.1.0) intersecting Hue City's bounding box.

- Queries the Overture STAC places collection JSON to discover AWS S3 GeoParquet shards
  whose bounding box intersects HUE_BBOX.
- Uses DuckDB (spatial + httpfs) to stream only matching rows directly from S3.
- Filters to named, open places with valid basic_category and confidence >= OVERTURE_MIN_CONFIDENCE.
- Writes raw JSON + provenance manifest under data/raw/overture/.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from urllib.parse import urljoin

import duckdb
import requests

from config import (
    HUE_BBOX,
    OVERTURE_MIN_CONFIDENCE,
    OVERTURE_RELEASE,
    OVERTURE_STAC_PLACES_COLLECTION_URL,
    RAW_OVERTURE_DIR,
    USER_AGENT,
)

def _bboxes_intersect(a: list[float] | tuple[float, ...], b: tuple[float, float, float, float]) -> bool:
    """Return True if bbox `a` ([minx, miny, maxx, maxy]) intersects `b`."""
    ax0, ay0, ax1, ay1 = float(a[0]), float(a[1]), float(a[2]), float(a[3])
    bx0, by0, bx1, by1 = b
    return ax0 <= bx1 and ax1 >= bx0 and ay0 <= by1 and ay1 >= by0


def discover_parquet_urls(collection_url: str, target_bbox: tuple[float, float, float, float]) -> tuple[list[str], str]:
    print(f"Fetching Overture STAC collection: {collection_url}")
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    resp = session.get(collection_url, timeout=60)
    resp.raise_for_status()
    collection = resp.json()

    item_links = [link for link in collection.get("links", []) if link.get("rel") == "item" and link.get("href")]
    if not item_links:
        raise RuntimeError(f"No STAC item links found in {collection_url}")

    print(f"  Checking {len(item_links)} STAC item(s) against HUE_BBOX={target_bbox}...")
    parquet_urls: list[str] = []
    for link in item_links:
        item_url = urljoin(collection_url, link["href"])
        item_resp = session.get(item_url, timeout=60)
        item_resp.raise_for_status()
        item = item_resp.json()
        item_bbox = item.get("bbox")
        if not item_bbox or len(item_bbox) < 4:
            continue
        if not _bboxes_intersect(item_bbox, target_bbox):
            continue
        aws_asset = item.get("assets", {}).get("aws", {})
        href = aws_asset.get("href")
        if href and href not in parquet_urls:
            parquet_urls.append(href)

    if not parquet_urls:
        raise RuntimeError(f"No Overture parquet shards intersect HUE_BBOX={target_bbox}")
    print(f"  ✓ Matched {len(parquet_urls)} parquet shard(s).")
    licenses = [urljoin(collection_url, x["href"]) for x in collection["links"] if x["rel"] == "license"]
    return parquet_urls, " · ".join([collection.get("license", "unspecified"), *licenses])


def query_overture_places(
    parquet_urls: list[str],
    target_bbox: tuple[float, float, float, float],
    min_confidence: float,
) -> list[dict]:
    min_lon, min_lat, max_lon, max_lat = target_bbox
    con = duckdb.connect()
    try:
        con.execute("INSTALL spatial; LOAD spatial;")
        con.execute("INSTALL httpfs; LOAD httpfs;")
        con.execute("SET s3_region='us-west-2';")

        urls_sql = ", ".join("'" + u.replace("'", "''") + "'" for u in parquet_urls)
        sql = f"""
            SELECT
                id,
                names.primary AS name,
                basic_category,
                taxonomy.primary AS taxonomy_primary,
                round(CAST(confidence AS DOUBLE), 3) AS confidence,
                round(ST_X(geometry), 6) AS lon,
                round(ST_Y(geometry), 6) AS lat,
                addresses[1].freeform AS address,
                addresses[1].region AS region,
                phones[1] AS phone,
                websites[1] AS website,
                sources[1].dataset AS src_dataset,
                to_json(sources) AS sources_json
            FROM read_parquet([{urls_sql}])
            WHERE bbox.xmin <= {max_lon}
              AND bbox.xmax >= {min_lon}
              AND bbox.ymin <= {max_lat}
              AND bbox.ymax >= {min_lat}
              AND confidence >= {min_confidence}
              AND names.primary IS NOT NULL
              AND trim(names.primary) <> ''
              AND basic_category IS NOT NULL
              AND (operating_status IS NULL OR operating_status = 'open')
            ORDER BY id
        """
        print("Querying Overture Places via DuckDB (spatial + httpfs)...")
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description]
        records = [dict(zip(cols, row)) for row in cur.fetchall()]
    finally:
        con.close()

    print(f"  ✓ Retrieved {len(records):,} Overture place records inside HUE_BBOX.")
    return records


def main() -> None:
    RAW_OVERTURE_DIR.mkdir(parents=True, exist_ok=True)
    parquet_urls, license_info = discover_parquet_urls(OVERTURE_STAC_PLACES_COLLECTION_URL, HUE_BBOX)
    records = query_overture_places(parquet_urls, HUE_BBOX, OVERTURE_MIN_CONFIDENCE)

    raw_path = RAW_OVERTURE_DIR / "hue_places_raw.json"
    raw_path.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")

    manifest = {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "release": OVERTURE_RELEASE,
        "source_name": f"Overture Maps Places ({OVERTURE_RELEASE})",
        "source_url": OVERTURE_STAC_PLACES_COLLECTION_URL,
        "parquet_urls": parquet_urls,
        "license": license_info,
        "sha256": hashlib.sha256(raw_path.read_bytes()).hexdigest(),
        "source_fields": "src_dataset and sources_json",
        "bbox_prefilter": list(HUE_BBOX),
        "min_confidence": OVERTURE_MIN_CONFIDENCE,
        "raw_count": len(records),
    }
    manifest_path = RAW_OVERTURE_DIR / "overture_manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"  ✓ Wrote {raw_path.name} ({len(records):,} records) and {manifest_path.name}.")


if __name__ == "__main__":
    main()
