"""General flight ticket / e-ticket / boarding pass parser (PDF text + OCR fallback)."""

from datetime import datetime
import re
from typing import Dict, List

import cv2
import numpy as np
import pymupdf

from .image_processor import load_pages_from_bytes
from .ocr_engine import get_ocr


_MONTH_MAP = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}

_NON_PNR_WORDS = {
    "FLIGHT", "SERVICES", "SERVICE", "BOARDING", "TERMINAL", "BOOKING",
    "DEPARTURE", "ARRIVAL", "PASSENGER", "SEAT", "DATE", "ZONE", "GATE",
    "STATUS", "CONFIRMED", "ECONOMY", "BUSINESS", "CLASS", "REFERENCE",
    "AIRLINE", "TICKET", "NUMBER", "BAGGAGE", "CHECKIN", "DETAILS",
    "INDIA", "VALUE", "ADULT", "CHILD", "INFANT",
}

_NON_NAME_WORDS = {
    "BOARDING", "TERMINAL", "PASSENGER", "DEPARTURE", "ARRIVAL",
    "AIRPORT", "FLIGHT", "TICKET", "ITINERARY", "CONFIRMATION",
}


def _extract_pdf_text(file_bytes: bytes) -> str:
    try:
        doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        parts: List[str] = []
        for page in doc:
            txt = page.get_text("text") or ""
            if txt.strip():
                parts.append(txt)
        doc.close()
        return "\n".join(parts)
    except Exception:
        return ""


def _preprocess_ticket_image(img: np.ndarray) -> np.ndarray:
    """Upscale small ticket images and apply light contrast sharpening for crisp OCR."""
    h, w = img.shape[:2]
    if max(h, w) < 1600:
        scale = min(2.5, 1600.0 / max(h, w))
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    return img


def _extract_ocr_text(file_bytes: bytes, filename: str) -> str:
    pages = load_pages_from_bytes(file_bytes, filename)
    if not pages:
        return ""
    ocr = get_ocr()
    lines: List[str] = []
    for page_img in pages[:2]:
        prepped = _preprocess_ticket_image(page_img)
        result, _ = ocr(prepped)
        if result:
            # Sort OCR boxes top-to-bottom, left-to-right for accurate line order
            sorted_res = sorted(
                [item for item in result if len(item) >= 2 and item[1]],
                key=lambda item: (
                    min(pt[1] for pt in item[0]) if item[0] else 0,
                    min(pt[0] for pt in item[0]) if item[0] else 0,
                ),
            )
            for item in sorted_res:
                lines.append(str(item[1]))
    return "\n".join(lines)


_NON_TRAVEL_DATE_LABELS = (
    "ISSUE DATE", "ISSUED", "BOOKING DATE", "DATE OF BOOKING", "BOOKED ON",
    "DATE OF BIRTH", "DOB", "EXPIRY", "PRINT DATE", "PRINTED ON",
    "ITINERARY", "CREATED", "GENERATED",
)


def _repair_ocr_digits(token: str) -> str:
    """Fix common OCR digit confusions in numeric date/time tokens."""
    return (
        token.upper()
        .replace("O", "0")
        .replace("Q", "0")
        .replace("D", "0")
        .replace("I", "1")
        .replace("L", "1")
        .replace("|", "1")
        .replace("S", "5")
        .replace("B", "8")
    )


