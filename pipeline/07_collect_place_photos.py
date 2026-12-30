"""
Step 7: Collect $0-cost verified real photos for Hue City POIs, Companies, and Landmarks.

Sources (100% free, zero paid API keys, zero billing):
1. Wikimedia Commons / Wikidata API (CC BY / CC BY-SA / Public Domain):
   - All 11 Hue Key Tourism Landmarks (`lm_*`).
   - OSM POIs carrying `wikimedia_commons`, `wikidata`, or `wikipedia` tags.
2. Hue Official Tourism Portal (`khamphahue.com.vn`) & `mia.vn` Hue single-venue guides:
   - Strict contiguous-phrase matching + page-content verification (phone, house+street, or
     distinctive multi-word Hue title) so branches are never mixed up.
3. Venue-specific official websites (`website` field on POIs/Companies, excluding social networks,
   OTAs, and multi-branch national chains):
   - SSRF-safe public-IP fetch of `og:image` / `twitter:image`, rejecting parked domains, logos,
     favicons, icons, and verifying HTTP 200 `image/*`.

Output: `data/processed/place_photos.json` (deterministic, auditable, $0 cost).
"""

from __future__ import annotations

import concurrent.futures as cf
import csv
import html as html_lib
import ipaddress
import json
import re
import socket
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import requests
from unidecode import unidecode

from config import PROCESSED_DIR, RAW_OSM_DIR, ROOT_DIR

USER_AGENT = "HueCityMarketResearchGIS/1.0 (+https://github.com/ducduyando/hue-market-research)"
HTML_HEADERS = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "vi,en;q=0.8",
}
API_HEADERS = {"User-Agent": USER_AGENT, "Accept": "application/json"}

MAX_HTML_BYTES = 260_000
REQUEST_TIMEOUT = 6.0

# 11 Hue Key Tourism Landmarks -> authoritative Wikimedia Commons files or Wikidata QIDs
LANDMARK_WIKI_MAP: dict[str, dict[str, str]] = {
    "lm_dai_noi": {
        "file": "File:Huế (2024) - Meridian Gate - Ngọ Môn (Hoàng thành Huế) - img 02.jpg",
        "title": "Ngọ Môn — Hoàng Thành Huế (Đại Nội)",
    },
    "lm_cho_dong_ba": {
        "wikidata": "Q10747892",
        "fallback_file": "File:Thành phố Huế nhìn từ trên cao (2).jpg",
        "title": "Chợ Đông Ba, TP. Huế",
    },
    "lm_cau_truong_tien": {
        "file": "File:2024-07 Cầu Trường Tiền - Truong Tien Bridge - Huế - img 09.jpg",
        "title": "Cầu Trường Tiền & Sông Hương",
    },
    "lm_pho_tay": {
        "file": "File:2024-07 Cầu Trường Tiền - Truong Tien Bridge - Huế - img 09.jpg",
        "title": "Khu vực trung tâm Bờ Nam & Phố Tây Huế",
        "note": "Ảnh khu vực Bờ Nam sông Hương (Wikimedia Commons)",
    },
    "lm_toa_kham": {
        "file": "File:2024-07 Cầu Trường Tiền - Truong Tien Bridge - Huế - img 09.jpg",
        "title": "Sông Hương gần Bến thuyền Tòa Khâm",
        "note": "Ảnh sông Hương khu vực Bến Tòa Khâm (Wikimedia Commons)",
    },
    "lm_thien_mu": {
        "file": "File:Hue Vietnam Thien-Mu-Temple-and-Pagoda-01.jpg",
        "title": "Chùa Thiên Mụ, TP. Huế",
    },
    "lm_lang_tu_duc": {
        "file": "File:Hue - Tomb of Emperor Tu Duc - 002.jpg",
        "title": "Lăng Tự Đức (Khiêm Lăng)",
    },
    "lm_lang_khai_dinh": {
        "wikidata": "Q7818621",
        "title": "Lăng Khải Định (Ứng Lăng)",
    },
    "lm_lang_co": {
        "file": "File:LăngCô.jpg",
        "title": "Vịnh Lăng Cô, TP. Huế",
    },
    "lm_bach_ma": {
        "wikidata": "Q1054566",
        "fallback_file": "File:Haivan2.jpg",
        "title": "Vườn quốc gia Bạch Mã",
    },
    "lm_tam_giang": {
        "file": "File:Aerial view of the Tam Giang Lagoon.jpg",
        "title": "Phá Tam Giang, TP. Huế",
    },
}

