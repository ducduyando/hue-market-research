"""Explainable business segment classification for POIs and companies."""

from __future__ import annotations

from functools import lru_cache
import re

import pandas as pd

from app.services.spatial_store import normalize_search

SEGMENT_KEYS = (
    "cafe", "restaurant", "homestay", "convenience",
    "pharmacy", "hotel", "bank", "education",
)

_SPECIALTY = re.compile(
    r"\b(?:banh ep|banh nam|bun hen|com hen|banh bot loc|bun bo(?! nam bo)|"
    r"banh canh nam pho|banh beo|banh khoai|banh loc|nem lui|"
    r"com cung dinh|mon hue|dac san hue|che hue)\b"
)
_HOMESTAY_NAME = re.compile(r"\bhome[\s-]*stay\b")
_HOTEL_NAME = re.compile(r"\bhotel\b|\bkhach san\b")
_CAFE_NAME = re.compile(r"\bcafe\b|\bcoffee\b|\bca phe\b|\btea house\b|\btra sua\b")
_RESTAURANT_NAME = re.compile(r"\brestaurant\b|\bnha hang\b|\bquan an\b")
_GENERATED_NAME = re.compile(r"^(?:khach san, co so luu tru|benh vien, nha thuoc|nha hang, quan an, ca phe|sieu thi, cho, cua hang tien loi) \([a-z_]+\)$")
_OTHER_LODGING_NAME = re.compile(
    r"\b(?:apartment|can ho|nha khach|guest\s*house|guesthouse|airbnb|glamping|"
    r"villas?|hostel|resort|motel|nha nghi|biet thu|bungalow|retreat|farmstay|nha tro)\b"
)
_NON_FOOD_SPECIALTY = re.compile(r"\b(?:khuon|xuong|factory|workshop|shoe|giay|dau tram|lam qua|qua luu niem|banh ep kho)\b")

_SUBCATEGORY_MAIN = {
    "cafe": "cafe", "ice_cream": "dessert",
    "restaurant": "restaurant", "fast_food": "restaurant",
    "food_court": "restaurant", "food_truck_stand": "restaurant",
    "hotel": "hotel", "homestay": "homestay",
    "convenience": "convenience", "supermarket": "convenience",
    "general": "convenience", "pharmacy": "pharmacy",
    "bank": "bank",
    "school": "education", "university": "education", "college": "education",
    "kindergarten": "education", "language_school": "education",
}

_BROAD_CATEGORY = {
    "cafe": {"food_beverage"},
    "restaurant": {"food_beverage"}, "homestay": {"accommodation"},
    "hotel": {"accommodation"}, "convenience": {"retail_market", "shopping_mall"},
    "pharmacy": {"healthcare"}, "bank": {"finance"}, "education": {"education"},
}
_INDIRECT = {
    "cafe": {"dessert"},
    "restaurant": set(),
    "homestay": {"hotel", "other_lodging"},
    "hotel": {"homestay", "other_lodging"},
    "convenience": {"other_retail"},
    "pharmacy": {"other_health"},
    "bank": {"other_finance"},
    "education": {"tutoring_service"},
}
_INDUSTRY_CATEGORY = {
    "am thuc & f&b": "food_beverage", "du lich & luu tru": "accommodation",
    "tai chinh - ngan hang - bao hiem": "finance", "y te & duoc pham": "healthcare",
    "thuong mai & ban le": "retail_market",
}


def has_indirect_competitors(business_type: str) -> bool:
    """Return whether the segment defines genuine indirect substitutes."""
    return bool(_INDIRECT.get(normalize_search(business_type).replace(" ", "_")))


