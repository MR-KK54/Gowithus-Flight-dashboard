"""FastAPI backend for Gowithus Passport Data Retrieving Tool."""

from datetime import datetime, timedelta
from email.message import EmailMessage
import gc
import html
import json
import logging
import os
from pathlib import Path
import re
import smtplib
import ssl
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
import httpx
from pydantic import BaseModel

from .countries import get_country_list
from .excel_exporter import generate_passengers_xlsx
from .image_processor import (
    crop_image_normalized,
    image_to_base64_jpeg,
    load_pages_from_bytes,
    rotate_image,
)
from .ocr_engine import merge_two_page_passport, process_passport_image
from .ticket_parser import extract_ticket_details
from .word_exporter import generate_passengers_docx

# Configure minimal logging without sensitive PII
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("gowithus.passport")
load_dotenv(override=True)

ALLOWED_EXTENSIONS = {
    "pdf", "jpg", "jpeg", "png", "webp", "tif", "tiff", "bmp", "gif", "heic", "heif"
}
MAX_FILE_SIZE_BYTES = 30 * 1024 * 1024  # 30 MB

app = FastAPI(
    title="Gowithus Passport Data Retrieving Tool",
    version="1.0.0",
    description="High-accuracy passport OCR, MRZ validation, and structured export API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_origin_regex=r"^https://.*\.(onrender\.com|workers\.dev|pages\.dev)$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

DEFAULT_SUPABASE_URL = "https://veyiistgxpjwbjgxgyzg.supabase.co"
DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Brh4gAMMD6imhBYvG8YwXw_wZRWMPal"


async def require_authenticated_user(
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")

    access_token = authorization.removeprefix("Bearer ").strip()
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    supabase_key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip() or DEFAULT_SUPABASE_PUBLISHABLE_KEY
    if not access_token:
        raise HTTPException(status_code=401, detail="Authentication required.")
    if not supabase_url or not supabase_key:
        raise HTTPException(status_code=503, detail="Authentication service is not configured.")

    try:
        async with httpx.AsyncClient(timeout=10.0, verify=ssl.create_default_context()) as client:
            response = await client.get(
                f"{supabase_url}/auth/v1/user",
                headers={
                    "apikey": supabase_key,
                    "Authorization": f"Bearer {access_token}",
                },
            )
    except httpx.HTTPError as exc:
        logger.warning("Supabase authentication request failed (%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Authentication service is unavailable.") from exc

    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")
    user = response.json()
    if user.get("is_anonymous") is True:
        raise HTTPException(status_code=401, detail="An invited team account is required.")
    return user


class PassengerRecord(BaseModel):
    title: str = ""
    first_name: str = ""
    last_name: str = ""
    date_of_birth: str = ""
    nationality: str = ""
    passport_number: str = ""
    issue_date: str = ""
    expiry_date: str = ""
    issue_country: str = ""
    # Additional Passport Information
    gender: str = ""
    place_of_birth: str = ""
    place_of_issue: str = ""
    father_name: str = ""
    mother_name: str = ""
    spouse_name: str = ""
    address: str = ""
    old_passport_number: str = ""
    old_passport_issue_date: str = ""
    old_passport_issue_place: str = ""
    file_number: str = ""
    family_role: str = ""
    family_head_name: str = ""
    company_name: str = ""
    phone_number: str = ""
    email_address: str = ""


class ExportDocxRequest(BaseModel):
    records: List[PassengerRecord]


class VisaStatusNotifyRequest(BaseModel):
    application_number: str = ""
    vendor_name: str = ""
    customer_name: str = ""
    customer_email: str = ""
    passport_number: str = ""
    country: str = ""
    visa_type: str = ""
    visa_number: str = ""
    old_status: str = ""
    new_status: str = ""
    issue_date: str = ""
    expiry_date: str = ""
    notes: str = ""
    remarks: str = ""
    group_name: str = ""
    group_members: List[Dict[str, Any]] = []


class FlightCheckItem(BaseModel):
    id: str = ""
    passenger_name: str = ""
    flight_number: str = ""
    pnr: str = ""
    travel_from: str = ""
    travel_to: str = ""
    travel_date: str = ""
    departure_time: str = ""
    arrival_time: str = ""


class FlightCheckRequest(BaseModel):
    flights: List[FlightCheckItem]


class FlightAlertRequest(BaseModel):
    passenger_name: str = ""
    flight_number: str = ""
    pnr: str = ""
    travel_from: str = ""
    travel_to: str = ""
    saved_date: str = ""
    saved_departure_time: str = ""
    saved_arrival_time: str = ""
    live_date: str = ""
    live_departure_time: str = ""
    live_arrival_time: str = ""
    change_summary: str = ""
    customer_email: str = ""
    google_url: str = ""


def _parse_crop_box(crop_json: Optional[str]) -> Optional[Tuple[float, float, float, float]]:
    if not crop_json:
        return None
    try:
        data = json.loads(crop_json)
        x = float(data["x"])
        y = float(data["y"])
        w = float(data["w"])
        h = float(data["h"])
        if w <= 0.02 or h <= 0.02:
            return None
        return (x, y, w, h)
    except Exception:
        return None


@app.get("/api/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok", "service": "Gowithus Passport Data Retrieving Tool"}


@app.get("/api/countries")
def list_countries() -> Dict[str, List[str]]:
    return {"countries": get_country_list()}


@app.post("/api/scan", dependencies=[Depends(require_authenticated_user)])
async def scan_passport(
    file: UploadFile = File(...),
    page_index: int = Form(0),
    rotation: int = Form(0),
    crop: Optional[str] = Form(None),
    auto_orient: bool = Form(True),
    enhance: bool = Form(True),
    scan_all_pages: bool = Form(False),
) -> Dict[str, Any]:
    filename = file.filename or "document"
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '.{ext}'. Supported: PDF, JPG, PNG, WEBP, TIFF, BMP, GIF, HEIC.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(file_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 30 MB limit.")

    try:
        pages = await run_in_threadpool(load_pages_from_bytes, file_bytes, filename)
    except Exception as exc:
        logger.warning("Failed to decode uploaded document (%s)", type(exc).__name__)
        raise HTTPException(status_code=400, detail=f"Could not read document: {exc}") from exc
    finally:
        # Release raw file bytes promptly
        del file_bytes

    if not pages:
        raise HTTPException(status_code=400, detail="No readable pages found in the uploaded file.")

    page_count = len(pages)
    crop_box = _parse_crop_box(crop)

    target_indices = list(range(page_count)) if scan_all_pages else [max(0, min(page_index, page_count - 1))]
    results: List[Dict[str, Any]] = []

    for idx in target_indices:
        img = pages[idx]
        if img is None:
            continue
        if rotation % 360 != 0:
            img = rotate_image(img, rotation)
        if crop_box is not None:
            img = crop_image_normalized(img, crop_box)

        # If user manually rotated or cropped, skip auto_orient so we respect their adjustment
        use_auto_orient = auto_orient and (rotation % 360 == 0) and (crop_box is None)
        try:
            ocr_res = await run_in_threadpool(
                process_passport_image, img, auto_orient=use_auto_orient, enhance=enhance
            )
            preview_url = await run_in_threadpool(image_to_base64_jpeg, ocr_res["processed_image"])
        except Exception as exc:
            logger.exception("OCR failed on page %s (%s)", idx, type(exc).__name__)
            raise HTTPException(status_code=500, detail=f"Passport OCR failed: {exc}") from exc
        finally:
            pages[idx] = None
            del img
            gc.collect()

        results.append({
            "page_index": idx,
            "page_type": ocr_res["page_type"],
            "passport_detected": ocr_res["passport_detected"],
            "mrz_found": ocr_res["mrz_found"],
            "mrz_lines": ocr_res["mrz_lines"],
            "mrz_checks": ocr_res["mrz_checks"],
            "fields": ocr_res["fields"],
            "additional_fields": ocr_res["additional_fields"],
            "field_status": ocr_res["field_status"],
            "additional_field_status": ocr_res["additional_field_status"],
            "warnings": ocr_res["warnings"],
            "overall_confidence": ocr_res["overall_confidence"],
            "preview_url": preview_url,
        })

    raw_page_previews = [
        {"page_index": r.get("page_index", idx), "preview_url": r.get("preview_url", "")}
        for idx, r in enumerate(results)
    ]

    # Group consecutive 2-page passports (bio_page + additional_page) when scanning all pages
    if scan_all_pages and len(results) >= 2:
        merged_results: List[Dict[str, Any]] = []
        i = 0
        while i < len(results):
            curr = results[i]
            if (
                i + 1 < len(results)
                and curr.get("page_type") == "bio_page"
                and results[i + 1].get("page_type") == "additional_page"
            ):
                merged_results.append(merge_two_page_passport(curr, results[i + 1]))
                i += 2
            else:
                merged_results.append(curr)
                i += 1
        results = merged_results

    logger.info("Processed document (%d page(s) scanned out of %d)", len(results), page_count)

    return {
        "filename": filename,
        "page_count": page_count,
        "page_previews": raw_page_previews,
        "results": results,
    }


@app.post("/api/export/docx", dependencies=[Depends(require_authenticated_user)])
def export_docx(payload: ExportDocxRequest) -> Response:
    if not payload.records:
        raise HTTPException(status_code=400, detail="At least one passenger record is required.")

    records_dicts = [r.model_dump() for r in payload.records]
    docx_bytes = generate_passengers_docx(records_dicts)

    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": 'attachment; filename="Gowithus_Passport_Records.docx"'
        },
    )


@app.post("/api/export/excel", dependencies=[Depends(require_authenticated_user)])
def export_excel(payload: ExportDocxRequest) -> Response:
    if not payload.records:
        raise HTTPException(status_code=400, detail="At least one passenger record is required.")

    records_dicts = [r.model_dump() for r in payload.records]
    xlsx_bytes = generate_passengers_xlsx(records_dicts)

    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": 'attachment; filename="Gowithus_Passport_Records.xlsx"'
        },
    )