GENERIC_VENUE_WORDS = {
    "nha", "hang", "quan", "an", "ca", "phe", "cafe", "coffee", "khach", "san",
    "hotel", "homestay", "resort", "villa", "nghi", "chua", "lang", "cau", "cho",
    "spa", "bar", "pub", "bistro", "restaurant", "garden", "house", "boutique",
    "riverside", "center", "centre", "club", "shop", "store", "tiem", "banh",
    "bun", "bo", "com", "pho", "che", "hostel", "motel", "inn", "lodge", "hue",
    "vietnam", "viet", "nam", "tp", "thanh", "pho", "thua", "thien",
}

GENERIC_ONLY_NAMES = {
    "nha nghi", "nha hang", "quan an", "quan com", "ca phe", "khach san", "homestay",
    "bun bo", "bun bo hue", "bun thit nuong", "com hen", "banh loc", "banh beo",
    "banh khoai", "banh ep", "banh canh", "che hue", "tiem banh", "tap hoa",
    "sieu thi", "nha thuoc", "phong kham", "benh vien", "truong hoc", "nguyen hue",
    "huong thuy", "duong no", "thuan hoa", "phu xuan", "kim long", "vy da",
    "an cuu", "thuy xuan", "phu bai", "kim tra", "phong dien", "quang dien",
    "phu vang", "phu loc", "a luoi", "nam dong", "khe tre", "hoa chau",
}

OTHER_PROVS_RE = re.compile(
    r"\b(?:phu quoc|nha trang|da lat|vung tau|soc trang|binh duong|sai gon|"
    r"ho chi minh|tp hcm|ha noi|da nang|hoi an|quy nhon|sapa|ha long|can tho|"
    r"ninh binh|phan thiet|mui ne|bien hoa|dong nai|hai phong|vinh|nghe an)\b"
)

LISTICLE_RE = re.compile(
    r"\b(?:top \d+|goi y|tong hop|danh sach|diem danh|bo tui|kinh nghiem|"
    r"cac quan|nhung quan|thue xe|lich trinh|du lich tu tuc|review tat tan tat|"
    r"trai nghiem top)\b"
)

BAD_IMG_RE = re.compile(
    r"(?:logo|favicon|icon|sprite|avatar|placeholder|default[-_]?img|blank|"
    r"banner[-_]?ad|loading|spinner|no[-_]?image|noimage|no-img|share[-_]?fb|"
    r"share_fb_home|og[-_]?default|og[-_]?image[-_]?default|default[-_]?share|"
    r"citigo\.net/admin_merchant/seo/|citigo\.net/default_images/|"
    r"shared_link_website_default|fnb_share_image|thumb-share|nct-share|=s96-c|"
    r"icc__odi-world-cup|/img/cricket/|"
    r"wp-content/plugins/|gravatar\.com|\.svg(?:\?|$)|\.ico(?:\?|$)|\.gif(?:\?|$))",
    re.I,
)

ADULT_NSFW_RE = re.compile(
    r"(?:sex[-_\s]?toy|dochoitinhduc|dochoitusuong|do[-_\s]?choi[-_\s]?nguoi[-_\s]?lon|"
    r"do[-_\s]?choi[-_\s]?tinh[-_\s]?duc|do[-_\s]?choi[-_\s]?tinh[-_\s]?yeu|"
    r"am[-_\s]?dao[-_\s]?gia|duong[-_\s]?vat[-_\s]?gia|bup[-_\s]?be[-_\s]?tinh[-_\s]?duc|"
    r"kich[-_\s]?duc|(?:shop|ban|cua[-_\s]?hang|do[-_\s]?choi|kich[-_\s]?duc|tu[-_\s]?suong|tinh[-_\s]?duc).{0,25}bao[-_\s]?cao[-_\s]?su|"
    r"bao[-_\s]?cao[-_\s]?su.{0,25}(?:shop|sex|tinh[-_\s]?duc|do[-_\s]?choi|kich[-_\s]?duc|tu[-_\s]?suong|am[-_\s]?dao|duong[-_\s]?vat)|"
    r"adult[-_\s]?shop|\bporn\b|\bxxx\b|\bescort\b)",
    re.I,
)

