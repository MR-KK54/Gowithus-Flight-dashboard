"""ICAO 9303 Machine Readable Zone (MRZ) parser, validator, and OCR error corrector."""

from dataclasses import dataclass, field
from datetime import date, datetime
import re
from typing import Dict, List, Optional, Tuple

from .countries import resolve_country

# Character value mapping per ICAO 9303 Part 3
_CHAR_VALUES: Dict[str, int] = {"<": 0}
for _i in range(10):
    _CHAR_VALUES[str(_i)] = _i
for _i, _ch in enumerate("ABCDEFGHIJKLMNOPQRSTUVWXYZ", start=10):
    _CHAR_VALUES[_ch] = _i

_WEIGHTS = (7, 3, 1)

_DIGIT_CORRECTIONS = {
    "O": "0",
    "Q": "0",
    "D": "0",
    "I": "1",
    "L": "1",
    "|": "1",
    "!": "1",
    "Z": "2",
    "S": "5",
    "G": "6",
    "B": "8",
}

_ALPHA_CORRECTIONS = {
    "0": "O",
    "1": "I",
    "2": "Z",
    "5": "S",
    "6": "G",
    "8": "B",
}


def compute_check_digit(value: str) -> int:
    """Compute ICAO 9303 Mod-10 check digit using weights 7, 3, 1."""
    total = 0
    for idx, ch in enumerate(value.upper()):
        val = _CHAR_VALUES.get(ch, 0)
        total += val * _WEIGHTS[idx % 3]
    return total % 10


def verify_check_digit(value: str, check_char: str) -> bool:
    """Verify an ICAO 9303 check digit."""
    clean_check = _DIGIT_CORRECTIONS.get(check_char.upper(), check_char.upper())
    if not clean_check.isdigit():
        return False
    return compute_check_digit(value) == int(clean_check)


def _fix_digits(s: str) -> str:
    return "".join(_DIGIT_CORRECTIONS.get(ch, ch) for ch in s.upper())


def _fix_alpha(s: str) -> str:
    return "".join(_ALPHA_CORRECTIONS.get(ch, ch) if ch != "<" else "<" for ch in s.upper())


def _normalize_mrz_line(raw: str) -> str:
    """Clean common OCR noise in a candidate MRZ line."""
    s = raw.upper().strip()
    s = s.replace(" ", "")
    for noise in ("«", "‹", "»", "›", ">", "~", "_"):
        s = s.replace(noise, "<")
    # Keep only valid MRZ characters A-Z, 0-9, <
    s = re.sub(r"[^A-Z0-9<]", "<", s)
    return s


def _parse_yymmdd(yymmdd: str, is_expiry: bool = False) -> Optional[str]:
    """Convert YYMMDD to DD/MM/YYYY with century disambiguation."""
    fixed = _fix_digits(yymmdd)
    if len(fixed) != 6 or not fixed.isdigit():
        return None
    yy = int(fixed[0:2])
    mm = int(fixed[2:4])
    dd = int(fixed[4:6])
    current_year = date.today().year
    current_yy = current_year % 100

    if is_expiry:
        # Passports expire up to ~15-20 years in the future or recently expired
        century = 2000 if yy <= (current_yy + 25) else 1900
        if yy < current_yy - 20 and century == 2000:
            # e.g. 2005 expiry in 2026 is still 2005, 1995 vs 2095 -> 1995
            pass
    else:
        # Date of birth: cannot be in the future
        century = 1900 if yy > current_yy else 2000

    year = century + yy
    try:
        dt = datetime(year, mm, dd)
        return dt.strftime("%d/%m/%Y")
    except ValueError:
        return None


def _try_repair_field_for_check_digit(raw_val: str, check_char: str, digits_only: bool = False) -> Tuple[str, bool]:
    """Attempt single-char OCR repair if check digit initially fails."""
    if verify_check_digit(raw_val, check_char):
        return raw_val, True

    # Try fixing all obvious digit confusions if digits_only
    if digits_only:
        candidate = _fix_digits(raw_val)
        if verify_check_digit(candidate, check_char):
            return candidate, True

    # Try single-character substitutions from common OCR confusions
    swaps = {
        "O": "0", "0": "O",
        "I": "1", "1": "I", "L": "1",
        "S": "5", "5": "S",
        "B": "8", "8": "B",
        "Z": "2", "2": "Z",
        "G": "6", "6": "G",
        "D": "0", "Q": "0",
    }
    chars = list(raw_val)
    for i, ch in enumerate(chars):
        if ch in swaps:
            orig = chars[i]
            chars[i] = swaps[ch]
            cand = "".join(chars)
            if verify_check_digit(cand, check_char):
                return cand, True
            chars[i] = orig

    return raw_val, False


@dataclass
class MRZResult:
    found: bool = False
    format: str = ""
    raw_lines: List[str] = field(default_factory=list)
    document_type: str = ""
    issue_country_code: str = ""
    issue_country: str = ""
    last_name: str = ""
    first_name: str = ""
    passport_number: str = ""
    nationality_code: str = ""
    nationality: str = ""
    date_of_birth: str = ""
    sex: str = ""
    expiry_date: str = ""
    checks: Dict[str, bool] = field(default_factory=dict)
    warnings: List[str] = field(default_factory=list)