@app.post("/api/scan-ticket", dependencies=[Depends(require_authenticated_user)])
async def scan_ticket(
    file: UploadFile = File(...),
    issue_from: str = Form(""),
) -> Dict[str, Any]:
    filename = file.filename or "ticket"
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded ticket file is empty.")
    if len(file_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 30 MB limit.")
    try:
        details = extract_ticket_details(file_bytes, filename, issue_from=issue_from)
    finally:
        del file_bytes
    return {"filename": filename, "ticket": details}


STAGE_PRESET_COMMENTS: Dict[str, str] = {}


def _send_smtp_email(
    subject: str,
    body: str,
    recipients: List[str],
    cc: Optional[List[str]] = None,
    html_body: str = "",
) -> Dict[str, Any]:
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "587").strip() or "587")
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_PASSWORD", "").strip()
    smtp_from = os.getenv("SMTP_FROM", smtp_user).strip() or smtp_user
    default_cc = os.getenv("SMTP_CC", "info@gowithus.in").strip()

    cc_list: List[str] = []
    for addr in (cc or []):
        a = (addr or "").strip()
        if a and a not in recipients and a not in cc_list:
            cc_list.append(a)
    if default_cc:
        for addr in default_cc.split(","):
            a = addr.strip()
            if a and a not in recipients and a not in cc_list:
                cc_list.append(a)

    if (
        not smtp_host
        or not smtp_user
        or not smtp_password
        or smtp_user.startswith("your-")
        or smtp_password.startswith("your-")
    ):
        return {
            "sent": False,
            "configured": False,
            "recipient": ", ".join(recipients),
            "cc": ", ".join(cc_list),
            "detail": "SMTP App Password not configured in backend/.env for gowithussales@gmail.com.",
        }

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = smtp_from
    msg["To"] = ", ".join(recipients)
    if cc_list:
        msg["Cc"] = ", ".join(cc_list)
    msg.set_content(body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")
        logo_path = Path(__file__).resolve().parents[2] / "frontend" / "public" / "gowithus-logo.png"
        if logo_path.exists():
            try:
                logo_bytes = logo_path.read_bytes()
                html_part = msg.get_payload()[-1]
                html_part.add_related(
                    logo_bytes,
                    maintype="image",
                    subtype="png",
                    cid="gowithus-logo",
                    filename="gowithus-logo.png",
                )
            except Exception:
                pass

    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
                server.login(smtp_user, smtp_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                server.login(smtp_user, smtp_password)
                server.send_message(msg)
        logger.info("SMTP email sent to=%s cc=%s", recipients, cc_list)
        return {
            "sent": True,
            "configured": True,
            "recipient": ", ".join(recipients),
            "cc": ", ".join(cc_list),
        }
    except Exception as exc:
        logger.warning("Failed to send email: %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail=f"Email send failed: {exc}") from exc


def _status_badge_colors(status: str) -> Tuple[str, str]:
    s = (status or "").strip().lower()
    if s in ("approved", "ready for collection", "document ready to collect"):
        return "#dcfce7", "#166534"
    if s == "rejected":
        return "#fee2e2", "#991b1b"
    if s in ("pending", "submitted to embassy and under processing", "in review", "submitted", "process in the embassy", "processing in embassy", "in progress", "in applied"):
        return "#fef3c7", "#92400e"
    return "#dbeafe", "#1e40af"


def _build_visa_email_html(
    payload: VisaStatusNotifyRequest,
    stage_message: str,
    members: List[Dict[str, Any]],
) -> str:
    esc = html.escape
    title_name = re.sub(
        r"(?:\s+Family)+$",
        " Family",
        (payload.group_name or payload.customer_name or "Customer").strip(),
        flags=re.IGNORECASE,
    )
    bg_col, fg_col = _status_badge_colors(payload.new_status)

    member_rows_html = ""
    clean_title = (
        (getattr(payload, "vendor_name", "") or "").strip()
        or re.sub(r"(?:\s+Family)+", "", title_name or "", flags=re.I).strip()
        or "Valued Customer"
    )
    st_lower = (payload.new_status or "").lower()
    if "approved" in st_lower or "ready" in st_lower:
        status_bg = "#059669"
        card_bg = "#ecfdf5"
        card_border = "#a7f3d0"
        step_lvl = 4
    elif "rejected" in st_lower:
        status_bg = "#dc2626"
        card_bg = "#fef2f2"
        card_border = "#fecaca"
        step_lvl = 0
    elif "pending" in st_lower:
        status_bg = "#d97706"
        card_bg = "#fffbeb"
        card_border = "#fde68a"
        step_lvl = 2
    elif "submitted" in st_lower or "embassy" in st_lower:
        status_bg = "#0284c7"
        card_bg = "#eff6ff"
        card_border = "#bfdbfe"
        step_lvl = 3
    else:
        status_bg = "#1d4ed8"
        card_bg = "#eff6ff"
        card_border = "#bfdbfe"
        step_lvl = 1

    app_ref = esc(str(getattr(payload, "application_number", "") or "").strip() or "GWU001")

    progress_html = ""
    if step_lvl > 0:
        step_cells = []
        for idx_s, lbl in enumerate(["Received", "Pending", "Embassy", "Approved"], start=1):
            bar_col = status_bg if idx_s <= step_lvl else "#e2e8f0"
            txt_col = "#1e293b" if idx_s <= step_lvl else "#94a3b8"
            step_cells.append(
                f"<td style='width:25%;padding:0 3px;'>"
                f"<div style='height:5px;border-radius:999px;background-color:{bar_col};'></div>"
                f"<div style='margin-top:4px;text-align:center;font-size:9px;font-weight:700;color:{txt_col};'>{lbl}</div>"
                f"</td>"
            )
        progress_html = f"<table width='100%' cellpadding='0' cellspacing='0' border='0' style='width:100%;margin-top:10px;border-collapse:collapse;'><tr>{''.join(step_cells)}</tr></table>"

    if len(members) > 1:
        rows = []
        for idx, m in enumerate(members):
            m_stage = esc(str(m.get("status") or payload.new_status or "Updated"))
            m_name = esc(str(m.get("name") or "Member"))
            m_pass = esc(str(m.get("passport_number") or "—"))
            m_bg, m_fg = _status_badge_colors(m_stage)
            rows.append(
                f"<tr bgcolor='#ffffff' style='background-color:#ffffff;'>"
                f"<td bgcolor='#ffffff' style='padding:9px 6px;border-bottom:1px solid #f1f5f9;background-color:#ffffff;text-align:center;width:30px;vertical-align:top;'>"
                f"<span style='display:inline-block;width:20px;height:20px;line-height:20px;border-radius:999px;background-color:#eff6ff;color:#1d4ed8;font-size:10px;font-weight:700;'>{idx + 1}</span>"
                f"</td>"
                f"<td bgcolor='#ffffff' style='padding:9px 8px;border-bottom:1px solid #f1f5f9;background-color:#ffffff;color:#0f172a;font-size:12px;line-height:1.35;vertical-align:top;'>"
                f"<div style='font-weight:600;color:#0f172a;'>{m_name}</div>"
                f"<div style='margin-top:3px;display:inline-block;background-color:#f1f5f9;padding:1px 6px;border-radius:4px;font-family:monospace;font-size:10px;color:#475569;'>{m_pass}</div>"
                f"</td>"
                f"<td bgcolor='#ffffff' style='padding:9px 8px;border-bottom:1px solid #f1f5f9;background-color:#ffffff;text-align:right;width:34%;vertical-align:top;'>"
                f"<span style='display:inline-block;padding:3px 8px;border-radius:999px;background-color:{m_bg};color:{m_fg};font-size:10px;font-weight:700;line-height:1.25;'>{m_stage}</span>"
                f"</td>"
                f"</tr>"
            )
        member_rows_html = (
            f"<div style='margin-top:14px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background-color:#ffffff;'>"
            f"<table bgcolor='#ffffff' style='width:100%;border-collapse:collapse;background-color:#ffffff;'>"
            f"<thead><tr bgcolor='#eff6ff' style='background-color:#eff6ff;color:#1e40af;text-align:left;border-bottom:1px solid #dbeafe;'>"
            f"<th bgcolor='#eff6ff' style='padding:8px 6px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;background-color:#eff6ff;color:#1e40af;text-align:center;width:30px;'>#</th>"
            f"<th bgcolor='#eff6ff' style='padding:8px 8px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;background-color:#eff6ff;color:#1e40af;'>Applicant &amp; Passport</th>"
            f"<th bgcolor='#eff6ff' style='padding:8px 8px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;background-color:#eff6ff;color:#1e40af;text-align:right;width:34%;'>Stage</th>"
            f"</tr></thead><tbody>{''.join(rows)}</tbody></table></div>"
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <style>
    :root {{ color-scheme: light only; supported-color-schemes: light only; }}
    html, body, .light-wrap {{ background-color: #ffffff !important; color: #0f172a !important; }}
    u + .body .light-wrap {{ background-color: #ffffff !important; color: #0f172a !important; }}
  </style>
</head>
<body class="body" bgcolor="#f8fafc" style="margin:0;padding:12px;background-color:#f8fafc;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="width:100%;border-collapse:collapse;background-color:#f8fafc;">
    <tr>
      <td align="center" style="padding:8px 0;">
        <table role="presentation" class="light-wrap" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;border-collapse:separate;overflow:hidden;">
          <tr>
            <td style="height:5px;background-color:#1d4ed8;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:18px;background-color:#ffffff;color:#0f172a;text-align:left;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border-bottom:1px solid #f1f5f9;margin-bottom:14px;">
                <tr>
                  <td align="center" style="text-align:center;vertical-align:middle;padding-bottom:12px;">
                    <img src="cid:gowithus-logo" alt="GoWithUs" style="height:40px;vertical-align:middle;background-color:#ffffff;" />
                  </td>
                </tr>
              </table>
              <div style="display:inline-block;border:1px solid #bfdbfe;background-color:#eff6ff;border-radius:8px;padding:6px 12px;margin-bottom:12px;font-size:12px;font-weight:600;color:#334155;">
                Application Reference No: <strong style="font-family:monospace;color:#1d4ed8;">{app_ref}</strong>
              </div>
              <p style="margin:0 0 12px 0;font-size:13px;color:#1e293b;">
                Dear <strong style="color:#0f172a;">{esc(clean_title)}</strong>,
              </p>
              <div style="background-color:{card_bg};border:1px solid {card_border};padding:12px 14px;margin-bottom:12px;border-radius:10px;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#64748b;vertical-align:middle;">Current Status</td>
                    <td align="right" style="vertical-align:middle;">
                      <span style="display:inline-block;background-color:{status_bg};color:#ffffff;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;">{esc(payload.new_status or 'Updated')}</span>
                    </td>
                  </tr>
                </table>
                {(f"<div style='margin-top:8px;padding-top:8px;border-top:1px solid {card_border};font-size:12px;color:#334155;'><strong style='color:#0f172a;'>Remarks:</strong> {esc(getattr(payload, 'remarks', '').strip())}</div>" if (getattr(payload, 'remarks', '') or '').strip() else '')}
              </div>
              <table bgcolor="#f8fafc" style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:10px;background-color:#f8fafc;">
                <tr bgcolor="#f8fafc" style="background-color:#f8fafc;">
                  <td bgcolor="#f8fafc" style="padding:10px 12px;background-color:#f8fafc;width:50%;">
                    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#2563eb;">Destination Country</div>
                    <div style="margin-top:2px;font-size:12px;font-weight:700;color:#0f172a;">{esc(payload.country or '—')}</div>
                  </td>
                  <td bgcolor="#f8fafc" style="padding:10px 12px;background-color:#f8fafc;width:50%;">
                    <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#2563eb;">Visa Category</div>
                    <div style="margin-top:2px;font-size:12px;font-weight:700;color:#0f172a;">{esc(payload.visa_type or '—')}</div>
                  </td>
                </tr>
              </table>
              {member_rows_html}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


@app.post("/api/visa/notify-status", dependencies=[Depends(require_authenticated_user)])
def notify_visa_status(payload: VisaStatusNotifyRequest) -> Dict[str, Any]:
    recipients: List[str] = []
    cust_email = (payload.customer_email or "").strip()
    if cust_email:
        recipients.append(cust_email)
    for m in payload.group_members or []:
        em = (m.get("email") or "").strip() if isinstance(m, dict) else ""
        if em and em not in recipients:
            recipients.append(em)
    if not recipients:
        return {
            "sent": False,
            "configured": False,
            "recipient": "",
            "detail": "No customer email provided.",
        }

    preset_comment = STAGE_PRESET_COMMENTS.get(payload.new_status, "")
    stage_message = (payload.notes or "").strip() or preset_comment

    members = [m for m in (payload.group_members or []) if isinstance(m, dict)]
    if members:
        grp_title = re.sub(
            r"(?:\s+Family)+$",
            " Family",
            (payload.group_name or payload.customer_name or "Family Group").strip(),
            flags=re.IGNORECASE,
        )
        subject = (
            f"Visa Status Update: {grp_title} ({len(members)} Members) - "
            f"{payload.country or 'Visa'} ({payload.new_status})"
        )
        member_lines = [
            f"  {idx + 1}. {m.get('name') or 'Member'} | Passport: {m.get('passport_number') or '—'} | Status: {m.get('status') or payload.new_status or '—'}"
            for idx, m in enumerate(members)
        ]
        body = "\n".join([
            "Gowithus Group Visa Status Update",
            "---------------------------------",
            f"Group / Client : {grp_title}",
            f"Country        : {payload.country or '—'}",
            f"Visa Type      : {payload.visa_type or '—'}",
            f"Previous Status: {payload.old_status or '—'}",
            f"New Status     : {payload.new_status or '—'}",
            f"Issue Date     : {payload.issue_date or '—'}",
            f"Expiry Date    : {payload.expiry_date or '—'}",
            "",
            f"Members ({len(members)}):",
            *member_lines,
        ])
    else:
        subject = (
            f"Visa Status Update: {payload.customer_name or 'Customer'} - "
            f"{payload.country or 'Visa'} ({payload.new_status})"
        )
        body = "\n".join([
            "Gowithus Visa Status Update",
            "---------------------------",
            f"Customer Name  : {payload.customer_name or '—'}",
            f"Passport No.   : {payload.passport_number or '—'}",
            f"Country        : {payload.country or '—'}",
            f"Visa Type      : {payload.visa_type or '—'}",
            f"Visa Number    : {payload.visa_number or '—'}",
            f"Previous Status: {payload.old_status or '—'}",
            f"New Status     : {payload.new_status or '—'}",
            f"Issue Date     : {payload.issue_date or '—'}",
            f"Expiry Date    : {payload.expiry_date or '—'}",
        ])
    html_body = _build_visa_email_html(payload, stage_message, members)
    res = _send_smtp_email(subject, body, recipients, html_body=html_body)
    res["stage_comment"] = stage_message
    return res


def _norm_hhmm(val: str) -> str:
    s = (val or "").strip()
    if ":" not in s:
        return s
    parts = s.split(":", 1)
    if len(parts[0]) == 1 and parts[0].isdigit():
        return f"0{parts[0]}:{parts[1][:2]}"
    return f"{parts[0][:2]}:{parts[1][:2]}"


def _time_diff_label(saved_hhmm: str, live_hhmm: str) -> str:
    try:
        sh, sm = [int(x) for x in _norm_hhmm(saved_hhmm).split(":")]
        lh, lm = [int(x) for x in _norm_hhmm(live_hhmm).split(":")]
        diff = (lh * 60 + lm) - (sh * 60 + sm)
        if diff == 0:
            return ""
        sign = "+" if diff > 0 else "-"
        ad = abs(diff)
        if ad >= 60:
            h, m = divmod(ad, 60)
            return f"{sign}{h}h {m}m" if m else f"{sign}{h}h"
        return f"{sign}{ad}m"
    except Exception:
        return ""


@app.post("/api/flights/check-live", dependencies=[Depends(require_authenticated_user)])
async def check_live_flights(payload: FlightCheckRequest) -> Dict[str, Any]:
    serpapi_key = os.getenv("SERPAPI_API_KEY", "").strip()
    api_key = os.getenv("AVIATIONSTACK_API_KEY", "").strip()
    is_configured = bool(serpapi_key or api_key)
    results: List[Dict[str, Any]] = []

    today_iso = datetime.now().date().isoformat()
    ssl_ctx = ssl.create_default_context()
    async with httpx.AsyncClient(timeout=15.0, verify=ssl_ctx) as client:
        for item in payload.flights:
            flt_clean = item.flight_number.replace(" ", "").upper()
            google_query = f"{item.flight_number} {item.travel_date} flight status".strip()
            google_url = f"https://www.google.com/search?q={google_query.replace(' ', '+')}"

            target_iso = ""
            if "/" in (item.travel_date or ""):
                parts = item.travel_date.strip().split("/")
                if len(parts) == 3:
                    target_iso = f"{parts[2]}-{parts[1].zfill(2)}-{parts[0].zfill(2)}"

            if target_iso and target_iso < today_iso:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": is_configured,
                    "changed": False,
                    "status": "past_flight",
                    "message": "Previous flight date (skipped).",
                    "google_url": google_url,
                })
                continue

            if not flt_clean:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": is_configured,
                    "changed": False,
                    "status": "no_flight_number",
                    "message": "No flight number provided.",
                    "google_url": google_url,
                })
                continue

            if not is_configured:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": False,
                    "changed": False,
                    "status": "manual_check",
                    "message": "Set SERPAPI_API_KEY or AVIATIONSTACK_API_KEY in backend/.env for automatic Google sync, or use Compare Google Time.",
                    "google_url": google_url,
                })
                continue

            if serpapi_key:
                try:
                    s_resp = await client.get(
                        "https://serpapi.com/search.json",
                        params={"engine": "google", "q": google_query, "api_key": serpapi_key},
                    )
                    s_data = s_resp.json()
                    flight_res = s_data.get("flight_result") or {}
                    dates_list = flight_res.get("dates") or []

                    matched_entry = None
                    exact_date_match = True
                    for d_entry in dates_list:
                        if target_iso:
                            if d_entry.get("date") == target_iso and d_entry.get("departure_airport"):
                                matched_entry = d_entry
                                break
                        elif d_entry.get("departure_airport") and (d_entry.get("date") or "") >= today_iso:
                            matched_entry = d_entry
                            break

                    # If flight is not available on that ticket day, search on the next day (ticket_date + 1)
                    if not matched_entry and target_iso:
                        try:
                            next_day_dt = datetime.strptime(target_iso, "%Y-%m-%d").date() + timedelta(days=1)
                            next_day_iso = next_day_dt.isoformat()
                            next_day_str = next_day_dt.strftime("%d/%m/%Y")
                            for d_entry in dates_list:
                                if d_entry.get("date") == next_day_iso and d_entry.get("departure_airport"):
                                    matched_entry = d_entry
                                    exact_date_match = False
                                    break
                            if not matched_entry:
                                s_resp2 = await client.get(
                                    "https://serpapi.com/search.json",
                                    params={
                                        "engine": "google",
                                        "q": f"{item.flight_number} {next_day_str} flight status".strip(),
                                        "api_key": serpapi_key,
                                    },
                                )
                                flight_res2 = (s_resp2.json()).get("flight_result") or {}
                                dates_list2 = flight_res2.get("dates") or []
                                for d_entry in dates_list2:
                                    if d_entry.get("date") == next_day_iso and d_entry.get("departure_airport"):
                                        matched_entry = d_entry
                                        exact_date_match = False
                                        break
                                if not dates_list and dates_list2:
                                    dates_list = dates_list2
                        except ValueError:
                            pass

                    if matched_entry:
                        dep_ap = matched_entry.get("departure_airport") or {}
                        arr_ap = matched_entry.get("arrival_airport") or {}
                        meta = matched_entry.get("metadata") or {}
                        dep_iso = str(dep_ap.get("time") or dep_ap.get("scheduled_time") or "")
                        arr_iso = str(arr_ap.get("time") or arr_ap.get("scheduled_time") or "")
                        live_date = item.travel_date
                        live_dep_time = ""
                        live_arr_time = ""
                        if len(dep_iso) >= 16:
                            y, m, d = dep_iso[:10].split("-")
                            live_date = f"{d}/{m}/{y}"
                            live_dep_time = dep_iso[11:16]
                        if len(arr_iso) >= 16:
                            live_arr_time = arr_iso[11:16]

                        live_status = str(matched_entry.get("status") or meta.get("status") or "Scheduled")
                        dep_delay = int(meta.get("departure_delay") or 0)
                        dep_diff = _time_diff_label(item.departure_time, live_dep_time) if (item.departure_time and live_dep_time) else ""
                        arr_diff = _time_diff_label(item.arrival_time, live_arr_time) if (item.arrival_time and live_arr_time) else ""

                        changes = []
                        if exact_date_match and live_date and item.travel_date and live_date != item.travel_date:
                            changes.append(f"Date changed: {item.travel_date} → {live_date}")
                        if live_dep_time and item.departure_time and live_dep_time != _norm_hhmm(item.departure_time):
                            changes.append(
                                f"Departure changed: {item.departure_time} → {live_dep_time}"
                                + (f" ({dep_diff})" if dep_diff else "")
                            )
                        if live_arr_time and item.arrival_time and live_arr_time != _norm_hhmm(item.arrival_time):
                            changes.append(
                                f"Arrival changed: {item.arrival_time} → {live_arr_time}"
                                + (f" ({arr_diff})" if arr_diff else "")
                            )
                        if exact_date_match and (any(w in live_status.lower() for w in ("delay", "cancel", "divert")) or dep_delay > 0):
                            changes.append(
                                f"Status: {live_status}" + (f" ({dep_delay} min delay)" if dep_delay > 0 else "")
                            )

                        default_ok_msg = (
                            "On time (matches Google)."
                            if exact_date_match
                            else f"Matches current {item.flight_number} schedule (ref {live_date})."
                        )
                        results.append({
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "pnr": item.pnr,
                            "travel_from": item.travel_from,
                            "travel_to": item.travel_to,
                            "configured": True,
                            "source": "google",
                            "exact_date_match": exact_date_match,
                            "changed": len(changes) > 0,
                            "status": live_status.lower(),
                            "live_date": live_date,
                            "live_departure_time": live_dep_time,
                            "live_arrival_time": live_arr_time,
                            "time_diff_label": dep_diff or arr_diff,
                            "message": " • ".join(changes) if changes else default_ok_msg,
                            "google_url": google_url,
                        })
                        continue

                    if dates_list and target_iso:
                        results.append({
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "configured": True,
                            "source": "google",
                            "changed": False,
                            "status": "not_found",
                            "message": "Live schedule opens within 48–72h of departure.",
                            "google_url": google_url,
                        })
                        continue
                except Exception as exc:
                    logger.warning("SerpApi flight check error: %s", type(exc).__name__)
                    if not api_key:
                        results.append({
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "configured": True,
                            "changed": False,
                            "status": "error",
                            "message": "Google sync unavailable; check on Google.",
                            "google_url": google_url,
                        })
                        continue

            if not api_key:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": True,
                    "changed": False,
                    "status": "not_found",
                    "message": "No live flight box returned on Google yet.",
                    "google_url": google_url,
                })
                continue

            try:
                resp = await client.get(
                    "http://api.aviationstack.com/v1/flights",
                    params={"access_key": api_key, "flight_iata": flt_clean, "limit": 1},
                )
                data = resp.json()
                flight_row = (data.get("data") or [None])[0]
                if not flight_row:
                    results.append({
                        "id": item.id,
                        "flight_number": item.flight_number,
                        "configured": True,
                        "changed": False,
                        "status": "not_found",
                        "message": "No live schedule returned yet for this flight.",
                        "google_url": google_url,
                    })
                    continue

                dep_info = flight_row.get("departure") or {}
                arr_info = flight_row.get("arrival") or {}
                live_status = (flight_row.get("flight_status") or "").lower()
                live_dep_iso = dep_info.get("estimated") or dep_info.get("scheduled") or ""
                live_arr_iso = arr_info.get("estimated") or arr_info.get("scheduled") or ""

                live_date = ""
                live_dep_time = ""
                live_arr_time = ""
                live_iso_date = live_dep_iso[:10] if len(live_dep_iso) >= 10 else ""
                allowed_dates = set()
                if target_iso:
                    allowed_dates.add(target_iso)
                    try:
                        allowed_dates.add(
                            (datetime.strptime(target_iso, "%Y-%m-%d").date() + timedelta(days=1)).isoformat()
                        )
                    except ValueError:
                        pass
                if (live_iso_date and live_iso_date < today_iso) or (
                    allowed_dates and live_iso_date and live_iso_date not in allowed_dates
                ):
                    results.append({
                        "id": item.id,
                        "flight_number": item.flight_number,
                        "configured": True,
                        "changed": False,
                        "status": "not_found",
                        "message": "Live schedule opens within 48–72h of departure.",
                        "google_url": google_url,
                    })
                    continue
                if len(live_dep_iso) >= 16:
                    y, m, d = live_dep_iso[:10].split("-")
                    live_date = f"{d}/{m}/{y}"
                    live_dep_time = live_dep_iso[11:16]
                if len(live_arr_iso) >= 16:
                    live_arr_time = live_arr_iso[11:16]

                changes = []
                if live_date and item.travel_date and live_date != item.travel_date:
                    changes.append(f"Date changed: {item.travel_date} → {live_date}")
                if live_dep_time and item.departure_time and live_dep_time != item.departure_time:
                    changes.append(f"Departure changed: {item.departure_time} → {live_dep_time}")
                if live_arr_time and item.arrival_time and live_arr_time != item.arrival_time:
                    changes.append(f"Arrival changed: {item.arrival_time} → {live_arr_time}")
                if live_status in ("cancelled", "diverted") or (dep_info.get("delay") or 0) > 0:
                    delay_min = dep_info.get("delay")
                    changes.append(
                        f"Status: {live_status.title()}" + (f" ({delay_min} min delay)" if delay_min else "")
                    )

                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": True,
                    "changed": len(changes) > 0,
                    "status": live_status or "checked",
                    "live_date": live_date,
                    "live_departure_time": live_dep_time,
                    "live_arrival_time": live_arr_time,
                    "message": " • ".join(changes) if changes else "On time (matches saved schedule).",
                    "google_url": google_url,
                })
            except Exception as exc:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": True,
                    "changed": False,
                    "status": "error",
                    "message": f"Live check error: {type(exc).__name__}",
                    "google_url": google_url,
                })

    return {"results": results}