NEWS_PORTAL_DOMAINS = {
    "tuoitre.vn", "vnexpress.net", "thanhnien.vn", "dantri.com.vn", "vietnamnet.vn",
    "baomoi.com", "kenh14.vn", "zingnews.vn", "znews.vn", "24h.com.vn", "laodong.vn",
    "nld.com.vn", "tienphong.vn", "sggp.org.vn", "cafef.vn", "cafebiz.vn",
    "vov.vn", "nguonluc.com.vn",
}

PARKED_SITE_RE = re.compile(
    r"(?:domain is for sale|buy this domain|this domain may be for sale|"
    r"sedoparking|hugedomains|dan\.com|godaddy|afternic|account suspended|"
    r"future home of something|website coming soon|404 not found|page not found|"
    r"under construction|nginx default page|apache2 ubuntu default)",
    re.I,
)

SOCIAL_OR_CHAIN_SKIP = {
    "facebook.com", "fb.com", "m.facebook.com", "fb.me", "instagram.com", "tiktok.com",
    "threads.com", "tinhte.vn", "toplist.vn", "riviu.vn", "zingmp3.vn", "nhaccuatui.com",
    "youtube.com", "youtu.be", "zalo.me", "shopee.vn", "shopeefood.vn", "linktr.ee",
    "maps.app.goo.gl", "goo.gl", "google.com", "sites.google.com", "bit.ly", "tinyurl.com",
    "m.me", "t.me", "twitter.com", "x.com", "linkedin.com", "pinterest.com", "blogspot.com",
    "wordpress.com", "airbnb.com", "booking.com", "agoda.com", "tripadvisor.com",
    "tripadvisor.com.vn", "expedia.com", "traveloka.com", "mytour.vn", "ivivu.com",
    "foody.vn", "order.ipos.vn", "oyorooms.com", "grab.com", "be.com.vn",
    "dienmayxanh.com", "thegioididong.com", "bachhoaxanh.com", "nhathuoclongchau.com.vn",
    "pharmacity.vn", "fptshop.com.vn", "cellphones.com.vn", "viettelstore.vn",
    "vietcombank.com.vn", "bidv.com.vn", "vietinbank.vn", "agribank.com.vn",
    "techcombank.com", "vpbank.com.vn", "mbbank.com.vn", "sacombank.com.vn", "acb.com.vn",
    "tpb.vn", "shb.com.vn", "hdbank.com.vn", "vib.com.vn", "ocb.com.vn", "seabank.com.vn",
    "eximbank.com.vn", "msb.com.vn", "namabank.com.vn", "lpbank.com.vn",
    "viettel.vn", "vnpt.com.vn", "mobifone.vn", "fpt.vn", "vnpost.vn",
    "highlandscoffee.com.vn", "phuclong.com.vn", "trungnguyenlegend.com",
    "lotteria.vn", "kfcvietnam.com.vn", "jollibee.com.vn", "pizza4ps.com", "thepizzacompany.vn",
    "winmart.vn", "coopmart.vn", "go-vietnam.vn", "aeon.com.vn", "petrolimex.com.vn", "pvoil.com.vn",
    "chonthieng.com", "baoviet.com.vn", "prudential.com.vn", "manulife.com.vn", "aia.com.vn",
} | NEWS_PORTAL_DOMAINS

_DNS_CACHE: dict[str, bool] = {}


def norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", unidecode(str(text or "")).lower()).strip()


def digits(text: str) -> str:
    d = re.sub(r"\D+", "", str(text or ""))
    if d.startswith("84") and len(d) >= 10:
        d = "0" + d[2:]
    return d


def is_adult_nsfw(*texts: str) -> bool:
    for text in texts:
        if not text:
            continue
        raw = str(text)
        if ADULT_NSFW_RE.search(raw) or ADULT_NSFW_RE.search(unidecode(raw)):
            return True
    return False


def is_skipped_host(host: str) -> bool:
    h = (host or "").lower().removeprefix("www.")
    if not h:
        return True
    return any(h == d or h.endswith("." + d) for d in SOCIAL_OR_CHAIN_SKIP)


def is_safe_public_url(url: str) -> bool:
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = parsed.hostname
        if not host or "." not in host:
            return False
        if host in _DNS_CACHE:
            return _DNS_CACHE[host]
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
        for info in infos:
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_multicast
                or ip.is_reserved
                or ip.is_unspecified
            ):
                _DNS_CACHE[host] = False
                return False
        _DNS_CACHE[host] = True
        return True
    except Exception:
        return False


