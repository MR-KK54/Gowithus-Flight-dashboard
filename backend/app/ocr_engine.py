"""High-accuracy Passport OCR Engine for 1-page and 2-page (Indian/International) passports."""

from datetime import datetime
import re
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

from .countries import resolve_country
from .image_processor import (
    deskew_image,
    detect_and_warp_document,
    enhance_for_ocr,
    rotate_image,
)
from .mrz_parser import MRZResult, extract_and_parse_mrz

_OCR_INSTANCE: Optional[RapidOCR] = None

_MONTH_MAP = {
    "JAN": 1, "JANV": 1, "ENE": 1,
    "FEB": 2, "FEV": 2, "FÉV": 2, "FEBR": 2,
    "MAR": 3, "MARS": 3, "MRZ": 3,
    "APR": 4, "AVR": 4, "ABR": 4,
    "MAY": 5, "MAI": 5,
    "JUN": 6, "JUIN": 6,
    "JUL": 7, "JUIL": 7,
    "AUG": 8, "AOU": 8, "AOÛ": 8, "AGO": 8,
    "SEP": 9, "SEPT": 9,
    "OCT": 10, "OKT": 10,
    "NOV": 11,
    "DEC": 12, "DÉC": 12, "DEZ": 12, "DIC": 12,
}


def get_ocr() -> RapidOCR:
    global _OCR_INSTANCE
    if _OCR_INSTANCE is None:
        _OCR_INSTANCE = RapidOCR()
    return _OCR_INSTANCE


def _run_rapidocr_with_orient(img: np.ndarray) -> Tuple[List[Tuple[str, float, float]], float, Optional[float]]:
    """Run RapidOCR and return (items, horizontal_box_ratio, mrz_y_center)."""
    ocr = get_ocr()
    h = max(1, img.shape[0])
    result, _ = ocr(img)
    if not result:
        return [], 0.5, None
    items: List[Tuple[str, float, float]] = []
    horiz_count = 0
    total_multi = 0
    mrz_ys: List[float] = []
    for entry in result:
        box, text, score = entry[0], entry[1], float(entry[2])
        t = (text or "").strip()
        if not t:
            continue
        y_center = sum(pt[1] for pt in box) / (4.0 * h)
        xs = [pt[0] for pt in box]
        ys = [pt[1] for pt in box]
        dx = max(xs) - min(xs)
        dy = max(ys) - min(ys)
        if len(t) >= 4:
            total_multi += 1
            if dx > dy * 1.15:
                horiz_count += 1
        up_t = t.upper()
        if "<<" in up_t or up_t.startswith("P<"):
            mrz_ys.append(y_center)
        items.append((t, score, y_center))
    items.sort(key=lambda it: it[2])
    horiz_ratio = (horiz_count / total_multi) if total_multi > 0 else 0.5
    mrz_y = (sum(mrz_ys) / len(mrz_ys)) if mrz_ys else None
    return items, horiz_ratio, mrz_y


def _run_rapidocr(img: np.ndarray) -> List[Tuple[str, float, float]]:
    """Run RapidOCR and return list of (text, confidence, y_center_norm) sorted top-to-bottom."""
    items, _, _ = _run_rapidocr_with_orient(img)
    return items