@app.post("/api/flights/send-alert", dependencies=[Depends(require_authenticated_user)])
def send_flight_change_alert(payload: FlightAlertRequest) -> Dict[str, Any]:
    recipients: List[str] = []
    if (payload.customer_email or "").strip():
        recipients.append(payload.customer_email.strip())
    alert_fallback = os.getenv("ALERT_EMAIL", "").strip() or os.getenv("SMTP_USER", "").strip()
    if alert_fallback and alert_fallback not in recipients:
        recipients.append(alert_fallback)

    if not recipients:
        return {
            "sent": False,
            "configured": False,
            "recipient": "",
            "detail": "No recipient email available (set customer email or ALERT_EMAIL / SMTP_USER).",
        }

    route = (
        f"{payload.travel_from} -> {payload.travel_to}"
        if payload.travel_from or payload.travel_to
        else "—"
    )
    subject = (
        f"URGENT Flight Timing Change: {payload.flight_number or 'Flight'} - "
        f"{payload.passenger_name or 'Passenger'}"
    )
    body = "\n".join([
        "Gowithus Holiday's — Immediate Flight Schedule Change Alert",
        "----------------------------------------------------------",
        f"Passenger      : {payload.passenger_name or '—'}",
        f"Flight Number  : {payload.flight_number or '—'}",
        f"PNR            : {payload.pnr or '—'}",
        f"Route          : {route}",
        f"Change Details : {payload.change_summary or 'Schedule changed'}",
        "",
        f"Saved Schedule : {payload.saved_date or '—'} | Dep {payload.saved_departure_time or '—'} | Arr {payload.saved_arrival_time or '—'}",
        f"Live Schedule  : {payload.live_date or payload.saved_date or '—'} | Dep {payload.live_departure_time or '—'} | Arr {payload.live_arrival_time or '—'}",
        "",
        f"Verify on Google: {payload.google_url or '—'}",
    ])
    return _send_smtp_email(subject, body, recipients)


frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
frontend_index = frontend_dist / "index.html"


@app.get("/", include_in_schema=False, response_class=HTMLResponse)
def serve_frontend() -> HTMLResponse:
    if not frontend_index.is_file():
        raise HTTPException(status_code=503, detail="Frontend build is not available.")

    config = json.dumps({
        "supabaseUrl": os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL,
        "supabasePublishableKey": os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip() or DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    }).replace("</", "<\\/")
    page = frontend_index.read_text(encoding="utf-8")
    bootstrap = f"<script>window.__GOWITHUS_CONFIG__={config};</script>"
    return HTMLResponse(page.replace("</head>", f"{bootstrap}</head>", 1))


if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")