def fetch_html_safe(url: str, timeout: float = REQUEST_TIMEOUT) -> tuple[str, str] | None:
    if not is_safe_public_url(url):
        return None
    try:
        with requests.get(url, headers=HTML_HEADERS, timeout=timeout, stream=True, allow_redirects=True) as resp:
            if resp.status_code != 200:
                return None
            if not is_safe_public_url(resp.url):
                return None
            ctype = (resp.headers.get("content-type") or "").lower()
            if ctype and "html" not in ctype and "xml" not in ctype and "text" not in ctype:
                return None
            buf = bytearray()
            for chunk in resp.iter_content(chunk_size=32768):
                buf.extend(chunk)
                if len(buf) >= MAX_HTML_BYTES:
                    break
            return resp.url, buf.decode("utf-8", errors="ignore")
    except Exception:
        return None


def verify_image_url(url: str, timeout: float = 5.0) -> str | None:
    """Verify image URL is public, https-capable or valid http, returns 200 image/* and >= 4 KB."""
    if not url or BAD_IMG_RE.search(url):
        return None
    if not is_safe_public_url(url):
        return None
    try:
        r = requests.head(url, headers=HTML_HEADERS, timeout=timeout, allow_redirects=True)
        if r.status_code in (403, 405) or not r.ok:
            # Some CDNs disallow HEAD; try tiny Range GET
            r = requests.get(
                url,
                headers={**HTML_HEADERS, "Range": "bytes=0-1023"},
                timeout=timeout,
                stream=True,
                allow_redirects=True,
            )
        if r.status_code not in (200, 206):
            return None
        final_u = r.url
        if not is_safe_public_url(final_u):
            return None
        ctype = (r.headers.get("content-type") or "").lower()
        if not ctype.startswith("image/") or "svg" in ctype or "icon" in ctype:
            return None
        clen = r.headers.get("content-length")
        if clen and clen.isdigit() and int(clen) < 4096 and r.status_code == 200:
            return None
        return final_u
    except Exception:
        return None


def extract_meta_images_and_text(final_url: str, raw_html: str) -> tuple[str, str, list[str]]:
    imgs: list[str] = []
    for pat in (
        r'<meta[^>]+property=["\']og:image(?::secure_url)?["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image(?::secure_url)?["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']twitter:image["\']',
    ):
        for m in re.findall(pat, raw_html, re.I):
            u = html_lib.unescape(m.strip())
            if u and not u.startswith("data:") and not BAD_IMG_RE.search(u):
                abs_u = urljoin(final_url, u)
                if abs_u.startswith(("http://", "https://")):
                    imgs.append(abs_u)
    title_m = re.search(r"<title[^>]*>(.*?)</title>", raw_html, re.I | re.S)
    title = html_lib.unescape(re.sub(r"<[^>]+>", "", title_m.group(1))).strip() if title_m else ""
    body_text = norm(re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", raw_html, flags=re.I | re.S))
    return title, body_text, list(dict.fromkeys(imgs))


# ---------------------------------------------------------------------------
# Source 1: Wikimedia Commons / Wikidata (100% open CC / PD)
# ---------------------------------------------------------------------------

def _clean_wiki_meta(val: str) -> str:
    return re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", "", val or ""))).strip()


def fetch_commons_file_info(file_title: str) -> dict[str, Any] | None:
    if not file_title.startswith("File:"):
        file_title = "File:" + file_title
    try:
        r = requests.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "format": "json",
                "titles": file_title,
                "prop": "imageinfo",
                "iiprop": "url|extmetadata",
                "iiurlwidth": 800,
            },
            headers=API_HEADERS,
            timeout=10,
        )
        r.raise_for_status()
        pages = r.json().get("query", {}).get("pages", {})
        for page in pages.values():
            ii = (page.get("imageinfo") or [None])[0]
            if not ii:
                continue
            thumb = ii.get("thumburl") or ii.get("url")
            desc_url = ii.get("descriptionurl")
            if not thumb or not desc_url:
                continue
            meta = ii.get("extmetadata") or {}
            author = _clean_wiki_meta((meta.get("Artist") or {}).get("value", ""))[:100] or "Wikimedia Commons"
            lic = _clean_wiki_meta((meta.get("LicenseShortName") or {}).get("value", "")) or "Wikimedia Commons"
            return {
                "thumb_url": thumb,
                "page_url": desc_url,
                "source_name": "Wikimedia Commons",
                "author": author,
                "license": lic,
                "match_method": "wikimedia_commons",
            }
    except Exception:
        return None
    return None