def _parse_visual_date(text: str) -> Optional[Tuple[str, datetime]]:
    """Parse common passport date formats into (DD/MM/YYYY, datetime)."""
    up = text.upper().strip()

    # Format: 15 JAN 1990 or 15 JAN/JAN 1990
    m = re.search(r"\b(\d{1,2})[\s\-/]+([A-ZÉÛ]{3,4})(?:/[A-ZÉÛ]{3,4})?[\s\-/,]+(\d{4})\b", up)
    if m:
        day, mon_str, year = int(m.group(1)), m.group(2), int(m.group(3))
        mon = _MONTH_MAP.get(mon_str)
        if mon and 1900 <= year <= 2100:
            try:
                dt = datetime(year, mon, day)
                return dt.strftime("%d/%m/%Y"), dt
            except ValueError:
                pass

    # Format: YYYY-MM-DD or YYYY/MM/DD
    m = re.search(r"\b(19\d{2}|20\d{2})[\-/](\d{1,2})[\-/](\d{1,2})\b", up)
    if m:
        year, mon, day = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            dt = datetime(year, mon, day)
            return dt.strftime("%d/%m/%Y"), dt
        except ValueError:
            pass

    # Format: DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY
    m = re.search(r"\b(\d{1,2})[./\-](\d{1,2})[./\-](19\d{2}|20\d{2})\b", up)
    if m:
        d1, d2, year = int(m.group(1)), int(m.group(2)), int(m.group(3))
        day, mon = (d2, d1) if d2 > 12 else (d1, d2)
        try:
            dt = datetime(year, mon, day)
            return dt.strftime("%d/%m/%Y"), dt
        except ValueError:
            pass

    return None


def _clean_label_value(text: str, label_patterns: Tuple[str, ...]) -> str:
    """Extract inline value after a colon/label if present on the same line."""
    for pat in label_patterns:
        m = re.search(pat + r"[\s:/\-]*(.+)$", text, flags=re.IGNORECASE)
        if m and m.group(1).strip():
            val = m.group(1).strip(" :/-")
            if len(val) >= 2:
                return val
    return ""


def _is_label_line(text: str) -> bool:
    up = text.upper()
    keywords = (
        "SURNAME", "GIVEN NAME", "NATIONALITY", "SEX", "DATE OF BIRTH",
        "PLACE OF BIRTH", "PLACE OF ISSUE", "DATE OF ISSUE", "DATE OF EXPIRY",
        "PASSPORT NO", "NAME OF FATHER", "FATHER", "LEGAL GUARDIAN",
        "NAME OF MOTHER", "MOTHER", "NAME OF SPOUSE", "SPOUSE",
        "ADDRESS", "OLD PASSPORT", "PREVIOUS PASSPORT", "FILE NO", "FILE NUMBER",
        "REPUBLIC OF INDIA", "TYPE", "COUNTRY CODE",
    )
    return any(k in up for k in keywords)