def _extract_all_dates(text: str, skip_non_travel: bool = False) -> List[str]:
    """Extract all valid DD/MM/YYYY dates found in ticket text in order."""
    found: List[str] = []
    if skip_non_travel:
        filtered_lines = [
            ln for ln in text.splitlines()
            if not any(lbl in ln.upper() for lbl in _NON_TRAVEL_DATE_LABELS)
        ]
        text = "\n".join(filtered_lines)

    # Repair common OCR digit confusions around 4-digit years like 2O26 -> 2026
    text = re.sub(r"\b2[OQD0][2Z][0-9OQDILSB]\b", lambda m: _repair_ocr_digits(m.group(0)), text, flags=re.IGNORECASE)

    def _add(dt: datetime) -> None:
        s = dt.strftime("%d/%m/%Y")
        if s not in found:
            found.append(s)

    def _norm_year(y_str: str) -> int:
        y = int(_repair_ocr_digits(y_str))
        return 2000 + y if y < 100 else y

    # 17 Dec 2026 / 17Dec2026 / 17-Dec-2026 / 17-Dec-26 / 17 December 2026
    for m in re.finditer(
        r"\b(\d{1,2})[\s\-/.,]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*(?:[\s\-/.,]*(20\d{2})|[\s\-/.,]+(\d{2}))\b",
        text,
        flags=re.IGNORECASE,
    ):
        mon = _MONTH_MAP.get(m.group(2).upper()[:3])
        yr_str = m.group(3) or m.group(4)
        if mon and yr_str:
            try:
                _add(datetime(_norm_year(yr_str), mon, int(m.group(1))))
            except ValueError:
                pass

    # Dec 17, 2026 / Dec 17 26
    for m in re.finditer(
        r"\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s\-.,]+(\d{1,2}),?[\s\-.,]+(20\d{2}|\d{2})\b",
        text,
        flags=re.IGNORECASE,
    ):
        mon = _MONTH_MAP.get(m.group(1).upper()[:3])
        if mon:
            try:
                _add(datetime(_norm_year(m.group(3)), mon, int(m.group(2))))
            except ValueError:
                pass

    # DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY, or DD/MM/YY (auto-handles MM/DD/YYYY when middle > 12)
    for m in re.finditer(r"\b(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2}|\d{2})\b", text):
        p1, p2, yr = int(m.group(1)), int(m.group(2)), _norm_year(m.group(3))
        if p1 == 0 or p2 == 0:
            continue
        day, mon = (p2, p1) if (p2 > 12 and p1 <= 12) else (p1, p2)
        try:
            _add(datetime(yr, mon, day))
        except ValueError:
            pass

    # YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
    for m in re.finditer(r"\b(20\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})\b", text):
        try:
            _add(datetime(int(m.group(1)), int(m.group(2)), int(m.group(3))))
        except ValueError:
            pass

    return found


def _format_slash_name(raw_part: str, title: str) -> str:
    parts = [p.strip() for p in raw_part.split("/") if p.strip()]
    if len(parts) == 2 and len(parts[0]) <= 3:
        # e.g. S/SARAVANASELVAN MR -> Mr Saravanaselvan S
        return f"{title} {parts[1].title()} {parts[0].upper()}"
    if len(parts) == 2:
        # e.g. DOE/JOHN MR -> Mr John Doe
        return f"{title} {parts[1].title()} {parts[0].title()}"
    return f"{title} {' '.join(p.title() for p in parts)}"


def _normalize_time(raw: str) -> str:
    s = raw.strip().upper()
    m12 = re.match(r"^(\d{1,2}):(\d{2})\s*(AM|PM)$", s)
    if m12:
        hh, mm, ap = int(m12.group(1)), int(m12.group(2)), m12.group(3)
        if ap == "PM" and hh < 12:
            hh += 12
        elif ap == "AM" and hh == 12:
            hh = 0
        return f"{hh:02d}:{mm:02d}"
    m24 = re.match(r"^(\d{1,2})[:]?(\d{2})\s*(?:HRS)?$", s)
    if m24:
        hh, mm = int(m24.group(1)), int(m24.group(2))
        if 0 <= hh <= 23 and 0 <= mm <= 59:
            return f"{hh:02d}:{mm:02d}"
    return raw.strip()