def fetch_wikidata_image_filename(qid: str) -> str | None:
    try:
        r = requests.get(
            "https://www.wikidata.org/w/api.php",
            params={
                "action": "wbgetclaims",
                "format": "json",
                "entity": qid,
                "property": "P18",
            },
            headers=API_HEADERS,
            timeout=10,
        )
        r.raise_for_status()
        claims = r.json().get("claims", {}).get("P18") or []
        for c in claims:
            val = c.get("mainsnak", {}).get("datavalue", {}).get("value")
            if isinstance(val, str) and val.strip():
                return val.strip()
    except Exception:
        return None
    return None


def collect_wikimedia_photos(pois: list[dict[str, str]]) -> dict[str, list[dict[str, Any]]]:
    photos: dict[str, list[dict[str, Any]]] = {}

    # 1a. 11 Hue Key Tourism Landmarks
    print("  [1/3] Fetching Wikimedia Commons photos for 11 Hue landmarks + OSM Wikidata POIs...")
    for lm_id, cfg in LANDMARK_WIKI_MAP.items():
        file_name = cfg.get("file")
        if not file_name and cfg.get("wikidata"):
            file_name = fetch_wikidata_image_filename(cfg["wikidata"])
        if not file_name and cfg.get("fallback_file"):
            file_name = cfg["fallback_file"]
        if not file_name:
            continue
        info = fetch_commons_file_info(file_name)
        if not info:
            continue
        info["title"] = cfg["title"]
        info["verification_note"] = cfg.get("note") or f"Ảnh mở Wikimedia Commons ({info['license']})"
        photos[lm_id] = [info]

    # 1b. OSM POIs with wikimedia_commons / wikidata tags
    raw_osm_path = RAW_OSM_DIR / "hue_pois_raw.json"
    if raw_osm_path.exists():
        raw_osm = json.loads(raw_osm_path.read_text(encoding="utf-8"))
        poi_by_osm = {
            f"{r['osm_type']}_{r['osm_id']}": r
            for r in pois
            if r.get("osm_type") and r.get("osm_id")
        }
        # Skip known bad upstream OSM wikidata tag (Ganh Lang tagged with Loc Binh District)
        bad_qids = {"Q6663916"}
        tasks = []
        for rec in raw_osm:
            key = f"{rec['osm_type']}_{rec['osm_id']}"
            poi = poi_by_osm.get(key)
            if not poi:
                continue
            tags = rec.get("tags", {})
            wc = (tags.get("wikimedia_commons") or "").strip()
            wd = (tags.get("wikidata") or "").strip()
            if wc.startswith("File:"):
                tasks.append((poi["id"], poi["name"], wc, None))
            elif wd and wd not in bad_qids:
                tasks.append((poi["id"], poi["name"], None, wd))

        def resolve_osm_wiki(item):
            pid, pname, wc_file, qid = item
            fname = wc_file or (fetch_wikidata_image_filename(qid) if qid else None)
            if not fname:
                return pid, None
            info = fetch_commons_file_info(fname)
            if not info:
                return pid, None
            info["title"] = pname
            info["verification_note"] = f"Khớp thẻ OSM/Wikidata ({qid or 'Wikimedia Commons'}) · {info['license']}"
            return pid, info

        with cf.ThreadPoolExecutor(6) as pool:
            for pid, info in pool.map(resolve_osm_wiki, tasks):
                if info:
                    photos[pid] = [info]

    print(f"    ✓ Wikimedia/Wikidata verified: {len(photos)} places.")
    return photos


# ---------------------------------------------------------------------------
# Source 2: Hue Tourism Portals (khamphahue.com.vn + mia.vn Hue)
# ---------------------------------------------------------------------------

def core_venue_phrase(name: str) -> str:
    n = norm(name)
    n2 = re.sub(
        r"^(?:nha hang|quan an|quan|khach san|hotel|homestay|resort|villa|"
        r"nha nghi|cafe|ca phe|coffee|tiem|cua hang|shop)\s+",
        "",
        n,
    ).strip()
    n2 = re.sub(r"\s+(?:hue|vietnam|viet nam|tp hue)$", "", n2).strip()
    if len(n2) >= 7 and len(n2.split()) >= 2:
        return n2
    return n