def _extract_viz_fields(items: List[Tuple[str, float, float]]) -> Dict[str, Any]:
    """Extract Visual Inspection Zone fields for both Page 1 (Bio) and Page 2 (Additional)."""
    lines = [t for t, _, _ in items]
    viz: Dict[str, Any] = {
        "dates_all": [],
        "dob": "",
        "issue_date": "",
        "expiry_date": "",
        "passport_number": "",
        "sex": "",
        "nationality": "",
        "issue_country": "",
        "place_of_birth": "",
        "place_of_issue": "",
        "father_name": "",
        "mother_name": "",
        "spouse_name": "",
        "address": "",
        "old_passport_number": "",
        "old_passport_issue_date": "",
        "old_passport_issue_place": "",
        "file_number": "",
    }

    for idx, (text, _, _) in enumerate(items):
        up = text.upper()
        next_text = items[idx + 1][0] if idx + 1 < len(items) else ""
        next2_text = items[idx + 2][0] if idx + 2 < len(items) else ""
        combined_next = f"{text} {next_text}"

        parsed_dt = _parse_visual_date(text)
        if parsed_dt:
            viz["dates_all"].append(parsed_dt)

        # Page 1 fields
        if any(k in up for k in ("DATE OF BIRTH", "BIRTH", "NAISSANCE", "GEBURTSDATUM")) and "PLACE" not in up:
            dt = _parse_visual_date(text) or _parse_visual_date(next_text) or _parse_visual_date(next2_text)
            if dt and not viz["dob"]:
                viz["dob"] = dt[0]

        if any(k in up for k in ("DATE OF ISSUE", "ISSUING DATE", "DELIVRANCE", "AUSSTELLUNG")) and "OLD" not in up and "PREVIOUS" not in up:
            dt = _parse_visual_date(text) or _parse_visual_date(next_text) or _parse_visual_date(next2_text)
            if dt and not viz["issue_date"]:
                viz["issue_date"] = dt[0]

        if any(k in up for k in ("DATE OF EXPIRY", "EXPIRATION", "EXPIRY", "VALID UNTIL", "EXPIRATION DATE")):
            dt = _parse_visual_date(text) or _parse_visual_date(next_text) or _parse_visual_date(next2_text)
            if dt and not viz["expiry_date"]:
                viz["expiry_date"] = dt[0]

        if any(k in up for k in ("PASSPORT NO", "PASSPORT NUMBER", "DOCUMENT NO", "PASSEPORT N")) and "OLD" not in up and "PREVIOUS" not in up:
            m = re.search(r"\b([A-Z0-9]{6,10})\b", next_text.upper()) or re.search(r"[:\s]([A-Z][0-9]{6,9}|[0-9]{7,9})\b", up)
            if m and not viz["passport_number"]:
                viz["passport_number"] = m.group(1)

        if "NATIONALITY" in up or "NATIONALITE" in up:
            cand = resolve_country(next_text) or resolve_country(combined_next)
            if cand and not viz["nationality"]:
                viz["nationality"] = cand

        if re.search(r"\bSEX\b", up):
            m = re.search(r"\b([MF])\b", next_text.upper()) or re.search(r"\bSEX[:/\s]+([MF])\b", up)
            if m and not viz["sex"]:
                viz["sex"] = m.group(1)

        if "PLACE OF BIRTH" in up:
            val = _clean_label_value(text, (r"PLACE OF BIRTH",)) or (next_text if not _is_label_line(next_text) else "")
            if val and not viz["place_of_birth"]:
                viz["place_of_birth"] = val

        if "PLACE OF ISSUE" in up and "OLD" not in up and "PREVIOUS" not in up:
            val = _clean_label_value(text, (r"PLACE OF ISSUE",)) or (next_text if not _is_label_line(next_text) else "")
            if val and not viz["place_of_issue"]:
                viz["place_of_issue"] = val

        # Page 2 fields (Indian & international back-page structure)
        if any(k in up for k in ("FATHER", "LEGAL GUARDIAN")):
            val = _clean_label_value(
                text,
                (
                    r"NAME OF FATHER\s*(?:/\s*LEGAL GUARDIAN)?",
                    r"FATHER'?S?\s*(?:/\s*LEGAL GUARDIAN)?\s*NAME",
                    r"LEGAL GUARDIAN",
                    r"FATHER",
                ),
            )
            if not val and next_text and not _is_label_line(next_text):
                val = next_text
            if val and not viz["father_name"]:
                viz["father_name"] = val

        if "MOTHER" in up:
            val = _clean_label_value(text, (r"NAME OF MOTHER", r"MOTHER'?S?\s*NAME", r"MOTHER"))
            if not val and next_text and not _is_label_line(next_text):
                val = next_text
            if val and not viz["mother_name"]:
                viz["mother_name"] = val

        if "SPOUSE" in up:
            val = _clean_label_value(text, (r"NAME OF SPOUSE", r"SPOUSE'?S?\s*NAME", r"SPOUSE"))
            if not val and next_text and not _is_label_line(next_text):
                val = next_text
            if val and not viz["spouse_name"]:
                viz["spouse_name"] = val

        if "ADDRESS" in up:
            inline_addr = _clean_label_value(text, (r"ADDRESS",)).strip(" /:-")
            addr_parts = [inline_addr] if inline_addr else []
            for offset in range(1, 6):
                if idx + offset < len(items):
                    cand_line = items[idx + offset][0].strip()
                    if not cand_line or _is_label_line(cand_line):
                        break
                    addr_parts.append(cand_line)
                    # Stop once the PIN code line (e.g. PIN:641001, TAMIL NADU, INDIA) is captured
                    if re.search(r"\bPIN\s*[:\-]?\s*\d{5,6}\b", cand_line.upper()):
                        break
            if addr_parts and not viz["address"]:
                joined_addr = ", ".join(p.strip(" ,") for p in addr_parts if p.strip(" ,"))
                # Normalize PIN spacing (e.g. PIN:641001 -> PIN: 641001)
                joined_addr = re.sub(r"\bPIN\s*[:\-]?\s*(\d{5,6})\b", r"PIN: \1", joined_addr, flags=re.IGNORECASE)
                viz["address"] = joined_addr

        if "OLD PASSPORT" in up or "PREVIOUS PASSPORT" in up:
            scope = f"{text} {next_text} {next2_text}"
            m_pp = (
                re.search(r"\b([A-Z]\d{7})(?=\d{2}/\d{2}/\d{4})", scope.upper())
                or re.search(r"\b([A-Z]\d{6,8}|\d{7,9})\b", scope.upper())
            )
            if m_pp and not viz["old_passport_number"]:
                viz["old_passport_number"] = m_pp.group(1)
            dt_old = _parse_visual_date(text) or _parse_visual_date(next_text) or _parse_visual_date(next2_text)
            if not dt_old:
                # Handle concatenated passport number + DD/MM/YYYY date
                m_dt = re.search(r"(\d{2})[./\-](\d{2})[./\-](19\d{2}|20\d{2})\b", scope)
                if m_dt:
                    dt_old = _parse_visual_date(m_dt.group(0))
            if dt_old and not viz["old_passport_issue_date"]:
                viz["old_passport_issue_date"] = dt_old[0]
            m_place = re.search(r"(?:19|20)\d{2}\s+([A-Z][A-Z\s,.-]{2,30})$", scope.upper())
            if m_place and not viz["old_passport_issue_place"]:
                viz["old_passport_issue_place"] = m_place.group(1).strip()

        if "FILE NO" in up or "FILENO" in up or "FILE NUMBER" in up:
            val = _clean_label_value(text, (r"FILE\s*NO\.?", r"FILE\s*NUMBER"))
            if not val and next_text and not _is_label_line(next_text):
                val = next_text
            m_file = re.search(r"\b([A-Z0-9\-/]{6,20})\b", (val or next_text).upper())
            if m_file and not viz["file_number"]:
                viz["file_number"] = m_file.group(1)

    # Chronological fallback for Page 1 dates if labels were missed
    unique_dates = sorted(set(viz["dates_all"]), key=lambda x: x[1])
    if len(unique_dates) >= 3:
        if not viz["dob"]:
            viz["dob"] = unique_dates[0][0]
        if not viz["issue_date"]:
            viz["issue_date"] = unique_dates[1][0]
        if not viz["expiry_date"]:
            viz["expiry_date"] = unique_dates[2][0]

    viz["raw_lines"] = lines
    return viz


