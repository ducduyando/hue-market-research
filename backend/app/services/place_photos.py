"""Verified $0-cost place photo index loader for Hue City POIs, Companies, and Landmarks."""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any

from app.config import settings

_CACHE_LOCK = threading.Lock()
_CACHED_PATH: Path | None = None
_CACHED_MTIME: float | None = None
_CACHED_PLACES: dict[str, list[dict[str, Any]]] = {}


def _load_places_index() -> dict[str, list[dict[str, Any]]]:
    global _CACHED_PATH, _CACHED_MTIME, _CACHED_PLACES
    photo_path = Path(settings.processed_data_dir) / "place_photos.json"
    with _CACHE_LOCK:
        if not photo_path.exists():
            _CACHED_PATH = photo_path
            _CACHED_MTIME = None
            _CACHED_PLACES = {}
            return _CACHED_PLACES

        mtime = photo_path.stat().st_mtime
        if _CACHED_PATH == photo_path and _CACHED_MTIME == mtime:
            return _CACHED_PLACES

        raw = json.loads(photo_path.read_text(encoding="utf-8"))
        places = raw.get("places") if isinstance(raw, dict) else {}
        normalized: dict[str, list[dict[str, Any]]] = {}
        if isinstance(places, dict):
            for pid, items in places.items():
                if not isinstance(items, list):
                    continue
                clean_items: list[dict[str, Any]] = []
                for item in items:
                    if not isinstance(item, dict):
                        continue
                    thumb = str(item.get("thumb_url") or "").strip()
                    page = str(item.get("page_url") or "").strip()
                    if not thumb.startswith(("http://", "https://")) or not page.startswith(("http://", "https://")):
                        continue
                    clean_items.append({
                        "title": str(item.get("title") or ""),
                        "thumb_url": thumb,
                        "page_url": page,
                        "source_name": str(item.get("source_name") or "Nguồn mở"),
                        "author": str(item.get("author") or ""),
                        "license": str(item.get("license") or ""),
                        "match_method": str(item.get("match_method") or "verified"),
                        "verification_note": str(item.get("verification_note") or ""),
                    })
                if clean_items:
                    normalized[str(pid)] = clean_items

        _CACHED_PATH = photo_path
        _CACHED_MTIME = mtime
        _CACHED_PLACES = normalized
        return _CACHED_PLACES


def get_place_photos(place_id: str) -> dict[str, Any]:
    pid = str(place_id or "").strip()
    if not pid:
        return {"place_id": "", "has_verified_photo": False, "photos": []}
    index = _load_places_index()
    photos = index.get(pid, [])
    return {
        "place_id": pid,
        "has_verified_photo": len(photos) > 0,
        "photos": photos,
    }