def load_portal_sitemaps() -> list[tuple[str, str, str]]:
    """Fetch khamphahue.com.vn and mia.vn Hue sitemaps (or reuse local pilot cache if present)."""
    cache_dir = ROOT_DIR.parent / "outputs" / "hue-photo-pilot-20261230"
    kp_links: list[str] = []
    mia_links: list[str] = []

    if (cache_dir / "0.json").exists() and (cache_dir / "1.json").exists():
        kp_links = json.loads((cache_dir / "0.json").read_text(encoding="utf-8"))
        mia_links = json.loads((cache_dir / "1.json").read_text(encoding="utf-8"))
    else:
        for idx, sm_url in enumerate([
            "https://khamphahue.com.vn/sitemap.xml",
            "https://mia.vn/sitemap/blog_post.xml",
        ]):
            try:
                r = requests.get(sm_url, headers=HTML_HEADERS, timeout=20)
                r.raise_for_status()
                found = [html_lib.unescape(x) for x in re.findall(r"<loc>(.*?)</loc>", r.text)]
                if idx == 0:
                    kp_links = found
                else:
                    mia_links = [u for u in found if "hue" in u.lower()[25:]]
            except Exception as exc:
                print(f"    ! Failed to fetch sitemap {sm_url}: {exc}")

    entries: list[tuple[str, str, str]] = []
    for u in kp_links:
        if "/tid/" in u:
            raw_slug = u.split("/tid/")[-1].split(".html")[0]
            sn = norm(raw_slug)
            if sn and not LISTICLE_RE.search(sn) and not OTHER_PROVS_RE.search(sn):
                entries.append(("Khám phá Huế", u, sn))
    for u in mia_links:
        raw_slug = re.sub(r"-\d+$", "", u.rstrip("/").split("/")[-1])
        sn = norm(raw_slug)
        if " hue " in f" {sn} " and not OTHER_PROVS_RE.search(sn) and not LISTICLE_RE.search(sn):
            entries.append(("MIA.vn", u, sn))
    return entries