def _is_mrz_candidate(line: str) -> bool:
    if len(line) < 28:
        return False
    # MRZ lines typically have multiple '<' characters or start with P< / I< / V<
    chevron_count = line.count("<")
    if chevron_count >= 2:
        return True
    if re.match(r"^[PIV][A-Z<][A-Z]{3}", line):
        return True
    # Line 2 of TD3 has at least 12 digits (DOB + expiry + check digits)
    digit_count = sum(c.isdigit() for c in line)
    if len(line) >= 38 and digit_count >= 12:
        return True
    return False


def _clean_name_part(raw: str) -> str:
    """Convert MRZ name segment (with < separators) to clean uppercase string."""
    # Replace runs of '<' with space, strip leading/trailing spaces
    part = re.sub(r"<+", " ", _fix_alpha(raw)).strip()
    # Collapse multiple spaces
    part = re.sub(r"\s+", " ", part)
    return part.upper() if part else ""


def parse_td3(line1: str, line2: str) -> MRZResult:
    """Parse standard 2-line x 44-char TD3 passport MRZ."""
    l1 = line1.ljust(44, "<")[:44]
    l2 = line2.ljust(44, "<")[:44]

    res = MRZResult(found=True, format="TD3", raw_lines=[l1, l2])

    # Line 1: DocType (0:2), IssuingCountry (2:5), Names (5:44)
    res.document_type = _fix_alpha(l1[0:2]).replace("<", "")
    issuing_code = _fix_alpha(l1[2:5])
    res.issue_country_code = issuing_code.replace("<", "")
    res.issue_country = resolve_country(issuing_code)

    names_raw = l1[5:44]
    if "<<" in names_raw:
        surname_raw, given_raw = names_raw.split("<<", 1)
    else:
        surname_raw, given_raw = names_raw, ""
    res.last_name = _clean_name_part(surname_raw)
    res.first_name = _clean_name_part(given_raw)

    # Line 2:
    # 0:9 passport number, 9 check
    raw_pp = l2[0:9]
    pp_check = l2[9]
    repaired_pp, pp_ok = _try_repair_field_for_check_digit(raw_pp, pp_check, digits_only=False)
    res.passport_number = repaired_pp.replace("<", "")
    res.checks["passport_number"] = pp_ok

    # 10:13 nationality
    nat_code = _fix_alpha(l2[10:13])
    res.nationality_code = nat_code.replace("<", "")
    res.nationality = resolve_country(nat_code)

    # 13:19 DOB, 19 check
    raw_dob = l2[13:19]
    dob_check = l2[19]
    repaired_dob, dob_ok = _try_repair_field_for_check_digit(raw_dob, dob_check, digits_only=True)
    res.date_of_birth = _parse_yymmdd(repaired_dob, is_expiry=False) or ""
    res.checks["date_of_birth"] = dob_ok and bool(res.date_of_birth)

    # 20 sex
    sex_ch = l2[20]
    res.sex = sex_ch if sex_ch in ("M", "F", "X") else ""

    # 21:27 Expiry, 27 check
    raw_exp = l2[21:27]
    exp_check = l2[27]
    repaired_exp, exp_ok = _try_repair_field_for_check_digit(raw_exp, exp_check, digits_only=True)
    res.expiry_date = _parse_yymmdd(repaired_exp, is_expiry=True) or ""
    res.checks["expiry_date"] = exp_ok and bool(res.expiry_date)

    # 28:42 Optional data, 42 check, 43 composite check
    opt_data = l2[28:42]
    opt_check = l2[42]
    comp_check = l2[43]
    composite_str = repaired_pp + pp_check + repaired_dob + dob_check + repaired_exp + exp_check + opt_data + opt_check
    res.checks["composite"] = verify_check_digit(composite_str, comp_check)

    if not res.checks["passport_number"]:
        res.warnings.append("Passport number MRZ check digit mismatch — please verify manually.")
    if not res.checks["date_of_birth"]:
        res.warnings.append("Date of birth MRZ check digit mismatch — please verify manually.")
    if not res.checks["expiry_date"]:
        res.warnings.append("Expiry date MRZ check digit mismatch — please verify manually.")

    return res


def extract_and_parse_mrz(text_lines: List[str]) -> MRZResult:
    """Find MRZ lines from OCR text lines and parse them."""
    normalized = [_normalize_mrz_line(line) for line in text_lines if line and line.strip()]
    candidates = [line for line in normalized if _is_mrz_candidate(line)]

    # Look for adjacent pair of TD3 lines (length ~40-48)
    td3_candidates = [c for c in candidates if 38 <= len(c) <= 48]
    for i in range(len(td3_candidates) - 1):
        l1 = td3_candidates[i]
        l2 = td3_candidates[i + 1]
        # Line 1 usually starts with P (or V/I) and has '<<'
        # Line 2 usually has >= 10 digits
        l2_digits = sum(ch.isdigit() for ch in l2)
        if (l1.startswith("P") or "<<" in l1) and l2_digits >= 10:
            return parse_td3(l1, l2)

    # Fallback: search all normalized lines for a P< line and the next long line
    for i in range(len(normalized) - 1):
        l1 = normalized[i]
        l2 = normalized[i + 1]
        if len(l1) >= 36 and len(l2) >= 36 and (l1.startswith("P<") or "<<" in l1):
            if sum(ch.isdigit() for ch in l2) >= 8:
                return parse_td3(l1, l2)

    return MRZResult(found=False, warnings=["No valid MRZ detected; extracted from visual text only."])