def parse_ticket_text(raw_text: str, portal_hint: str = "") -> Dict[str, str]:
    """Extract structured ticket fields from any airline/agency PDF or OCR ticket text."""
    # Strip boilerplate Terms & Conditions / Baggage / Notices sections that contain sample flight numbers or dates
    cleaned_raw = re.split(
        r"(?im)^(?:Terms\s*&\s*Conditions|Rules\s+and\s+Regulations|Baggage\s+Information|Baggage\s+allowance|Passenger\s+notices|Dangerous\s+articles|Note\s*\n\s*1\.\s*Goods\s+and\s+Services\s+Tax)\b",
        raw_text,
        maxsplit=1,
    )[0]
    lines = [ln.strip() for ln in cleaned_raw.splitlines() if ln.strip()]
    joined = "\n".join(lines)
    up_joined = joined.upper()

    # 1. Passenger Name(s) & Count
    passenger_name = ""
    passengers: List[str] = []
    # Labeled: Passenger Name / Traveller / Pax Name / Guest Name
    m_lbl = re.search(
        r"(?:PASSENGER\s*NAME|TRAVELLER\s*NAME|PAX\s*NAME|NAME\s*OF\s*PASSENGER|GUEST\s*NAME)\s*[:\-]\s*(.+)",
        joined,
        flags=re.IGNORECASE,
    )
    if m_lbl:
        cand = re.sub(r"\s+", " ", m_lbl.group(1)).strip()
        m_t = re.match(r"^([A-Z][A-Z\s./]{1,40})\s+(MR|MRS|MS|MISS|MSTR|DR)$", cand.upper())
        if m_t:
            passenger_name = _format_slash_name(m_t.group(1), m_t.group(2).title())
        else:
            passenger_name = cand.title()
        if passenger_name:
            passengers.append(passenger_name)

    for idx_ln, ln in enumerate(lines):
        # Handle Alhind split-line names like "MR .SHANMUGAM" + "KUTTIAPPAN (ADT)"
        combined_ln = ln
        if (
            idx_ln + 1 < len(lines)
            and re.match(r"^(?:MR|MRS|MS|MISS|MSTR|DR)\s*\.?\s*[A-Z]", ln, flags=re.IGNORECASE)
            and re.search(r"\((?:ADT|CHD|INF)\)\s*$", lines[idx_ln + 1], flags=re.IGNORECASE)
            and not re.match(r"^(?:MR|MRS|MS|MISS|MSTR|DR)\b", lines[idx_ln + 1], flags=re.IGNORECASE)
        ):
            combined_ln = f"{ln} {lines[idx_ln + 1]}"
        cleaned_ln = re.split(r"\s*(?:\||\(?(?:ADULT|CHILD|INFANT|ADT|CHD|INF)\)?\b)", combined_ln, maxsplit=1, flags=re.IGNORECASE)[0].strip()
        up_ln = cleaned_ln.upper()
        if not up_ln or any(w in up_ln for w in _NON_NAME_WORDS):
            continue
        found_name = ""
        m_end_title = re.match(
            r"^(?:\d+\.\s*)?([A-Z][A-Z\s/]{1,40})\s+(MR|MRS|MS|MISS|MSTR|DR)$",
            up_ln,
        )
        if m_end_title:
            found_name = _format_slash_name(
                m_end_title.group(1), m_end_title.group(2).title()
            )
        else:
            m_start_title = re.match(
                r"^(?:\d+\.\s*)?(MR|MRS|MS|MISS|MSTR|DR)\s*\.?\s+([A-Z][A-Z\s]{2,40})$",
                up_ln,
            )
            if not m_start_title:
                m_start_title = re.match(
                    r"^(?:\d+\.\s*)?(MR|MRS|MS|MISS|MSTR|DR)\s*\.\s*([A-Z][A-Z\s]{2,40})$",
                    up_ln,
                )
            if m_start_title:
                found_name = f"{m_start_title.group(1).title()} {m_start_title.group(2).strip().title()}"
        if found_name and found_name not in passengers:
            passengers.append(found_name)

    # Deduplicate shorter prefix names when a fuller name exists (e.g. "Mr Karthikeya" vs "Mr Karthikeya Guruswamy")
    if len(passengers) > 1:
        deduped_pax: List[str] = []
        for p in passengers:
            p_low = p.lower()
            if any(other.lower() != p_low and other.lower().startswith(p_low + " ") for other in passengers):
                continue
            deduped_pax.append(p)
        passengers = deduped_pax

    if not passenger_name and passengers:
        passenger_name = passengers[0]
    passenger_count = len(passengers) if passengers else 1

    # 2. Travel From & Travel To (prioritize explicit FROM/TO labels & IATA codes over prose)
    _PROSE_STOPWORDS = {
        "FOREIGNERS", "INTENDING", "VISIT", "PROTECTED", "COST", "SUBJECT",
        "AVAILABILITY", "TERMS", "CONDITIONS", "PLEASE", "CHECK", "REQUIRED",
        "CONTACT", "REFER", "PASSENGER", "SERVICES", "PURCHASED", "BOOKING",
        "AIRPORT", "TERMINAL", "CLOSES", "BOARDING", "DEPARTURE", "ARRIVAL",
        "COMPLETE", "CONFIRMED", "PAYMENT", "STATUS", "ITINERARY", "REFUND",
        "CHANGES", "CANCEL", "ALLOWED", "BAGGAGE", "ALLOWANCE", "CLICK",
        "ABILITY", "TRAVEL", "SOLE", "ADVISED", "RECHECK", "CARRIER", "DISCRETION",
    }
    all_routes: List[tuple[str, str]] = []
    for m_f, m_t in zip(
        re.finditer(
            r"\b(?:FROM|ORIGIN)\s*[:\-]\s*([A-Z][A-Z ()]{1,30}?)(?=[ \t]+(?:TO|DESTINATION)\s*[:\-]|\n|$)",
            up_joined,
        ),
        re.finditer(
            r"\b(?:TO|DESTINATION)\s*[:\-]\s*([A-Z][A-Z ()]{1,30}?)(?=\n|$)",
            up_joined,
        ),
    ):
        o = re.sub(r"\s*\([^)]+\)", "", m_f.group(1)).strip().title()
        d = re.sub(r"\s*\([^)]+\)", "", m_t.group(1)).strip().title()
        if o and d:
            all_routes.append((o, d))

    # Next priority: 3-letter IATA airport code pairs (e.g. CJB-MAA, CJB -> MAA, MAA → SIN)
    if not all_routes:
        for m_c in re.finditer(
            r"\b([A-Z]{3})\s*(?:\([^)]+\))?\s*(?:→|->|-)\s*([A-Z]{3})\b",
            up_joined,
        ):
            c1, c2 = m_c.group(1), m_c.group(2)
            if c1 != c2 and c1 not in {"HRS", "UTC", "INR", "USD", "PNR", "TAX", "FEE", "ALL", "THE", "AND", "FOR"} and c2 not in {"HRS", "UTC", "INR", "USD", "PNR", "TAX", "FEE", "ALL", "THE", "AND", "FOR"}:
                all_routes.append((c1, c2))

    # Next priority: sequential City (IATA) or standalone IATA airport codes (e.g. Dubai (DXB) ... Doha (DOH) ... Jakarta (CGK))
    if not all_routes:
        iata_seq: List[str] = []
        for ln in lines:
            m_paren = re.search(r"\(([A-Z]{3})\)", ln)
            m_solo = re.fullmatch(r"([A-Z]{3})", ln.strip())
            code = m_paren.group(1) if m_paren else (m_solo.group(1) if m_solo else "")
            if code and code not in {"HRS", "UTC", "INR", "USD", "PNR", "TAX", "FEE", "ALL", "THE", "AND", "FOR", "ADT", "CHD", "INF", "GST", "CRS", "GDS"}:
                if not iata_seq or iata_seq[-1] != code:
                    iata_seq.append(code)
        for idx_i in range(0, len(iata_seq) - 1, 2):
            if iata_seq[idx_i] != iata_seq[idx_i + 1]:
                all_routes.append((iata_seq[idx_i], iata_seq[idx_i + 1]))

    if not all_routes:
        for m_r in re.finditer(
            r"\b([A-Z][A-Z ]{1,20})(?:\s*\([^)]+\))?[ \t]+(?:TO|→|->)[ \t]+([A-Z][A-Z ]{1,20})(?:\s*\([^)]+\))?\b",
            up_joined,
        ):
            o_up = m_r.group(1).strip()
            d_up = m_r.group(2).strip()
            if any(w in _PROSE_STOPWORDS for w in o_up.split()) or any(w in _PROSE_STOPWORDS for w in d_up.split()):
                continue
            o = o_up.title()
            d = d_up.title()
            if o and d and o != "To" and d != "To":
                all_routes.append((o, d))

    travel_from, travel_to = all_routes[0] if all_routes else ("", "")
    destination = (
        f"{travel_from} → {travel_to}" if travel_from and travel_to else travel_to or travel_from
    )

    # Split outbound vs return/inbound section early ONLY if both sections have dates/times
    m_inbound = re.search(
        r"(?im)^(?:INBOUND|RETURNING|RETURN(?:\s*FLIGHT|\s*LEG)?)\b([\s\S]+)$",
        joined,
    )
    if not m_inbound:
        m_inbound = re.search(
            r"\b(?:RETURNING|INBOUND\s+FLIGHT|RETURN\s+(?:FLIGHT|LEG))\b([\s\S]+)$",
            joined,
            flags=re.IGNORECASE,
        )
    if m_inbound:
        cand_out = joined[: m_inbound.start()]
        cand_inb = m_inbound.group(1)
        if not _extract_all_dates(cand_out, skip_non_travel=True) or not _extract_all_dates(cand_inb, skip_non_travel=True):
            m_inbound = None
    outbound_text = joined[: m_inbound.start()] if m_inbound else joined
    outbound_lines = [ln.strip() for ln in outbound_text.splitlines() if ln.strip()]
    outbound_up = outbound_text.upper()

    # 3. Travel Date & Return Date (supports round-trip tickets, outbound vs return strictly separated)
    def _parse_dt_obj(d_str: str):
        try:
            return datetime.strptime(d_str, "%d/%m/%Y")
        except ValueError:
            return None

    out_dates = _extract_all_dates(outbound_text, skip_non_travel=True)
    if not out_dates:
        out_dates = _extract_all_dates(outbound_text, skip_non_travel=False)
    travel_date = out_dates[0] if out_dates else ""
    travel_dt = _parse_dt_obj(travel_date) if travel_date else None

    return_date = ""
    m_ret = re.search(
        r"\b(?:RETURN\s*DATE|RETURN\s*ON|INBOUND(?:\s*DATE)?)\b[\s:\-]+([^\n]+)",
        joined,
        flags=re.IGNORECASE,
    )
    if m_ret:
        ret_dates = _extract_all_dates(m_ret.group(1), skip_non_travel=True)
        for rd in ret_dates:
            rdt = _parse_dt_obj(rd)
            if not travel_dt or (rdt and rdt >= travel_dt):
                return_date = rd
                break

    if not return_date and m_inbound:
        inb_dates_all = _extract_all_dates(m_inbound.group(1), skip_non_travel=True)
        for rd in inb_dates_all:
            rdt = _parse_dt_obj(rd)
            if not travel_dt or (rdt and rdt >= travel_dt):
                return_date = rd
                break

    if not return_date:
        all_dates = _extract_all_dates(joined, skip_non_travel=True)
        if not travel_date and all_dates:
            travel_date = all_dates[0]
            travel_dt = _parse_dt_obj(travel_date)
        for d in all_dates[1:]:
            rdt = _parse_dt_obj(d)
            if d != travel_date and (not travel_dt or (rdt and rdt >= travel_dt)):
                return_date = d
                break

    # 4. Flight Number (supports inline, multi-column, or standard IATA code + 2-4 digits)
    flight = ""
    m_flt = re.search(
        r"\bFLIGHT(?:\s*NO\.?|\s*NUMBER)?\b[\s:]+([A-Z0-9]{2}[ \t\-]*\d{2,4})\b",
        up_joined,
    )
    if m_flt:
        flight = re.sub(r"[\s\-]+", " ", m_flt.group(1)).strip()
    else:
        for i, ln in enumerate(lines):
            if re.search(r"\bFLIGHT\b", ln, flags=re.IGNORECASE):
                for j in range(i + 1, min(i + 6, len(lines))):
                    mc = re.fullmatch(r"([A-Z0-9]{2}[ \t\-]*\d{2,4})", lines[j].strip().upper())
                    if mc:
                        flight = re.sub(r"[\s\-]+", " ", mc.group(1)).strip()
                        break
                if flight:
                    break
    if not flight:
        # Fallback: common 2-char airline code + optional space/hyphen + 2-4 digits (e.g. 6E 881, EK-545, QR - 1015)
        m_iata = re.search(r"\b((?:6E|TR|AI|IX|SG|UK|QP|EK|EY|QR|SQ|TG|MH|FZ|G9|WY|GF|UL)[\s\-]{0,3}\d{2,4})\b", up_joined)
        if m_iata:
            raw_f = re.sub(r"[\s\-]+", "", m_iata.group(1))
            flight = f"{raw_f[:2]} {raw_f[2:]}"

    # 5. PNR / Booking Reference (prefer explicit Airline PNR if both Booking Ref and Airline PNR exist)
    pnr = ""
    m_airline_pnr = re.search(
        r"\bAIRLINE\s*PNR\b[\s:\-#]+([A-Z0-9]{5,8})\b",
        joined,
        flags=re.IGNORECASE,
    )
    if m_airline_pnr and m_airline_pnr.group(1).upper() not in _NON_PNR_WORDS:
        pnr = m_airline_pnr.group(1).upper()
    if not pnr:
      for i, ln in enumerate(lines):
        if re.search(r"\b(?:PNR|BOOKING\s*REF(?:ERENCE)?|RECORD\s*LOCATOR|CONFIRMATION\s*(?:NO|CODE))\b", ln, flags=re.IGNORECASE):
            m_same = re.search(
                r"\b(?:PNR|BOOKING\s*REF(?:ERENCE)?|RECORD\s*LOCATOR|CONFIRMATION\s*(?:NO|CODE))\b[\s:\-#]+([A-Z0-9]{5,8})\b",
                ln,
                flags=re.IGNORECASE,
            )
            if m_same and m_same.group(1).upper() not in _NON_PNR_WORDS:
                pnr = m_same.group(1).upper()
                break
            for offset in (1, -1, 2, -2, 3, 4, 5, 6):
                j = i + offset
                if j < 0 or j >= len(lines):
                    continue
                cand = lines[j].strip().upper()
                if re.fullmatch(r"[A-Z0-9]{5,8}", cand) and cand not in _NON_PNR_WORDS:
                    pnr = cand
                    break
            if pnr:
                break

    def _is_non_flight_time_line(ln: str) -> bool:
        up = ln.upper().strip()
        if re.search(r"^\d{1,2}/\d{1,2}/\d{2,4},\s*\d{1,2}:\d{2}\s*(?:AM|PM)\b", up):
            return True
        return any(
            kw in up
            for kw in (
                "BOARDING",
                "CHECK-IN",
                "CHECK IN",
                "BAG DROP",
                "CLOSES",
                "BOOKING",
                "ITINERARY",
                "PRINTED",
                "UTC",
                "ISSUED",
                "ABOUT:BLANK",
            )
        )

    # 6. Departure & Arrival Times
    departure_time = ""
    arrival_time = ""
    _TIME_VAL = r"(\d{1,2}:\d{2}(?:\s*(?:AM|PM|HRS))?|\d{4}\s*HRS)"
    m_dep = re.search(
        rf"\b(?:DEPARTURE(?:\s*TIME)?|DEPARTS|DEPART|DEP(?:\s*TIME)?|STD)\b[\s:\-]+{_TIME_VAL}\b",
        outbound_up,
    )
    if m_dep:
        departure_time = _normalize_time(m_dep.group(1))
    else:
        for i, ln in enumerate(outbound_lines):
            if re.search(r"\b(?:DEPARTURE|DEPARTS|DEPART|DEP\b|STD\b)", ln, flags=re.IGNORECASE):
                for j in range(i, min(i + 8, len(outbound_lines))):
                    if _is_non_flight_time_line(outbound_lines[j]):
                        continue
                    mt = re.search(rf"\b{_TIME_VAL}\b", outbound_lines[j], flags=re.IGNORECASE)
                    if mt:
                        departure_time = _normalize_time(mt.group(1))
                        break
                if departure_time:
                    break

    m_arr = re.search(
        rf"\b(?:ARRIVAL(?:\s*TIME)?|ARRIVES|ARRIVE|ARR(?:\s*TIME)?|STA)\b[\s:\-]+{_TIME_VAL}\b",
        outbound_up,
    )
    if m_arr:
        arrival_time = _normalize_time(m_arr.group(1))
    else:
        for i, ln in enumerate(outbound_lines):
            if re.search(r"\b(?:ARRIVAL|ARRIVES|ARRIVE|ARR\b|STA\b)", ln, flags=re.IGNORECASE):
                for j in range(i, min(i + 8, len(outbound_lines))):
                    if _is_non_flight_time_line(outbound_lines[j]):
                        continue
                    mt = re.search(rf"\b{_TIME_VAL}\b", outbound_lines[j], flags=re.IGNORECASE)
                    if mt:
                        arrival_time = _normalize_time(mt.group(1))
                        break
                if arrival_time:
                    break

    if not departure_time or not arrival_time or arrival_time == departure_time:
        m_pair = re.search(
            r"\b(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)\s*(?:-|→|->|TO)\s*(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?)\b",
            outbound_up,
        )
        if m_pair:
            if not departure_time:
                departure_time = _normalize_time(m_pair.group(1))
            if not arrival_time or arrival_time == departure_time:
                arrival_time = _normalize_time(m_pair.group(2))
        else:
            all_times = [
                _normalize_time(m.group(1))
                for ln in outbound_lines
                if not _is_non_flight_time_line(ln)
                for m in re.finditer(r"\b(\d{1,2}:\d{2}(?:\s*(?:AM|PM|HRS))?)\b", ln, flags=re.IGNORECASE)
            ]
            if not departure_time and len(all_times) >= 1:
                departure_time = all_times[0]
            if (not arrival_time or arrival_time == departure_time) and len(all_times) >= 2:
                arrival_time = all_times[1]

    # 7. Seat & Issue From (Airline / Agency)
    seat = ""
    m_seat = re.search(r"\bSeat\s*[:\n\s]+(\d{1,2}[A-FGHJK])(?!\s*\d{2,4})\b", joined, flags=re.IGNORECASE)
    if m_seat and m_seat.group(1).upper() != "6E":
        seat = m_seat.group(1).upper()

    issue_from = ""
    if "AERTICKET" in up_joined or ("OFLT" in up_joined and "GDS PNR" in up_joined):
        issue_from = "Aerticket"
    elif "ALHIND" in up_joined or ("YOUR E-RECEIPT" in up_joined and "CRS PNR" in up_joined):
        issue_from = "Alhind"
    elif "TBO" in up_joined or "TEK TRAVELS" in up_joined or ("OPERATING CARRIER: NOTSET" in up_joined and "FREQUENT FLYER NO." in up_joined):
        issue_from = "TBO"
    elif "INDIGO" in up_joined or flight.startswith("6E"):
        issue_from = "IndiGo"
    elif "SCOOT" in up_joined or flight.startswith("TR"):
        issue_from = "Scoot"
    elif "AIR INDIA" in up_joined or flight.startswith("AI"):
        issue_from = "Air India"
    if not issue_from and (portal_hint or "").strip():
        issue_from = portal_hint.strip()

    # 8. Return / Round-Trip Leg Details (accurate date, times & destination matching)
    return_flight = ""
    return_from = ""
    return_to = ""
    return_departure_time = ""
    return_arrival_time = ""

    _FLT_PAT = r"\b(?:FLIGHT(?:\s*NO\.?|\s*NUMBER)?\b[\s:]+)?((?:6E|TR|AI|IX|SG|UK|QP|EK|EY|QR|SQ|TG|MH|FZ|G9|WY|GF|UL)[\s\-]{0,3}\d{2,4})\b"
    all_flights = re.findall(_FLT_PAT, up_joined)
    normalized_flights = []
    for f in all_flights:
        raw_nf = re.sub(r"[\s\-]+", "", f).strip()
        nf = f"{raw_nf[:2]} {raw_nf[2:]}" if len(raw_nf) >= 4 else raw_nf
        if nf not in normalized_flights:
            normalized_flights.append(nf)
    if m_inbound:
        inb_flts = re.findall(_FLT_PAT, m_inbound.group(1).upper())
        if inb_flts:
            raw_rf = re.sub(r"[\s\-]+", "", inb_flts[0]).strip()
            return_flight = f"{raw_rf[:2]} {raw_rf[2:]}" if len(raw_rf) >= 4 else raw_rf
    if not return_flight and len(normalized_flights) >= 2:
        return_flight = normalized_flights[1]

    # Check if there's an Inbound / Returning / Return section for exact date, times & route
    if m_inbound:
        inb_text = m_inbound.group(1)
        inb_up = inb_text.upper()
        inb_dates = _extract_all_dates(inb_text, skip_non_travel=True)
        if inb_dates and not m_ret:
            return_date = inb_dates[0]
        m_inb_route = re.search(
            r"\b([A-Z]{3})\s*(?:\([^)]+\))?\s*(?:→|->|-)\s*([A-Z]{3})\b",
            inb_up,
        )
        if m_inb_route:
            return_from = m_inb_route.group(1)
            return_to = m_inb_route.group(2)
        m_inb_dep = re.search(rf"\b(?:DEPARTURE(?:\s*TIME)?|DEPARTS|DEPART|DEP(?:\s*TIME)?|STD)\b[\s:\-]+{_TIME_VAL}\b", inb_up)
        if m_inb_dep:
            return_departure_time = _normalize_time(m_inb_dep.group(1))
        m_inb_arr = re.search(rf"\b(?:ARRIVAL(?:\s*TIME)?|ARRIVES|ARRIVE|ARR(?:\s*TIME)?|STA)\b[\s:\-]+{_TIME_VAL}\b", inb_up)
        if m_inb_arr:
            return_arrival_time = _normalize_time(m_inb_arr.group(1))
        if not return_departure_time or not return_arrival_time:
            inb_times = [
                _normalize_time(m.group(1))
                for ln in inb_text.splitlines()
                if not _is_non_flight_time_line(ln)
                for m in re.finditer(r"\b(\d{1,2}:\d{2}(?:\s*(?:AM|PM|HRS))?)\b", ln, flags=re.IGNORECASE)
            ]
            if not return_departure_time and len(inb_times) >= 1:
                return_departure_time = inb_times[0]
            if not return_arrival_time and len(inb_times) >= 2:
                return_arrival_time = inb_times[1]
    else:
        # No explicit Inbound/Return header: only treat as round trip if there is a real return signal
        # (distinct return route, return date, or second distinct flight number), not duplicated passenger pages
        has_distinct_return_route = any(r != (travel_from, travel_to) for r in all_routes[1:])
        if return_date or return_flight or has_distinct_return_route:
            if len(all_routes) >= 2:
                return_from, return_to = all_routes[1]
            all_times_no_boarding = [
                _normalize_time(m.group(1))
                for ln in lines
                if not _is_non_flight_time_line(ln)
                for m in re.finditer(r"\b(\d{1,2}:\d{2}(?:\s*(?:AM|PM|HRS))?)\b", ln, flags=re.IGNORECASE)
            ]
            if len(all_times_no_boarding) >= 4:
                return_departure_time = all_times_no_boarding[2]
                return_arrival_time = all_times_no_boarding[3]
            elif len(all_times_no_boarding) == 3 and (return_date or return_flight):
                return_departure_time = all_times_no_boarding[2]

    is_round_trip = bool(return_date or return_flight or return_departure_time)
    if is_round_trip and travel_from and travel_to and travel_from != travel_to:
        if return_from == travel_from and return_to == travel_to:
            rev = next((r for r in all_routes if r[0] == travel_to and r[1] == travel_from), None)
            if rev:
                return_from, return_to = rev
            else:
                return_from, return_to = travel_to, travel_from
    if is_round_trip and not return_from and travel_to:
        return_from = travel_to
    if is_round_trip and not return_to and travel_from:
        return_to = travel_from

    note_parts = []
    if seat:
        note_parts.append(f"Seat: {seat}")

    return {
        "passenger_name": passenger_name,
        "passengers": passengers,
        "passenger_count": passenger_count,
        "travel_from": travel_from,
        "travel_to": travel_to,
        "destination": destination,
        "travel_date": travel_date,
        "return_date": return_date,
        "departure_time": departure_time,
        "arrival_time": arrival_time,
        "flight": flight,
        "pnr": pnr,
        "seat": seat,
        "issue_from": issue_from,
        "is_round_trip": is_round_trip,
        "return_flight": return_flight,
        "return_from": return_from,
        "return_to": return_to,
        "return_departure_time": return_departure_time,
        "return_arrival_time": return_arrival_time,
        "notes": " • ".join(note_parts),
    }


def extract_ticket_details(file_bytes: bytes, filename: str, issue_from: str = "") -> Dict[str, str]:
    """Extract structured ticket fields from a PDF or image boarding pass/ticket."""
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    raw_text = ""
    if ext == "pdf":
        raw_text = _extract_pdf_text(file_bytes)
    if not raw_text.strip():
        raw_text = _extract_ocr_text(file_bytes, filename)
    return parse_ticket_text(raw_text, portal_hint=issue_from)
