"""End-to-end tests for MRZ parsing, image preprocessing, OCR extraction, API, and Word export."""

import io
from typing import Tuple

import fitz  # PyMuPDF
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
from docx import Document

from app.main import app, require_authenticated_user
from app.mrz_parser import compute_check_digit, extract_and_parse_mrz


@pytest.fixture(autouse=True)
def authenticated_api_requests():
    previous_override = app.dependency_overrides.get(require_authenticated_user)
    app.dependency_overrides[require_authenticated_user] = lambda: {"sub": "test-user"}
    yield
    if previous_override is None:
        app.dependency_overrides.pop(require_authenticated_user, None)
    else:
        app.dependency_overrides[require_authenticated_user] = previous_override


def test_protected_api_rejects_requests_without_authentication():
    override = app.dependency_overrides.pop(require_authenticated_user)
    try:
        response = TestClient(app).post("/api/flights/check-live", json={"flights": []})
    finally:
        app.dependency_overrides[require_authenticated_user] = override

    assert response.status_code == 401
    assert response.json()["detail"] == "Authentication required."


def test_protected_api_rejects_anonymous_supabase_users(monkeypatch):
    class AuthResponse:
        status_code = 200

        @staticmethod
        def json():
            return {"is_anonymous": True}

    class AuthClient:
        def __init__(self, *_args, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def get(self, *_args, **_kwargs):
            return AuthResponse()

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key")
    monkeypatch.setattr("app.main.httpx.AsyncClient", AuthClient)
    override = app.dependency_overrides.pop(require_authenticated_user)
    try:
        response = TestClient(app).post(
            "/api/flights/check-live",
            json={"flights": []},
            headers={"Authorization": "Bearer test-access-token"},
        )
    finally:
        app.dependency_overrides[require_authenticated_user] = override

    assert response.status_code == 401
    assert response.json()["detail"] == "An invited team account is required."


def test_root_serves_built_frontend_with_runtime_supabase_config(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "test-publishable-key")

    response = TestClient(app).get("/")

    assert response.status_code == 200
    assert 'window.__GOWITHUS_CONFIG__={"supabaseUrl": "https://example.supabase.co"' in response.text
    assert '"supabasePublishableKey": "test-publishable-key"' in response.text


def _build_td3_mrz(
    country: str = "GBR",
    surname: str = "SMITH",
    given: str = "JOHN<ALEXANDER",
    pp_num: str = "533456789",
    nat: str = "GBR",
    dob_yymmdd: str = "880415",
    sex: str = "M",
    exp_yymmdd: str = "320920",
) -> Tuple[str, str]:
    l1 = f"P<{country}{surname}<<{given}".ljust(44, "<")[:44]
    pp_field = pp_num.ljust(9, "<")[:9]
    pp_chk = str(compute_check_digit(pp_field))
    dob_chk = str(compute_check_digit(dob_yymmdd))
    exp_chk = str(compute_check_digit(exp_yymmdd))
    opt = "<" * 14
    opt_chk = "0"
    comp_src = pp_field + pp_chk + dob_yymmdd + dob_chk + exp_yymmdd + exp_chk + opt + opt_chk
    comp_chk = str(compute_check_digit(comp_src))
    l2 = f"{pp_field}{pp_chk}{nat}{dob_yymmdd}{dob_chk}{sex}{exp_yymmdd}{exp_chk}{opt}{opt_chk}{comp_chk}"
    assert len(l1) == 44 and len(l2) == 44
    return l1, l2


def _make_synthetic_passport_image(
    surname: str = "SMITH",
    given: str = "JOHN",
    pp_num: str = "533456789",
    country: str = "GBR",
    dob_yymmdd: str = "880415",
    issue_vis: str = "21 SEP 2022",
    exp_yymmdd: str = "320920",
    sex: str = "M",
) -> Image.Image:
    """Create a clear synthetic passport data page image for OCR testing."""
    img = Image.new("RGB", (1200, 820), color=(245, 247, 250))
    draw = ImageDraw.Draw(img)

    try:
        font_lg = ImageFont.truetype("consola.ttf", 30)
        font_md = ImageFont.truetype("consola.ttf", 24)
        font_mrz = ImageFont.truetype("consola.ttf", 34)
    except Exception:
        font_lg = ImageFont.load_default()
        font_md = ImageFont.load_default()
        font_mrz = ImageFont.load_default()

    draw.rectangle([(20, 20), (1180, 800)], outline=(30, 58, 138), width=3)
    draw.text((50, 45), "PASSPORT  UNITED KINGDOM", fill=(15, 23, 42), font=font_lg)
    draw.text((340, 120), f"Surname: {surname}", fill=(15, 23, 42), font=font_md)
    draw.text((340, 170), f"Given Names: {given}", fill=(15, 23, 42), font=font_md)
    draw.text((340, 220), f"Passport No: {pp_num}", fill=(15, 23, 42), font=font_md)
    draw.text((340, 270), "Nationality: BRITISH", fill=(15, 23, 42), font=font_md)
    draw.text((340, 320), "Date of Birth: 15 APR 1988", fill=(15, 23, 42), font=font_md)
    draw.text((340, 370), f"Sex: {sex}", fill=(15, 23, 42), font=font_md)
    draw.text((340, 420), f"Date of Issue: {issue_vis}", fill=(15, 23, 42), font=font_md)
    draw.text((340, 470), "Date of Expiry: 20 SEP 2032", fill=(15, 23, 42), font=font_md)

    l1, l2 = _build_td3_mrz(
        country=country,
        surname=surname,
        given=given,
        pp_num=pp_num,
        nat=country,
        dob_yymmdd=dob_yymmdd,
        sex=sex,
        exp_yymmdd=exp_yymmdd,
    )
    draw.rectangle([(30, 620), (1170, 770)], fill=(255, 255, 255))
    draw.text((45, 645), l1, fill=(0, 0, 0), font=font_mrz)
    draw.text((45, 705), l2, fill=(0, 0, 0), font=font_mrz)
    return img


def test_mrz_parser_valid_and_ocr_repair():
    l1, l2 = _build_td3_mrz()
    # Introduce OCR errors: 'O' for '0' in DOB '880415' -> '88O415', and 'S' for '5' in pp_num
    l2_noisy = l2[:0] + "S" + l2[1:13] + "88O415" + l2[19:]
    res = extract_and_parse_mrz([l1, l2_noisy])

    assert res.found is True
    assert res.last_name == "SMITH"
    assert res.first_name == "JOHN ALEXANDER"
    assert res.passport_number == "533456789"
    assert res.date_of_birth == "15/04/1988"
    assert res.expiry_date == "20/09/2032"
    assert res.nationality == "United Kingdom"
    assert res.issue_country == "United Kingdom"
    assert res.checks["passport_number"] is True
    assert res.checks["date_of_birth"] is True
    assert res.checks["expiry_date"] is True


def test_api_scan_image_and_rotated_image():
    client = TestClient(app)
    img = _make_synthetic_passport_image()

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    resp = client.post(
        "/api/scan",
        files={"file": ("passport_uk.png", buf, "image/png")},
        data={"auto_orient": "true", "enhance": "true"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["page_count"] == 1
    res = data["results"][0]
    fields = res["fields"]

    assert fields["title"] == "Mr"
    assert fields["first_name"] == "JOHN"
    assert fields["last_name"] == "SMITH"
    assert fields["date_of_birth"] == "15/04/1988"
    assert fields["nationality"] == "United Kingdom"
    assert fields["passport_number"] == "533456789"
    assert fields["issue_date"] == "21/09/2022"
    assert fields["expiry_date"] == "20/09/2032"
    assert fields["issue_country"] == "United Kingdom"

    # Now test 180-degree rotated image with auto_orient
    rot_buf = io.BytesIO()
    img.rotate(180).save(rot_buf, format="JPEG")
    rot_buf.seek(0)
    resp_rot = client.post(
        "/api/scan",
        files={"file": ("rotated.jpg", rot_buf, "image/jpeg")},
        data={"auto_orient": "true", "enhance": "true"},
    )
    assert resp_rot.status_code == 200
    rot_fields = resp_rot.json()["results"][0]["fields"]
    assert rot_fields["passport_number"] == "533456789"
    assert rot_fields["last_name"] == "SMITH"


def test_api_scan_multipage_pdf_and_word_export():
    client = TestClient(app)
    img1 = _make_synthetic_passport_image(surname="DOE", given="JANE", pp_num="987654321", sex="F")
    img2 = _make_synthetic_passport_image(surname="PATEL", given="RAJ", pp_num="112233445", sex="M")

    pdf_doc = fitz.open()
    for im in (img1, img2):
        b = io.BytesIO()
        im.save(b, format="PNG")
        page = pdf_doc.new_page(width=1200, height=820)
        page.insert_image(fitz.Rect(0, 0, 1200, 820), stream=b.getvalue())

    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    resp = client.post(
        "/api/scan",
        files={"file": ("family_passports.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        data={"scan_all_pages": "true"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["page_count"] == 2
    assert len(data["results"]) == 2
    assert data["results"][0]["fields"]["last_name"] == "DOE"
    assert data["results"][1]["fields"]["last_name"] == "PATEL"

    # Export both records to Word (.docx)
    records = [r["fields"] for r in data["results"]]
    exp_resp = client.post("/api/export/docx", json={"records": records})
    assert exp_resp.status_code == 200
    assert "wordprocessingml" in exp_resp.headers["content-type"]

    doc = Document(io.BytesIO(exp_resp.content))
    assert len(doc.tables) == 2  # 2 passengers x 1 Main table each
    assert len(doc.inline_shapes) == 0  # Strictly text-only Word export
    header_text = doc.sections[0].header.paragraphs[0].text
    assert "Gowithus Passport Data Retrieving Tool" in header_text
    assert doc.tables[0].rows[3].cells[2].text == "DOE"
    assert doc.tables[1].rows[3].cells[2].text == "PATEL"


def test_two_page_indian_passport_pdf_merge_and_text_only_docx():
    """Simulate a 2-page Indian passport PDF (Page 1 Bio+MRZ, Page 2 Additional Info)."""
    client = TestClient(app)

    p1 = _make_synthetic_passport_image(
        surname="KUMAR",
        given="PRIYA",
        pp_num="Z9876543",
        country="IND",
        dob_yymmdd="940612",
        issue_vis="10 MAY 2023",
        exp_yymmdd="330509",
        sex="F",
    )

    p2 = Image.new("RGB", (1200, 820), color=(248, 250, 252))
    draw = ImageDraw.Draw(p2)
    try:
        font_md = ImageFont.truetype("consola.ttf", 24)
    except Exception:
        font_md = ImageFont.load_default()

    draw.rectangle([(20, 20), (1180, 800)], outline=(30, 58, 138), width=3)
    draw.text((60, 70), "Name of Father / Legal Guardian: RAMESH KUMAR", fill=(15, 23, 42), font=font_md)
    draw.text((60, 140), "Name of Mother: LAKSHMI DEVI", fill=(15, 23, 42), font=font_md)
    draw.text((60, 210), "Name of Spouse: ARJUN SHARMA", fill=(15, 23, 42), font=font_md)
    draw.text((60, 280), "Address: 42 MG ROAD, CHENNAI, TAMIL NADU 600001", fill=(15, 23, 42), font=font_md)
    draw.text((60, 380), "Old Passport No: M1122334  14/05/2013 CHENNAI", fill=(15, 23, 42), font=font_md)
    draw.text((60, 460), "File No: MA10748291023", fill=(15, 23, 42), font=font_md)

    pdf_doc = fitz.open()
    for im in (p1, p2):
        b = io.BytesIO()
        im.save(b, format="PNG")
        page = pdf_doc.new_page(width=1200, height=820)
        page.insert_image(fitz.Rect(0, 0, 1200, 820), stream=b.getvalue())
    pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    resp = client.post(
        "/api/scan",
        files={"file": ("two_page_indian_passport.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        data={"scan_all_pages": "true"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["page_count"] == 2
    assert len(data["results"]) == 1
    res = data["results"][0]
    assert res["fields"]["first_name"] == "PRIYA"
    assert res["fields"]["last_name"] == "KUMAR"
    assert res["fields"]["passport_number"] == "Z9876543"

    add = res["additional_fields"]
    assert add["gender"] == "Female"
    assert "RAMESH KUMAR" in add["father_name"]
    assert "LAKSHMI" in add["mother_name"]
    assert "ARJUN" in add["spouse_name"]
    assert "42 MG ROAD" in add["address"]
    assert add["old_passport_number"] == "M1122334"
    assert add["old_passport_issue_date"] == "14/05/2013"
    assert add["file_number"] == "MA10748291023"

    merged_payload = {**res["fields"], **add}
    exp = client.post("/api/export/docx", json={"records": [merged_payload]})
    assert exp.status_code == 200
    doc = Document(io.BytesIO(exp.content))
    assert len(doc.inline_shapes) == 0
    assert len(doc.tables) == 1
    assert doc.tables[0].rows[3].cells[2].text == "KUMAR"


def test_address_and_pin_extraction_stops_at_pin():
    from app.ocr_engine import _extract_viz_fields

    items = [
        ("पता / Address", 0.96, (10, 10)),
        ("97,AYYANAN STREET", 0.95, (10, 40)),
        ("VERITY HALL ROAD,COIMBATORE", 0.94, (10, 70)),
        ("PIN:641001,TAMIL NADU,INDIA", 0.95, (10, 100)),
        ("EXTRA NON-ADDRESS TEXT", 0.90, (10, 140)),
    ]
    viz = _extract_viz_fields(items)
    assert "97,AYYANAN STREET" in viz["address"]
    assert "VERITY HALL ROAD,COIMBATORE" in viz["address"]
    assert "PIN: 641001,TAMIL NADU,INDIA" in viz["address"]
    assert "EXTRA NON-ADDRESS TEXT" not in viz["address"]


def test_indigo_boarding_pass_ticket_parser():
    from app.ticket_parser import parse_ticket_text

    sample = (
        "S/SARAVANASELVAN MR\n"
        "Boarding Pass (Web Check-In)\n"
        "CHENNAI (T1) TO COIMBATORE\n"
        "Flight\nDate\nPNR\nServices\n"
        "6E 881\n17 Dec 2026\nA7YYMI\n-\n"
        "Departure\n13:55\n"
        "Seat\n4C\n"
    )
    res = parse_ticket_text(sample)
    assert res["passenger_name"] == "Mr Saravanaselvan S"
    assert res["travel_from"] == "Chennai"
    assert res["travel_to"] == "Coimbatore"
    assert res["travel_date"] == "17/12/2026"
    assert res["departure_time"] == "13:55"
    assert res["issue_from"] == "IndiGo"
    assert res["flight"] == "6E 881"
    assert res["pnr"] == "A7YYMI"
    assert res["seat"] == "4C"


def test_generic_agency_eticket_parser():
    from app.ticket_parser import parse_ticket_text

    sample = (
        "TBO Holidays E-Ticket Itinerary\n"
        "Passenger Name: MRS PRIYA KUMAR\n"
        "Booking Ref: X9K2LM\n"
        "From: Kochi (COK)  To: Singapore (SIN)\n"
        "Flight No: TR 509\n"
        "Date: 2026-12-24\n"
        "Departure: 01:30 AM   Arrival: 08:45 AM\n"
    )
    res = parse_ticket_text(sample)
    assert res["passenger_name"] == "Mrs Priya Kumar"
    assert res["pnr"] == "X9K2LM"
    assert res["travel_from"] == "Kochi"
    assert res["travel_to"] == "Singapore"
    assert res["flight"] == "TR 509"
    assert res["travel_date"] == "24/12/2026"
    assert res["departure_time"] == "01:30"
    assert res["arrival_time"] == "08:45"
    assert res["issue_from"] == "TBO"


def test_round_trip_ticket_parser():
    from app.ticket_parser import parse_ticket_text

    sample = (
        "Alhind Travel E-Ticket\n"
        "Issue Date: 10/12/2026\n"
        "Passenger Name: MR ARUN KUMAR\n"
        "PNR: Q7M8N9\n"
        "Outbound: Chennai (MAA) -> Dubai (DXB)\n"
        "Flight: EK 543\n"
        "18 Dec 2026\n"
        "Departure Time: 09:40   Arrival Time: 12:30\n"
        "Inbound: Dubai (DXB) -> Chennai (MAA)\n"
        "Flight: EK 544\n"
        "28 Dec 2026\n"
        "Departure Time: 14:15   Arrival Time: 19:50\n"
    )
    res = parse_ticket_text(sample)
    assert res["passenger_name"] == "Mr Arun Kumar"
    assert res["pnr"] == "Q7M8N9"
    assert res["travel_from"] == "Chennai"
    assert res["travel_to"] == "Dubai"
    assert res["travel_date"] == "18/12/2026"
    assert res["return_date"] == "28/12/2026"
    assert res["departure_time"] == "09:40"
    assert res["arrival_time"] == "12:30"
    assert res["issue_from"] == "Alhind"
    assert res["is_round_trip"] is True
    assert res["return_flight"] == "EK 544"
    assert res["return_from"] == "Dubai"
    assert res["return_to"] == "Chennai"
    assert res["return_departure_time"] == "14:15"
    assert res["return_arrival_time"] == "19:50"


def test_round_trip_two_segment_without_inbound_label():
    from app.ticket_parser import parse_ticket_text

    sample = (
        "IndiGo E-Ticket\n"
        "Passenger Name: MR SURESH BABU\n"
        "PNR: K4L5M6\n"
        "Chennai (MAA) -> Singapore (SIN)\n"
        "Flight 6E 1001\n"
        "20 Dec 2026\n"
        "06:15 - 13:10\n"
        "Singapore (SIN) -> Chennai (MAA)\n"
        "Flight 6E 1002\n"
        "27 Dec 2026\n"
        "15:25 - 17:15\n"
    )
    res = parse_ticket_text(sample)
    assert res["is_round_trip"] is True
    assert res["travel_from"] == "Chennai"
    assert res["travel_to"] == "Singapore"
    assert res["travel_date"] == "20/12/2026"
    assert res["departure_time"] == "06:15"
    assert res["arrival_time"] == "13:10"
    assert res["return_from"] == "Singapore"
    assert res["return_to"] == "Chennai"
    assert res["return_date"] == "27/12/2026"
    assert res["return_flight"] == "6E 1002"
    assert res["return_departure_time"] == "15:25"
    assert res["return_arrival_time"] == "17:15"


def test_ticket_ocr_tricky_date_formats():
    from app.ticket_parser import _extract_all_dates

    assert _extract_all_dates("17.12.2026") == ["17/12/2026"]
    assert _extract_all_dates("17Dec2026") == ["17/12/2026"]
    assert _extract_all_dates("12/17/2026") == ["17/12/2026"]
    assert _extract_all_dates("17-Dec-26") == ["17/12/2026"]
    assert _extract_all_dates("17 Dec 2O26") == ["17/12/2026"]