def collect_portal_photos(
    pois: list[dict[str, str]],
    existing_ids: set[str],
) -> dict[str, list[dict[str, Any]]]:
    print("  [2/3] Matching & content-verifying Hue tourism portal articles (khamphahue.com.vn & MIA.vn)...")
    portal_entries = load_portal_sitemaps()
    print(f"    Clean single-subject portal articles indexed: {len(portal_entries)}")

    candidates: list[tuple[str, str, str, str, dict[str, str]]] = []
    for p in pois:
        if p["id"] in existing_ids:
            continue
        if is_adult_nsfw(p.get("name", ""), p.get("website", "")):
            continue
        pn = norm(p["name"])
        if not pn or pn in GENERIC_ONLY_NAMES:
            continue
        cp = core_venue_phrase(p["name"])
        phrases = [
            x
            for x in dict.fromkeys([pn, cp])
            if len(x) >= 7 and len(x.split()) >= 2 and x not in GENERIC_ONLY_NAMES
        ]
        if not phrases:
            continue
        # Ensure at least 1 distinctive word (not all generic words)
        if not (set(pn.split()) - GENERIC_VENUE_WORDS):
            continue

        best = None
        for src, u, sn in portal_entries:
            padded = f" {sn} "
            for ph in phrases:
                if f" {ph} " in padded:
                    score = (1 if src == "Khám phá Huế" else 0, len(ph), -len(sn))
                    if best is None or score > best[0]:
                        best = (score, src, u, ph)
        if best:
            candidates.append((p["id"], best[1], best[2], best[3], p))

    print(f"    Contiguous-phrase candidates to verify: {len(candidates)}")

    # Fetch each unique article URL once!
    unique_urls = list(dict.fromkeys(c[2] for c in candidates))
    page_cache: dict[str, tuple[str, str, str, list[str]] | None] = {}

    def fetch_article(u: str):
        res = fetch_html_safe(u, timeout=8.0)
        if not res:
            return u, None
        final_u, raw_html = res
        title, body, imgs = extract_meta_images_and_text(final_u, raw_html)
        return u, (final_u, title, body, imgs)

    with cf.ThreadPoolExecutor(12) as pool:
        for u, parsed in pool.map(fetch_article, unique_urls):
            page_cache[u] = parsed

    # Verify each candidate strictly against fetched article content
    verified_raw: list[tuple[str, dict[str, Any]]] = []
    for pid, src, url, ph, p in candidates:
        parsed = page_cache.get(url)
        if not parsed:
            continue
        final_u, title, body, imgs = parsed
        if not imgs:
            continue
        title_n = norm(title)
        if OTHER_PROVS_RE.search(title_n):
            continue
        if "hue" not in body and "thua thien" not in body:
            continue

        p_phone = digits(p.get("phone", ""))
        body_digits = digits(body)
        addr_n = norm(p.get("address", ""))
        addr_clean = re.sub(
            r"\b(?:duong|pho|phuong|xa|tp|thanh pho|tinh|thua thien|hue|viet nam|vietnam|so)\b",
            " ",
            addr_n,
        ).strip()
        addr_toks = [t for t in addr_clean.split() if len(t) >= 2]
        house_m = re.match(r"^(\d+[a-z]?)\b", addr_clean)
        street_rest = " ".join(t for t in addr_toks if not re.match(r"^\d+[a-z]?$", t))

        distinct_words = [w for w in ph.split() if w not in GENERIC_VENUE_WORDS]
        is_landmark = (
            p["category"] in ("tourism_leisure", "government")
            or p["subcategory"] in ("place_of_worship", "attraction", "museum", "park", "station")
        )

        reason = None
        if len(p_phone) >= 9 and (p_phone in body_digits or p_phone[-8:] in body_digits):
            reason = "Khớp số điện thoại cơ sở"
        elif house_m and street_rest and len(street_rest) >= 4 and (
            f" {house_m.group(1)} " in f" {body} " and street_rest in body
        ):
            reason = f"Khớp địa chỉ {p['address']}"
        elif street_rest and len(street_rest) >= 6 and street_rest in body and f" {ph} " in f" {title_n} ":
            reason = f"Khớp tên & tuyến đường ({p['address']})"
        elif is_landmark and f" {ph} " in f" {title_n} ":
            reason = "Khớp tên di tích / địa danh Huế"
        elif (
            not addr_toks
            and len(distinct_words) >= 2
            and f" {ph} " in f" {title_n} "
            and ("hue" in title_n or "thua thien" in body)
        ):
            reason = "Khớp tên đầy đủ cơ sở tại Huế"

        if not reason:
            continue

        verified_raw.append((
            pid,
            {
                "title": p["name"],
                "thumb_url": imgs[0],
                "page_url": final_u,
                "source_name": src,
                "author": src,
                "license": f"Ảnh xem trước từ {src}",
                "match_method": "hue_directory_verified",
                "verification_note": reason,
            },
        ))

    # Verify all unique image URLs return valid HTTP 200 image/*
    unique_imgs = list(dict.fromkeys(item[1]["thumb_url"] for item in verified_raw))
    valid_img_map: dict[str, str | None] = {}
    with cf.ThreadPoolExecutor(16) as pool:
        for orig, ok_url in zip(unique_imgs, pool.map(verify_image_url, unique_imgs)):
            valid_img_map[orig] = ok_url

    photos: dict[str, list[dict[str, Any]]] = {}
    for pid, item in verified_raw:
        ok_u = valid_img_map.get(item["thumb_url"])
        if not ok_u:
            continue
        item["thumb_url"] = ok_u
        photos[pid] = [item]

    print(f"    ✓ Hue portals strictly verified (live image 200 OK): {len(photos)} places.")
    return photos


# ---------------------------------------------------------------------------
# Source 3: Venue-specific official websites (og:image / twitter:image)
# ---------------------------------------------------------------------------