@lru_cache(maxsize=100_000)
def classify_segment(category: str, subcategory: str, name: str, is_company: bool = False) -> str | None:
    cat = normalize_search(category)
    sub = normalize_search(subcategory).replace(" ", "_")
    norm = normalize_search(name)

    if _GENERATED_NAME.fullmatch(norm):
        norm = ""
    # A bank machine or a pet boarding service may mention a hotel in its name.
    if sub == "atm" or (is_company and re.search(r"\b(?:atm|bao hiem)\b", norm)):
        return "other_finance"
    if sub in {"animal_or_pet_service", "post_office"} or re.search(
        r"\b(?:thuoc thuy san|aquaculture|veterinary|thu y|thu cung|pet hotel|thiet ke|thi cong|bao tri|moc my nghe|do go)\b", norm
    ):
        return "unrelated"
    if sub in {"bar", "pub"}:
        return "night_bar"
    if _HOMESTAY_NAME.search(norm):
        return "homestay"
    if cat == "accommodation" or is_company:
        if _HOTEL_NAME.search(norm):
            return "hotel"
        if _OTHER_LODGING_NAME.search(norm) or sub in {
            "guest_house", "hostel", "motel", "villa", "resort", "apartment", "chalet",
        }:
            return "other_lodging"
        # House and Stay are branding, not evidence for either hotel or homestay.
        if sub == "hotel" and re.search(
            r"\b(?:house|stay|coffee|ca phe|cafe|farm|nuoc hoa|khu tt|chung cu|du lich|spa)\b", norm
        ):
            return None
        if is_company and re.search(r"\b(?:travel|tourist|lu hanh)\b", norm):
            return "unrelated"
    if sub == "cafe" and _CAFE_NAME.search(norm):
        return "cafe"
    if _SPECIALTY.search(norm) and not _NON_FOOD_SPECIALTY.search(norm):
        # A souvenir store selling packaged specialties is not a restaurant.
        if cat == "food_beverage" or is_company or sub in {"bakery", "food_court"}:
            return "restaurant"
    if cat == "healthcare" or is_company:
        if re.search(r"\b(?:nha khoa|dental|benh vien|tram y te|trung tam y te)\b", norm):
            return "other_health"
        if re.search(r"\b(?:nha thuoc|quay thuoc|pharmacy|drugstore|phong kham|clinic|phong chan tri)\b", norm):
            return "pharmacy"
        if sub == "pharmacy" and re.search(r"\b(?:thiet bi y te|sam bo chinh|duoc lieu|dau tram)\b", norm):
            return None
        if sub in {"hospital", "dentist"}:
            return "other_health"
        if sub in {"doctors", "primary_care_or_general_clinic"}:
            return "pharmacy"
    if is_company:
        if re.search(r"\b(?:bank|ngan hang|sacombank|vietcombank|agribank|vietinbank|bidv|techcombank)\b", norm):
            return "bank"
        if re.search(r"\b(?:school|university|college|kindergarten|truong hoc|truong dai hoc)\b", norm):
            return "education"
        if re.search(r"\b(?:supermarket|convenience store|mart|sieu thi|tap hoa|winmart)\b", norm):
            return "convenience"
    if sub == "beverages" and _CAFE_NAME.search(norm):
        return "cafe"
    if sub in {"market", "marketplace", "greengrocer", "department_store", "mall"}:
        return "other_retail"
    if sub in {"bakery", "beverages", "butcher"}:
        return "specialty_food_shop"
    if sub == "tutoring_service":
        return sub
    if cat == "retail_market" and re.search(r"\b(?:noi that|viettel store|sieu thi toc|dien may|dien thoai)\b", norm):
        return "unrelated"
    if is_company or (cat == "food_beverage" and sub in {"", "yes", "unknown", "other", "unmapped"}):
        if _CAFE_NAME.search(norm):
            return "cafe"
        if _RESTAURANT_NAME.search(norm):
            return "restaurant"
    return _SUBCATEGORY_MAIN.get(sub)


def main_segments(frame: pd.DataFrame, *, is_company: bool = False) -> pd.Series:
    columns = frame.reindex(columns=["category", "subcategory", "name"]).fillna("")
    values = [classify_segment(cat, sub, name, is_company)
              for cat, sub, name in columns.itertuples(index=False, name=None)]
    return pd.Series(values, index=frame.index, dtype="object")


def classify_competition(
    frame: pd.DataFrame, business_type: str, *, is_company: bool = False,
) -> pd.Series:
    """Return an exclusive direct/indirect/unknown/unrelated class per row.

    Output preserves ``frame.index`` and contains only strings. ``business_type``
    must be one of the eight public segment keys.
    """
    target = normalize_search(business_type).replace(" ", "_")
    if target not in SEGMENT_KEYS:
        raise ValueError(f"Unsupported business_type: {business_type!r}")

    main = main_segments(frame, is_company=is_company)
    if is_company:
        industries = frame.get("industry", pd.Series("", index=frame.index))
        category = industries.fillna("").map(normalize_search).map(_INDUSTRY_CATEGORY)
    else:
        category = frame.get("category", pd.Series("", index=frame.index))
    levels = pd.Series("unrelated", index=frame.index, dtype="object")
    levels.loc[main.isna() & category.isin(_BROAD_CATEGORY[target])] = "unknown"
    levels.loc[main.isin(_INDIRECT[target])] = "indirect"
    levels.loc[main == target] = "direct"
    return levels