def _infer_title(sex: str) -> str:
    if sex == "M":
        return "Mr"
    if sex == "F":
        return "Ms"
    return ""


def _infer_gender(sex: str) -> str:
    if sex == "M":
        return "Male"
    if sex == "F":
        return "Female"
    if sex == "X":
        return "Other"
    return ""


def _classify_page(items: List[Tuple[str, float, float]], mrz: MRZResult) -> str:
    """Classify a scanned page as 'bio_page' (Page 1) or 'additional_page' (Page 2)."""
    if mrz.found:
        return "bio_page"
    joined = " ".join(t.upper() for t, _, _ in items)
    bio_hits = sum(1 for k in ("SURNAME", "GIVEN NAME", "DATE OF EXPIRY", "NATIONALITY", "PASSPORT") if k in joined)
    add_hits = sum(1 for k in ("FATHER", "MOTHER", "SPOUSE", "ADDRESS", "FILE NO", "FILE NUMBER", "OLD PASSPORT") if k in joined)
    if add_hits >= 2 and add_hits > bio_hits:
        return "additional_page"
    return "bio_page"


def _downscale_for_orient(img: np.ndarray, max_dim: int = 900) -> np.ndarray:
    """Return a lightweight copy (max dimension <= max_dim) for fast orientation detection."""
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest <= max_dim:
        return img
    scale = max_dim / float(longest)
    return cv2.resize(
        img,
        (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
        interpolation=cv2.INTER_AREA,
    )


def _auto_orient_and_ocr(img: np.ndarray, auto_orient: bool) -> Tuple[np.ndarray, List[Tuple[str, float, float]], MRZResult]:
    """Fast orientation detection on <=900px thumbnail, then single full-res OCR on upright image."""
    if not auto_orient:
        items = _run_rapidocr(img)
        mrz = extract_and_parse_mrz([t for t, _, _ in items])
        return img, items, mrz

    probe = _downscale_for_orient(img, max_dim=900)
    p_items, p_horiz, p_mrz_y = _run_rapidocr_with_orient(probe)
    p_mrz = extract_and_parse_mrz([t for t, _, _ in p_items])

    p_avg = sum(c for _, c, _ in p_items) / max(1, len(p_items))
    has_add_kw_0 = any(
        k in t.upper()
        for t, _, _ in p_items
        for k in ("FATHER", "MOTHER", "ADDRESS", "FILE NO", "OLD PASSPORT")
    )

    winning_angle = 0
    if not (
        (p_mrz.found and p_horiz >= 0.6 and (p_mrz_y is None or p_mrz_y >= 0.45))
        or (len(p_items) >= 3 and p_avg >= 0.65 and has_add_kw_0 and p_horiz >= 0.6)
    ):
        has_kw_0 = any(
            k in t.upper()
            for t, _, _ in p_items
            for k in ("PASSPORT", "REPUBLIC", "FATHER", "MOTHER", "ADDRESS", "FILE NO", "OLD PASSPORT")
        )
        best_score = (
            p_avg
            + (0.25 if has_kw_0 else 0.0)
            + (0.35 * p_horiz)
            + (0.20 if p_mrz.found else 0.0)
        )
        for angle in (90, 270, 180):
            rot_probe = rotate_image(probe, angle)
            items, horiz_ratio, mrz_y = _run_rapidocr_with_orient(rot_probe)
            mrz = extract_and_parse_mrz([t for t, _, _ in items])
            if mrz.found and horiz_ratio >= 0.6 and (mrz_y is None or mrz_y >= 0.45):
                winning_angle = angle
                break
            avg_conf = sum(c for _, c, _ in items) / max(1, len(items))
            has_kw = any(
                k in t.upper()
                for t, _, _ in items
                for k in ("PASSPORT", "REPUBLIC", "FATHER", "MOTHER", "ADDRESS", "FILE NO", "OLD PASSPORT")
            )
            score = (
                avg_conf
                + (0.25 if has_kw else 0.0)
                + (0.35 * horiz_ratio)
                + (0.20 if mrz.found else 0.0)
            )
            if score > best_score and len(items) >= 3:
                best_score = score
                winning_angle = angle

    final_img = img if winning_angle == 0 else rotate_image(img, winning_angle)
    # Reuse probe OCR if image was already <=900px and angle was 0; otherwise run full-res OCR once
    if winning_angle == 0 and probe is img:
        return final_img, p_items, p_mrz
    final_items = _run_rapidocr(final_img)
    final_mrz = extract_and_parse_mrz([t for t, _, _ in final_items])
    return final_img, final_items, final_mrz


def process_passport_image(
    img: np.ndarray,
    auto_orient: bool = True,
    enhance: bool = True,
) -> Dict[str, Any]:
    """Full passport OCR + MRZ + VIZ cross-check pipeline for one image/page."""
    working = img.copy()
    if auto_orient:
        working = detect_and_warp_document(working)
        working = deskew_image(working)
    if enhance:
        working = enhance_for_ocr(working, strong=False)

    oriented_img, items, mrz = _auto_orient_and_ocr(working, auto_orient=auto_orient)

    # Dedicated bottom-band MRZ pass only for bio pages when MRZ was not found or had check-digit failures
    prelim_type = _classify_page(items, mrz)
    if prelim_type != "additional_page" and (
        not mrz.found or not all(mrz.checks.get(k, False) for k in ("passport_number", "date_of_birth", "expiry_date"))
    ):
        h, w = oriented_img.shape[:2]
        mrz_band = oriented_img[int(h * 0.65):h, 0:w]
        if mrz_band.size > 0:
            scale = min(2.0, 2000.0 / max(1, w))
            target_w = max(1, int(round(w * scale)))
            target_h = max(1, int(round(mrz_band.shape[0] * scale)))
            mrz_band_up = enhance_for_ocr(
                cv2.resize(mrz_band, (target_w, target_h), interpolation=cv2.INTER_CUBIC),
                strong=True,
            )
            band_items = _run_rapidocr(mrz_band_up)
            band_mrz = extract_and_parse_mrz([t for t, _, _ in band_items])
            if band_mrz.found:
                old_ok = sum(1 for v in mrz.checks.values() if v)
                new_ok = sum(1 for v in band_mrz.checks.values() if v)
                if not mrz.found or new_ok >= old_ok:
                    mrz = band_mrz

    viz = _extract_viz_fields(items)
    page_type = _classify_page(items, mrz)
    warnings: List[str] = list(mrz.warnings) if page_type == "bio_page" else []

    # Main 9 fields
    first_name = mrz.first_name or ""
    last_name = mrz.last_name or ""
    dob = mrz.date_of_birth or viz.get("dob", "")
    nationality = mrz.nationality or viz.get("nationality", "")
    passport_number = mrz.passport_number or viz.get("passport_number", "")
    expiry_date = mrz.expiry_date or viz.get("expiry_date", "")
    issue_country = mrz.issue_country or nationality or viz.get("issue_country", "")
    issue_date = viz.get("issue_date", "")
    sex_code = mrz.sex or viz.get("sex", "")
    title = _infer_title(sex_code)

    if not issue_date and dob and expiry_date:
        try:
            dob_dt = datetime.strptime(dob, "%d/%m/%Y")
            exp_dt = datetime.strptime(expiry_date, "%d/%m/%Y")
            middle_dates = [
                d_str for d_str, d_dt in viz.get("dates_all", [])
                if dob_dt < d_dt < exp_dt
            ]
            if middle_dates:
                issue_date = middle_dates[0]
        except ValueError:
            pass

    # Cross-check VIZ vs MRZ discrepancies and flag fields
    viz_pp = viz.get("passport_number", "")
    pp_disagree = bool(mrz.found and viz_pp and passport_number and viz_pp != passport_number)
    if pp_disagree:
        warnings.append(
            f"Passport number disagreement between MRZ ({passport_number}) and visual text ({viz_pp}). Flagged for verification."
        )

    viz_dob = viz.get("dob", "")
    dob_disagree = bool(mrz.found and viz_dob and dob and viz_dob != dob)
    if dob_disagree:
        warnings.append(
            f"Date of birth disagreement between MRZ ({dob}) and visual text ({viz_dob}). Flagged for verification."
        )

    viz_exp = viz.get("expiry_date", "")
    exp_disagree = bool(mrz.found and viz_exp and expiry_date and viz_exp != expiry_date)
    if exp_disagree:
        warnings.append(
            f"Expiry date disagreement between MRZ ({expiry_date}) and visual text ({viz_exp}). Flagged for verification."
        )

    avg_ocr_conf = round(sum(c for _, c, _ in items) / max(1, len(items)), 2) if items else 0.0
    mrz_bonus = 0.98 if mrz.found else 0.72

    def _field_meta(val: str, check_key: Optional[str] = None, viz_only: bool = False, force_review: bool = False) -> Dict[str, Any]:
        if not val:
            return {"confidence": 0.0, "needs_review": True, "source": "missing"}
        if force_review:
            return {"confidence": 0.6, "needs_review": True, "source": "conflict"}
        if check_key and mrz.found:
            ok = mrz.checks.get(check_key, False)
            conf = 0.99 if ok else 0.62
            return {"confidence": conf, "needs_review": not ok, "source": "mrz"}
        if viz_only:
            conf = min(0.92, max(0.65, avg_ocr_conf))
            return {"confidence": round(conf, 2), "needs_review": conf < 0.85, "source": "visual"}
        conf = mrz_bonus if mrz.found else min(0.85, avg_ocr_conf)
        return {"confidence": round(conf, 2), "needs_review": conf < 0.85, "source": "mrz" if mrz.found else "visual"}

    fields = {
        "title": title,
        "first_name": first_name,
        "last_name": last_name,
        "date_of_birth": dob,
        "nationality": nationality,
        "passport_number": passport_number,
        "issue_date": issue_date,
        "expiry_date": expiry_date,
        "issue_country": issue_country,
    }

    additional_fields = {
        "gender": _infer_gender(sex_code),
        "place_of_birth": viz.get("place_of_birth", ""),
        "place_of_issue": viz.get("place_of_issue", ""),
        "father_name": viz.get("father_name", ""),
        "mother_name": viz.get("mother_name", ""),
        "spouse_name": viz.get("spouse_name", ""),
        "address": viz.get("address", ""),
        "old_passport_number": viz.get("old_passport_number", ""),
        "old_passport_issue_date": viz.get("old_passport_issue_date", ""),
        "old_passport_issue_place": viz.get("old_passport_issue_place", ""),
        "file_number": viz.get("file_number", ""),
    }

    field_status = {
        "title": _field_meta(title, viz_only=not bool(mrz.sex)),
        "first_name": _field_meta(first_name),
        "last_name": _field_meta(last_name),
        "date_of_birth": _field_meta(dob, check_key="date_of_birth", force_review=dob_disagree),
        "nationality": _field_meta(nationality),
        "passport_number": _field_meta(passport_number, check_key="passport_number", force_review=pp_disagree),
        "issue_date": _field_meta(issue_date, viz_only=True),
        "expiry_date": _field_meta(expiry_date, check_key="expiry_date", force_review=exp_disagree),
        "issue_country": _field_meta(issue_country),
    }

    additional_field_status = {
        k: _field_meta(v, viz_only=True) for k, v in additional_fields.items()
    }

    passport_detected = mrz.found or page_type == "additional_page" or any("PASSPORT" in t.upper() for t, _, _ in items)

    return {
        "page_type": page_type,
        "passport_detected": passport_detected,
        "mrz_found": mrz.found,
        "mrz_lines": mrz.raw_lines,
        "mrz_checks": mrz.checks,
        "fields": fields,
        "additional_fields": additional_fields,
        "field_status": field_status,
        "additional_field_status": additional_field_status,
        "warnings": warnings,
        "overall_confidence": round(
            sum(v["confidence"] for v in field_status.values()) / len(field_status), 2
        ),
        "processed_image": oriented_img,
    }


def merge_two_page_passport(bio_res: Dict[str, Any], add_res: Dict[str, Any]) -> Dict[str, Any]:
    """Merge Page 1 (bio) and Page 2 (additional info) into one complete passport result."""
    merged = dict(bio_res)
    merged_add = dict(bio_res.get("additional_fields", {}))
    merged_add_status = dict(bio_res.get("additional_field_status", {}))

    add_fields = add_res.get("additional_fields", {})
    add_status = add_res.get("additional_field_status", {})

    for k, val in add_fields.items():
        if val and not merged_add.get(k):
            merged_add[k] = val
            if k in add_status:
                merged_add_status[k] = add_status[k]

    # Cross-page consistency checks
    warnings = list(bio_res.get("warnings", []))
    curr_pp = bio_res.get("fields", {}).get("passport_number", "")
    old_pp = merged_add.get("old_passport_number", "")
    if curr_pp and old_pp and curr_pp == old_pp:
        warnings.append("Old Passport Number matches current Passport Number — please verify.")
        merged_add_status["old_passport_number"] = {
            "confidence": 0.5,
            "needs_review": True,
            "source": "conflict",
        }

    merged["additional_fields"] = merged_add
    merged["additional_field_status"] = merged_add_status
    merged["warnings"] = warnings
    merged["merged_pages"] = [bio_res.get("page_index", 0), add_res.get("page_index", 1)]
    return merged