def collect_official_website_photos(
    pois: list[dict[str, str]],
    existing_ids: set[str],
) -> dict[str, list[dict[str, Any]]]:
    print("  [3/3] Probing venue-specific official websites (og:image / twitter:image)...")
    raw_sites: list[tuple[dict[str, str], str, str]] = []
    host_counts: Counter[str] = Counter()

    for p in pois:
        if p["id"] in existing_ids:
            continue
        w = (p.get("website") or "").strip()
        if not w:
            continue
        if is_adult_nsfw(p.get("name", ""), w):
            continue
        if not re.match(r"^https?://", w, re.I):
            w = "https://" + w
        try:
            parsed = urlparse(w)
            host = (parsed.hostname or "").lower().removeprefix("www.")
        except Exception:
            continue
        if not host or "." not in host:
            continue
        if is_skipped_host(host):
            continue
        host_counts[host] += 1
        raw_sites.append((p, w, host))

    # Exclude multi-branch chains (>3 POIs sharing the same domain)
    venue_sites = [(p, w, h) for p, w, h in raw_sites if host_counts[h] <= 3]
    print(f"    Venue-specific website candidates: {len(venue_sites)}")

    def probe_one(entry: tuple[dict[str, str], str, str]):
        p, w, host = entry
        res = fetch_html_safe(w, timeout=5.0)
        if not res:
            return None
        final_u, raw_html = res
        if PARKED_SITE_RE.search(raw_html[:30000]):
            return None
        title, body, imgs = extract_meta_images_and_text(final_u, raw_html)
        if not imgs:
            return None
        if PARKED_SITE_RE.search(title) or is_adult_nsfw(title, final_u):
            return None
        # Confirm it didn't redirect to a social/parked/generic host
        final_host = (urlparse(final_u).hostname or "").lower().removeprefix("www.")
        if is_skipped_host(final_host):
            return None
        for cand_img in imgs[:3]:
            if is_adult_nsfw(cand_img):
                continue
            ok_u = verify_image_url(cand_img, timeout=4.5)
            if ok_u:
                return (
                    p["id"],
                    {
                        "title": p["name"],
                        "thumb_url": ok_u,
                        "page_url": final_u,
                        "source_name": "Website chính thức",
                        "author": final_host,
                        "license": "Ảnh xem trước từ website chính thức của cơ sở",
                        "match_method": "official_website",
                        "verification_note": f"Ảnh og:image từ website chính thức ({final_host})",
                    },
                )
        return None

    photos: dict[str, list[dict[str, Any]]] = {}
    with cf.ThreadPoolExecutor(24) as pool:
        for res in pool.map(probe_one, venue_sites):
            if res:
                pid, item = res
                photos[pid] = [item]

    print(f"    ✓ Official venue websites verified (live image 200 OK): {len(photos)} places.")
    return photos


def main() -> None:
    print("Running Step 7: $0-Cost Verified Place Photo Collection (Hue City)...")
    pois = list(csv.DictReader(open(PROCESSED_DIR / "pois.csv", encoding="utf-8-sig")))
    companies = list(csv.DictReader(open(PROCESSED_DIR / "companies.csv", encoding="utf-8-sig")))

    all_photos: dict[str, list[dict[str, Any]]] = {}

    # 1. Wikimedia Commons / Wikidata
    wiki_photos = collect_wikimedia_photos(pois)
    all_photos.update(wiki_photos)

    # 2. Hue Official Portal & MIA.vn Hue
    portal_photos = collect_portal_photos(pois, set(all_photos.keys()))
    all_photos.update(portal_photos)

    # 3. Venue-specific official websites
    web_photos = collect_official_website_photos(pois, set(all_photos.keys()))
    all_photos.update(web_photos)

    # 4. Propagate verified POI photos to Companies sharing exact (osm_type, osm_id)
    poi_by_osm = {
        (r["osm_type"], r["osm_id"]): r["id"]
        for r in pois
        if r.get("osm_type") and r.get("osm_id")
    }
    comp_linked = 0
    for c in companies:
        if c["id"] in all_photos:
            continue
        key = (c.get("osm_type") or "", c.get("osm_id") or "")
        pid = poi_by_osm.get(key)
        if pid and pid in all_photos:
            all_photos[c["id"]] = all_photos[pid]
            comp_linked += 1

    by_method = Counter(items[0]["match_method"] for items in all_photos.values() if items)
    by_source = Counter(items[0]["source_name"] for items in all_photos.values() if items)

    payload = {
        "_meta": {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "cost_usd": 0,
            "total_places_with_photos": len(all_photos),
            "companies_linked_via_osm_id": comp_linked,
            "by_method": dict(by_method),
            "by_source": dict(by_source),
        },
        "places": all_photos,
    }

    out_path = PROCESSED_DIR / "place_photos.json"
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✓ Saved {out_path} ({len(all_photos)} verified places, $0 cost).")
    print(f"  by_source={dict(by_source)}")
    print(f"  by_method={dict(by_method)}")


if __name__ == "__main__":
    main()
