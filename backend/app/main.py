"""FastAPI backend for Gowithus Passport Data Retrieving Tool."""

import asyncio
import base64
from datetime import datetime, timedelta
from email.message import EmailMessage
import gc
import hashlib
import hmac
import html
import json
import logging
import os
from pathlib import Path
import re
import smtplib
import ssl
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response, StreamingResponse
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

_AUTH_RATE_BUCKETS: Dict[str, List[float]] = {}
_RATE_LIMIT_PATHS = {
    "/api/auth/register-send-otp",
    "/api/auth/register-verify-otp",
    "/api/auth/register-pending",
    "/api/auth/forgot-password-otp",
    "/api/auth/reset-password-otp",
    "/api/auth/send-password-otp",
    "/api/auth/verify-password-otp",
}


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    import time

    if request.method == "POST" and request.url.path in _RATE_LIMIT_PATHS:
        fwd = str(request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        client_ip = fwd or (request.client.host if request.client else "unknown")
        now = time.time()
        window_start = now - 300.0
        bucket = [t for t in _AUTH_RATE_BUCKETS.get(client_ip, []) if t >= window_start]
        if len(bucket) >= 12:
            return Response(
                content=json.dumps({"detail": "Too many authentication attempts. Please wait a few minutes and try again."}),
                status_code=429,
                media_type="application/json",
            )
        bucket.append(now)
        _AUTH_RATE_BUCKETS[client_ip] = bucket

    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


def _validate_upload_magic_bytes(file_bytes: bytes, filename: str) -> None:
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()
    if ext and ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '.{ext}'. Supported: PDF, JPG, PNG, WEBP, TIFF, BMP, GIF, HEIC.",
        )
    head = file_bytes[:16]
    is_pdf = head.startswith(b"%PDF-")
    is_png = head.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpg = head.startswith(b"\xff\xd8\xff")
    is_webp = len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    is_gif = head.startswith((b"GIF87a", b"GIF89a"))
    is_bmp = head.startswith(b"BM")
    is_tiff = head.startswith((b"II*\x00", b"MM\x00*"))
    is_heic = len(head) >= 12 and head[4:8] == b"ftyp"
    if not (is_pdf or is_png or is_jpg or is_webp or is_gif or is_bmp or is_tiff or is_heic):
        raise HTTPException(
            status_code=400,
            detail="Invalid or potentially unsafe file content. Only genuine PDF and image files are accepted.",
        )

DEFAULT_SUPABASE_URL = "https://veyiistgxpjwbjgxgyzg.supabase.co"
DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Brh4gAMMD6imhBYvG8YwXw_wZRWMPal"


def _get_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    return ctx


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

    last_exc: Optional[Exception] = None
    response = None
    for _attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=12.0, verify=_get_ssl_context()) as client:
                response = await client.get(
                    f"{supabase_url}/auth/v1/user",
                    headers={
                        "apikey": supabase_key,
                        "Authorization": f"Bearer {access_token}",
                    },
                )
            break
        except httpx.HTTPError as exc:
            last_exc = exc
    if response is None:
        logger.warning("Supabase authentication request failed (%s)", type(last_exc).__name__)
        raise HTTPException(status_code=503, detail="Authentication service is unavailable.") from last_exc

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


class AdminCreateUserRequest(BaseModel):
    email: str
    password: str
    given_name: str = ""
    surname: str = ""
    full_name: str = ""
    contact_no: str = ""
    role: str = "staff"
    modules: List[str] = []


class AdminDeleteUserRequest(BaseModel):
    email: str


class AdminUpdateUserRequest(BaseModel):
    old_email: str
    email: str
    given_name: str = ""
    surname: str = ""
    full_name: str = ""
    contact_no: str = ""
    role: str = "staff"
    modules: List[str] = []
    approved: bool = True
    smtp_password: str = ""
    password: str = ""


class VerifyOtpPasswordRequest(BaseModel):
    otp: str
    new_password: str


class ForgotPasswordOtpRequest(BaseModel):
    email: str


class ResetPasswordOtpRequest(BaseModel):
    email: str
    otp: str
    new_password: str


class RegisterPendingRequest(BaseModel):
    email: str
    password: str
    given_name: str = ""
    surname: str = ""
    full_name: str = ""
    contact_no: str = ""


class RegisterVerifyOtpRequest(BaseModel):
    email: str
    otp: str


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
    _validate_upload_magic_bytes(file_bytes, filename)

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


SUPER_ADMIN_EMAILS = {"info@gowithus.in", "kishorekumar.78k@gmail.com"}


@app.get("/api/admin/list-users")
async def admin_list_users(
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_role = str((caller.get("user_metadata") or {}).get("role") or "").strip()
    is_admin = caller_email in SUPER_ADMIN_EMAILS or caller_role == "super_admin"

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        return {"users": [], "synced": False}

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if resp.status_code != 200:
            return {"users": [], "synced": False}
        raw_users = (resp.json() or {}).get("users") or []

    out: List[Dict[str, Any]] = []
    for u in raw_users:
        em = str(u.get("email") or "").strip().lower()
        if not em:
            continue
        if not is_admin and em != caller_email:
            continue
        meta = u.get("user_metadata") or {}
        role = "super_admin" if (em in SUPER_ADMIN_EMAILS or meta.get("role") == "super_admin") else "staff"
        out.append({
            "email": em,
            "given_name": str(meta.get("given_name") or "").strip(),
            "surname": str(meta.get("surname") or "").strip(),
            "full_name": str(meta.get("full_name") or meta.get("name") or em).strip(),
            "contact_no": str(meta.get("contact_no") or "").strip(),
            "role": role,
            "modules": meta.get("modules") if isinstance(meta.get("modules"), list) else None,
            "approved": meta.get("approved") is not False,
            "updated_at": u.get("updated_at") or u.get("created_at") or "",
        })
    return {"users": out, "synced": True}


@app.post("/api/admin/create-user")
async def admin_create_user(
    payload: AdminCreateUserRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_role = str((caller.get("user_metadata") or {}).get("role") or "").strip()
    if caller_email not in SUPER_ADMIN_EMAILS and caller_role != "super_admin":
        raise HTTPException(status_code=403, detail="Only Super Admin can create confirmed team users.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(
            status_code=501,
            detail="SUPABASE_SERVICE_ROLE_KEY not configured in backend/.env.",
        )

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    clean_email = payload.email.strip().lower()
    auto_smtp = _detect_smtp_for_email(clean_email)
    user_meta = {
        "user_name": clean_email,
        "given_name": payload.given_name.strip(),
        "surname": payload.surname.strip(),
        "full_name": payload.full_name.strip() or clean_email,
        "contact_no": payload.contact_no.strip(),
        "role": "super_admin" if payload.role == "super_admin" else "staff",
        "modules": payload.modules,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": clean_email,
            "password": payload.password,
        },
    }
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.post(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            json={
                "email": payload.email.strip().lower(),
                "password": payload.password,
                "email_confirm": True,
                "user_metadata": user_meta,
            },
        )
        if resp.status_code in (200, 201):
            return {"user": resp.json(), "auto_confirmed": True}
        err_body = resp.json() if resp.content else {}
        raise HTTPException(
            status_code=resp.status_code,
            detail=err_body.get("msg") or err_body.get("message") or "Failed to create confirmed user.",
        )


_PENDING_REG_OTPS: Dict[str, Dict[str, Any]] = {}
_NOTIFICATION_SUBSCRIBERS: List[asyncio.Queue] = []


async def _broadcast_notification_event(event: Dict[str, Any]) -> None:
    if not _NOTIFICATION_SUBSCRIBERS:
        return
    data = json.dumps(event)
    for q in list(_NOTIFICATION_SUBSCRIBERS):
        try:
            q.put_nowait(data)
        except Exception:
            pass


@app.get("/api/notifications/stream")
async def notifications_stream(request: Request):
    q: asyncio.Queue = asyncio.Queue(maxsize=50)
    _NOTIFICATION_SUBSCRIBERS.append(q)

    async def event_generator():
        try:
            yield "event: connected\ndata: {}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    payload = await asyncio.wait_for(q.get(), timeout=25.0)
                    yield f"data: {payload}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            if q in _NOTIFICATION_SUBSCRIBERS:
                _NOTIFICATION_SUBSCRIBERS.remove(q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/notifications/broadcast")
async def notifications_broadcast(
    payload: Dict[str, Any],
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    await _broadcast_notification_event({
        "type": str(payload.get("type") or "refresh"),
        "by": str(caller.get("email") or ""),
    })
    return {"broadcast": True}


@app.get("/api/auth/approval-status")
async def check_approval_status(email: str = "") -> Dict[str, Any]:
    clean_email = str(email or "").strip().lower()
    if not clean_email or "@" not in clean_email:
        return {"status": "unknown"}
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        return {"status": "unknown"}
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    async with httpx.AsyncClient(timeout=10.0, verify=_get_ssl_context()) as client:
        resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if resp.status_code != 200:
            return {"status": "unknown"}
        users_list = (resp.json() or {}).get("users") or []
    for u in users_list:
        if str(u.get("email") or "").strip().lower() == clean_email:
            meta = u.get("user_metadata") or {}
            return {"status": "pending" if meta.get("approved") is False else "approved"}
    return {"status": "rejected"}


@app.post("/api/auth/register-send-otp")
async def register_send_otp(payload: RegisterPendingRequest) -> Dict[str, Any]:
    import secrets
    import time

    clean_email = str(payload.email or "").strip().lower()
    clean_given = str(payload.given_name or "").strip()
    clean_surname = str(payload.surname or "").strip()
    clean_contact = str(payload.contact_no or "").strip()
    if not clean_given or not clean_surname or not clean_contact:
        raise HTTPException(status_code=400, detail="First name, Last name, Email, and Mobile number are all required.")
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(payload.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        list_resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if list_resp.status_code == 200:
            users_list = (list_resp.json() or {}).get("users") or []
            if any(str(u.get("email") or "").strip().lower() == clean_email for u in users_list):
                raise HTTPException(status_code=400, detail="This email is already registered.")

    otp = f"{secrets.randbelow(900000) + 100000}"
    full_name = (
        payload.full_name.strip()
        or f"{payload.given_name.strip()} {payload.surname.strip()}".strip()
        or clean_email
    )
    auto_smtp = _detect_smtp_for_email(clean_email)
    _PENDING_REG_OTPS[clean_email] = {
        "otp": otp,
        "expires_at": time.time() + 600,
        "email": clean_email,
        "password": payload.password,
        "given_name": payload.given_name.strip(),
        "surname": payload.surname.strip(),
        "full_name": full_name,
        "contact_no": payload.contact_no.strip(),
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": clean_email,
            "password": payload.password,
        },
        "smtp_verified": False,
    }
    subject = "Your Registration Code - Go With Us Holidays"
    body, html_body = _build_otp_email(otp, "account registration")
    res = _send_smtp_email(
        subject,
        body,
        [clean_email],
        cc=[],
        html_body=html_body,
        include_default_cc=False,
        from_email=clean_email,
        from_name=full_name,
        smtp_override=_PENDING_REG_OTPS[clean_email]["smtp"],
    )
    if not res.get("sent"):
        raise HTTPException(status_code=500, detail=res.get("detail") or "Failed to send OTP email.")
    is_verified = res.get("via") == clean_email
    _PENDING_REG_OTPS[clean_email]["smtp_verified"] = is_verified
    return {
        "sent": True,
        "email": clean_email,
        "smtp_host": auto_smtp["host"],
        "smtp_port": auto_smtp["port"],
        "smtp_verified": is_verified,
    }


def _approval_secret() -> str:
    return (
        os.getenv("APPROVAL_SIGNING_SECRET", "").strip()
        or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        or "gowithus-approval-fallback"
    )


def _sign_approval_token(user_id: str, email: str, action: str, ttl_seconds: int = 7 * 86400) -> str:
    import time

    exp = int(time.time()) + ttl_seconds
    payload_str = json.dumps({"uid": user_id, "email": email, "act": action, "exp": exp}, separators=(",", ":"))
    b64 = base64.urlsafe_b64encode(payload_str.encode("utf-8")).decode("ascii").rstrip("=")
    sig = hmac.new(_approval_secret().encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_approval_token(token: str) -> Optional[Dict[str, Any]]:
    import time

    if not token or "." not in token:
        return None
    b64, sig = token.split(".", 1)
    expected = hmac.new(_approval_secret().encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    padded = b64 + "=" * (-len(b64) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if time.time() > float(data.get("exp") or 0):
        return None
    return data


def _build_admin_approval_email(
    full_name: str,
    email: str,
    contact_no: str,
    approve_url: str,
    deny_url: str,
) -> Tuple[str, str]:
    safe_name = html.escape(full_name or email)
    safe_email = html.escape(email)
    safe_mobile = html.escape(contact_no or "Not provided")
    safe_approve = html.escape(approve_url, quote=True)
    safe_deny = html.escape(deny_url, quote=True)

    plain = (
        f"New User Registration Pending Approval\n\n"
        f"Name: {full_name or email}\n"
        f"Email: {email}\n"
        f"Mobile: {contact_no or 'Not provided'}\n\n"
        f"Approve: {approve_url}\n"
        f"Deny: {deny_url}\n"
    )
    html_body = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;background:#f4f7fb;padding:24px;color:#0f172a;">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="background:#2474e5;color:#ffffff;padding:16px 24px;">
          <h2 style="margin:0;font-size:17px;">New Registration Request — Admin Approval</h2>
        </div>
        <div style="padding:22px 24px;">
          <p style="margin:0 0 14px;font-size:14px;color:#334155;">
            A new staff user has verified their email OTP and is waiting for your approval:
          </p>
          <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:13px;">
            <tr>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;width:120px;">Full Name</td>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;">{safe_name}</td>
            </tr>
            <tr>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Email</td>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;">{safe_email}</td>
            </tr>
            <tr>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Mobile</td>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;">{safe_mobile}</td>
            </tr>
            <tr>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;">Role</td>
              <td style="padding:8px 10px;border:1px solid #e2e8f0;">Staff (Pending Approval)</td>
            </tr>
          </table>
          <div style="text-align:center;margin:20px 0 8px;">
            <a href="{safe_approve}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:13px;padding:11px 24px;border-radius:8px;margin-right:10px;">
              Approve User
            </a>
            <a href="{safe_deny}" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;font-weight:bold;font-size:13px;padding:11px 24px;border-radius:8px;">
              Deny Request
            </a>
          </div>
        </div>
      </div>
    </div>
    """
    return plain, html_body


@app.get("/api/auth/admin-approval", response_class=HTMLResponse)
async def handle_admin_approval_page(token: str = "") -> HTMLResponse:
    data = _verify_approval_token(token)
    if not data:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
            "<h2 style='color:#dc2626;'>Invalid or Expired Approval Link</h2>"
            "<p>Please approve or reject this user from the dashboard Notifications or User Details section.</p></body></html>",
            status_code=400,
        )

    user_id = str(data.get("uid") or "").strip()
    email = str(data.get("email") or "").strip().lower()
    action = str(data.get("act") or "").strip().lower()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key or not user_id or action not in ("approve", "deny"):
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
            "<h2 style='color:#dc2626;'>Configuration Error</h2></body></html>",
            status_code=500,
        )

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        user_resp = await client.get(f"{supabase_url}/auth/v1/admin/users/{user_id}", headers=headers)
        if user_resp.status_code != 200:
            return HTMLResponse(
                "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
                "<h2>User Not Found</h2><p>This registration may have already been processed or removed.</p></body></html>",
                status_code=404,
            )
        u_obj = user_resp.json() or {}
        meta = u_obj.get("user_metadata") or {}
        full_name = str(meta.get("full_name") or email)
        contact_no = str(meta.get("contact_no") or "")

    is_approve = action == "approve"
    btn_color = "#16a34a" if is_approve else "#dc2626"
    btn_label = "Confirm Approve" if is_approve else "Confirm Reject & Remove"
    heading = "Confirm Account Approval" if is_approve else "Confirm Account Rejection"
    return HTMLResponse(
        f"<html><body style='font-family:sans-serif;background:#f4f7fb;padding:40px;text-align:center;'>"
        f"<div style='max-width:460px;margin:0 auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e2e8f0;'>"
        f"<h2 style='color:{btn_color};margin-top:0;'>{heading}</h2>"
        f"<p style='color:#334155;font-size:14px;'><strong>{html.escape(full_name)}</strong><br/>"
        f"{html.escape(email)}{(' • ' + html.escape(contact_no)) if contact_no else ''}</p>"
        f"<form method='POST' action='/api/auth/admin-approval' style='margin-top:20px;'>"
        f"<input type='hidden' name='token' value='{html.escape(token)}' />"
        f"<button type='submit' style='background:{btn_color};color:#fff;border:none;padding:12px 22px;border-radius:8px;font-weight:700;font-size:14px;cursor:pointer;'>{btn_label}</button>"
        f"</form></div></body></html>"
    )


@app.post("/api/auth/admin-approval", response_class=HTMLResponse)
async def handle_admin_approval_submit(request: Request) -> HTMLResponse:
    form = await request.form()
    token = str(form.get("token") or "")
    data = _verify_approval_token(token)
    if not data:
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
            "<h2 style='color:#dc2626;'>Invalid or Expired Approval Link</h2>"
            "<p>Please approve or reject this user from the dashboard Notifications or User Details section.</p></body></html>",
            status_code=400,
        )

    user_id = str(data.get("uid") or "").strip()
    email = str(data.get("email") or "").strip().lower()
    action = str(data.get("act") or "").strip().lower()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key or not user_id or action not in ("approve", "deny"):
        return HTMLResponse(
            "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
            "<h2 style='color:#dc2626;'>Configuration Error</h2></body></html>",
            status_code=500,
        )

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        user_resp = await client.get(f"{supabase_url}/auth/v1/admin/users/{user_id}", headers=headers)
        if user_resp.status_code != 200:
            return HTMLResponse(
                "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
                "<h2>User Not Found</h2><p>This registration may have already been processed or removed.</p></body></html>",
                status_code=404,
            )
        u_obj = user_resp.json() or {}
        meta = u_obj.get("user_metadata") or {}
        full_name = str(meta.get("full_name") or email)

        if action == "approve":
            next_meta = {**meta, "approved": True}
            upd = await client.put(
                f"{supabase_url}/auth/v1/admin/users/{user_id}",
                headers=headers,
                json={"user_metadata": next_meta},
            )
            if upd.status_code not in (200, 204):
                return HTMLResponse(
                    "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
                    "<h2 style='color:#dc2626;'>Failed to Approve User</h2></body></html>",
                    status_code=502,
                )
            return HTMLResponse(
                f"<html><body style='font-family:sans-serif;background:#f4f7fb;padding:40px;text-align:center;'>"
                f"<div style='max-width:440px;margin:0 auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e2e8f0;'>"
                f"<h2 style='color:#16a34a;margin-top:0;'>User Approved</h2>"
                f"<p style='color:#334155;'><strong>{html.escape(full_name)}</strong> ({html.escape(email)}) now has access to the dashboard.</p>"
                f"</div></body></html>"
            )

        del_resp = await client.delete(f"{supabase_url}/auth/v1/admin/users/{user_id}", headers=headers)
        if del_resp.status_code not in (200, 204):
            return HTMLResponse(
                "<html><body style='font-family:sans-serif;padding:40px;text-align:center;'>"
                "<h2 style='color:#dc2626;'>Failed to Reject Request</h2></body></html>",
                status_code=502,
            )
        return HTMLResponse(
            f"<html><body style='font-family:sans-serif;background:#f4f7fb;padding:40px;text-align:center;'>"
            f"<div style='max-width:440px;margin:0 auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e2e8f0;'>"
            f"<h2 style='color:#dc2626;margin-top:0;'>Registration Rejected</h2>"
            f"<p style='color:#334155;'>The registration request for <strong>{html.escape(full_name)}</strong> ({html.escape(email)}) has been rejected and removed.</p>"
            f"</div></body></html>"
        )


@app.post("/api/auth/register-verify-otp")
async def register_verify_otp(payload: RegisterVerifyOtpRequest, request: Request) -> Dict[str, Any]:
    import time

    clean_email = str(payload.email or "").strip().lower()
    record = _PENDING_REG_OTPS.get(clean_email)
    if not record or time.time() > float(record.get("expires_at") or 0):
        raise HTTPException(status_code=400, detail="OTP expired or not requested. Please request a new OTP.")
    if payload.otp.strip() != record.get("otp"):
        raise HTTPException(status_code=400, detail="Invalid OTP code.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    auto_smtp = _detect_smtp_for_email(clean_email)
    user_meta = {
        "user_name": clean_email,
        "given_name": record["given_name"],
        "surname": record["surname"],
        "full_name": record["full_name"],
        "contact_no": record["contact_no"],
        "role": "staff",
        "approved": False,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": clean_email,
            "password": record["password"],
        },
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.post(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            json={
                "email": clean_email,
                "password": record["password"],
                "email_confirm": True,
                "user_metadata": user_meta,
            },
        )
        if resp.status_code in (200, 201):
            smtp_verified = bool(record.get("smtp_verified"))
            _PENDING_REG_OTPS.pop(clean_email, None)
            await _broadcast_notification_event({
                "type": "pending_user",
                "email": clean_email,
                "full_name": record["full_name"],
            })

            return {
                "created": True,
                "approved": False,
                "email": clean_email,
                "smtp_host": auto_smtp["host"],
                "smtp_port": auto_smtp["port"],
                "smtp_verified": smtp_verified,
            }
        err_body = resp.json() if resp.content else {}
        err_msg = err_body.get("msg") or err_body.get("message") or "Registration failed."
        raise HTTPException(status_code=resp.status_code, detail=err_msg)


@app.post("/api/auth/register-pending")
async def register_pending_user_endpoint(payload: RegisterPendingRequest) -> Dict[str, Any]:
    clean_email = str(payload.email or "").strip().lower()
    clean_given = str(payload.given_name or "").strip()
    clean_surname = str(payload.surname or "").strip()
    clean_contact = str(payload.contact_no or "").strip()
    if not clean_given or not clean_surname or not clean_contact:
        raise HTTPException(status_code=400, detail="First name, Last name, Email, and Mobile number are all required.")
    if not clean_email or "@" not in clean_email:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    if len(payload.password or "") < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    full_name = (
        payload.full_name.strip()
        or f"{payload.given_name.strip()} {payload.surname.strip()}".strip()
        or clean_email
    )
    auto_smtp = _detect_smtp_for_email(clean_email)
    user_meta = {
        "user_name": clean_email,
        "given_name": payload.given_name.strip(),
        "surname": payload.surname.strip(),
        "full_name": full_name,
        "contact_no": payload.contact_no.strip(),
        "role": "staff",
        "approved": False,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": clean_email,
            "password": payload.password,
        },
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.post(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            json={
                "email": clean_email,
                "password": payload.password,
                "email_confirm": True,
                "user_metadata": user_meta,
            },
        )
        if resp.status_code in (200, 201):
            return {"registered": True, "email": clean_email}
        err_body = resp.json() if resp.content else {}
        err_msg = err_body.get("msg") or err_body.get("message") or "Registration failed."
        if "already" in str(err_msg).lower():
            raise HTTPException(status_code=400, detail="This email is already registered.")
        raise HTTPException(status_code=resp.status_code, detail=err_msg)


@app.post("/api/admin/delete-user")
async def admin_delete_user(
    payload: AdminDeleteUserRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_role = str((caller.get("user_metadata") or {}).get("role") or "").strip()
    if caller_email not in SUPER_ADMIN_EMAILS and caller_role != "super_admin":
        raise HTTPException(status_code=403, detail="Only Super Admin can delete team users.")

    target_email = payload.email.strip().lower()
    if not target_email or target_email == "info@gowithus.in" or target_email == caller_email:
        raise HTTPException(status_code=400, detail="Cannot delete root admin or active signed-in account.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        return {"deleted_auth": False, "detail": "SUPABASE_SERVICE_ROLE_KEY not configured."}

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        list_resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if list_resp.status_code == 200:
            users_list = (list_resp.json() or {}).get("users") or []
            matched = next(
                (u for u in users_list if str(u.get("email") or "").strip().lower() == target_email),
                None,
            )
            if matched and matched.get("id"):
                del_resp = await client.delete(
                    f"{supabase_url}/auth/v1/admin/users/{matched['id']}",
                    headers=headers,
                )
                return {"deleted_auth": del_resp.status_code in (200, 204)}
    return {"deleted_auth": False}


@app.post("/api/admin/update-user")
async def admin_update_user(
    payload: AdminUpdateUserRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_role = str((caller.get("user_metadata") or {}).get("role") or "").strip()
    is_admin = caller_email in SUPER_ADMIN_EMAILS or caller_role == "super_admin"
    old_em = payload.old_email.strip().lower()
    new_em = payload.email.strip().lower()
    # Allow Super Admin to update any user, or a user to update their own Name/Mobile/Email
    if not is_admin and caller_email != old_em:
        raise HTTPException(status_code=403, detail="Only Super Admin can update other user accounts.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        return {"updated_auth": False, "detail": "SUPABASE_SERVICE_ROLE_KEY not configured."}

    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        list_resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if list_resp.status_code == 200:
            users_list = (list_resp.json() or {}).get("users") or []
            matched = next(
                (u for u in users_list if str(u.get("email") or "").strip().lower() == old_em),
                None,
            )
            if matched and matched.get("id"):
                existing_meta = matched.get("user_metadata") or {}
                existing_smtp = existing_meta.get("smtp") if isinstance(existing_meta.get("smtp"), dict) else {}
                auto_smtp = _detect_smtp_for_email(new_em)
                next_smtp = {
                    "host": auto_smtp["host"],
                    "port": auto_smtp["port"],
                    "user": new_em,
                    "password": payload.smtp_password.strip() or str(existing_smtp.get("password") or ""),
                }
                next_meta = {
                    **existing_meta,
                    "user_name": new_em,
                    "given_name": payload.given_name.strip(),
                    "surname": payload.surname.strip(),
                    "full_name": payload.full_name.strip() or new_em,
                    "contact_no": payload.contact_no.strip(),
                    "smtp": next_smtp,
                }
                if is_admin:
                    next_meta["role"] = "super_admin" if payload.role == "super_admin" else "staff"
                    next_meta["modules"] = payload.modules
                    next_meta["approved"] = bool(payload.approved)
                body_data: Dict[str, Any] = {
                    "email_confirm": True,
                    "user_metadata": next_meta,
                }
                if is_admin and payload.password and len(payload.password.strip()) >= 6:
                    body_data["password"] = payload.password.strip()
                if new_em and new_em != old_em:
                    body_data["email"] = new_em
                upd_resp = await client.put(
                    f"{supabase_url}/auth/v1/admin/users/{matched['id']}",
                    headers=headers,
                    json=body_data,
                )
                return {"updated_auth": upd_resp.status_code == 200}
    return {"updated_auth": False}


_PASSWORD_OTPS: Dict[str, Dict[str, Any]] = {}


def _build_otp_email(otp: str, purpose: str = "password reset") -> Tuple[str, str]:
    text_body = (
        f"Hello,\n\n"
        f"Your 6-digit verification code for {purpose} on Go With Us Holidays is: {otp}\n\n"
        "This code is valid for 10 minutes. Please enter it on the website to continue.\n"
        "If you did not request this, you can safely ignore this message.\n\n"
        "Regards,\n"
        "Go With Us Holidays"
    )
    html_body = f"""<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;border-bottom:1px solid #f1f5f9;">
        <strong style="font-size:16px;color:#0f172a;">Go With Us Holidays</strong>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#334155;">Hello,</p>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
          Use the verification code below to complete your {html.escape(purpose)}:
        </p>
        <div style="margin:0 0 18px;padding:14px 18px;background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;text-align:center;">
          <span style="font-size:26px;font-weight:700;letter-spacing:6px;color:#1d4ed8;">{html.escape(otp)}</span>
        </div>
        <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#64748b;">
          This code expires in 10 minutes. If you did not request this, please ignore this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>"""
    return text_body, html_body


@app.post("/api/auth/send-password-otp")
def send_password_otp(caller: Dict[str, Any] = Depends(require_authenticated_user)) -> Dict[str, Any]:
    import secrets
    import time

    email = str(caller.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="User email not found.")

    otp = f"{secrets.randbelow(900000) + 100000}"
    _PASSWORD_OTPS[email] = {
        "otp": otp,
        "expires_at": time.time() + 600,
    }
    subject = "Your Verification Code - Go With Us Holidays"
    body, html_body = _build_otp_email(otp, "password change")
    res = _send_smtp_email(
        subject,
        body,
        [email],
        cc=[],
        html_body=html_body,
        include_default_cc=False,
    )
    if not res.get("sent"):
        raise HTTPException(status_code=500, detail=res.get("detail") or "Failed to send OTP email.")
    return {"sent": True, "email": email}


@app.post("/api/auth/forgot-password-otp")
async def forgot_password_otp(payload: ForgotPasswordOtpRequest) -> Dict[str, Any]:
    import secrets
    import time

    email = str(payload.email or "").strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")
    if not re.fullmatch(r"[0-9a-fA-F-]{36}", caller_id):
        raise HTTPException(status_code=400, detail="Invalid user identifier.")
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    matched = None
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        list_resp = await client.get(
            f"{supabase_url}/auth/v1/admin/users",
            headers=headers,
            params={"per_page": 1000},
        )
        if list_resp.status_code == 200:
            users_list = (list_resp.json() or {}).get("users") or []
            matched = next(
                (u for u in users_list if str(u.get("email") or "").strip().lower() == email),
                None,
            )
    if not matched or not matched.get("id"):
        raise HTTPException(status_code=404, detail="No account found with this email address.")

    otp = f"{secrets.randbelow(900000) + 100000}"
    _PASSWORD_OTPS[email] = {
        "otp": otp,
        "user_id": matched["id"],
        "user_metadata": matched.get("user_metadata") or {},
        "expires_at": time.time() + 600,
    }
    subject = "Your Password Reset Code - Go With Us Holidays"
    body, html_body = _build_otp_email(otp, "password reset")
    res = _send_smtp_email(
        subject,
        body,
        [email],
        cc=[],
        html_body=html_body,
        include_default_cc=False,
    )
    if not res.get("sent"):
        raise HTTPException(status_code=500, detail=res.get("detail") or "Failed to send OTP email.")
    return {"sent": True, "email": email}


@app.post("/api/auth/reset-password-otp")
async def reset_password_otp(payload: ResetPasswordOtpRequest) -> Dict[str, Any]:
    import time

    email = str(payload.email or "").strip().lower()
    record = _PASSWORD_OTPS.get(email)
    if not record or time.time() > float(record.get("expires_at") or 0):
        raise HTTPException(status_code=400, detail="OTP expired or not requested. Please request a new OTP.")
    if payload.otp.strip() != record.get("otp"):
        raise HTTPException(status_code=400, detail="Invalid OTP code.")
    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")

    user_id = str(record.get("user_id") or "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key or not user_id:
        raise HTTPException(status_code=501, detail="Unable to reset password.")
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    auto_smtp = _detect_smtp_for_email(email)
    existing_meta = record.get("user_metadata") or {}
    next_meta = {
        **existing_meta,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": email,
            "password": payload.new_password,
        },
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.put(
            f"{supabase_url}/auth/v1/admin/users/{user_id}",
            headers=headers,
            json={"password": payload.new_password, "user_metadata": next_meta},
        )
        if resp.status_code not in (200, 204):
            raise HTTPException(status_code=502, detail="Failed to update password.")
    _PASSWORD_OTPS.pop(email, None)
    return {"updated": True}


@app.post("/api/auth/verify-password-otp")
async def verify_password_otp(
    payload: VerifyOtpPasswordRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    import time

    email = str(caller.get("email") or "").strip().lower()
    caller_id = str(caller.get("id") or "").strip()
    record = _PASSWORD_OTPS.get(email)
    if not record or time.time() > float(record.get("expires_at") or 0):
        raise HTTPException(status_code=400, detail="OTP expired or not requested. Please request a new OTP.")
    if payload.otp.strip() != record.get("otp"):
        raise HTTPException(status_code=400, detail="Invalid OTP code.")
    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")
    if not re.fullmatch(r"[0-9a-fA-F-]{36}", caller_id):
        raise HTTPException(status_code=400, detail="Invalid user identifier.")
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    auto_smtp = _detect_smtp_for_email(email)
    existing_meta = caller.get("user_metadata") or {}
    next_meta = {
        **existing_meta,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": email,
            "password": payload.new_password,
        },
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.put(
            f"{supabase_url}/auth/v1/admin/users/{caller_id}",
            headers=headers,
            json={"password": payload.new_password, "user_metadata": next_meta},
        )
        if resp.status_code != 200:
            raise HTTPException(status_code=resp.status_code, detail="Failed to update password.")
    _PASSWORD_OTPS.pop(email, None)
    return {"updated": True}


class DirectPasswordChangeRequest(BaseModel):
    new_password: str


@app.post("/api/auth/change-password")
async def change_password_direct(
    payload: DirectPasswordChangeRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    email = str(caller.get("email") or "").strip().lower()
    caller_id = str(caller.get("id") or "").strip()
    if len(payload.new_password or "") < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        raise HTTPException(status_code=501, detail="SUPABASE_SERVICE_ROLE_KEY not configured.")
    if not re.fullmatch(r"[0-9a-fA-F-]{36}", caller_id):
        raise HTTPException(status_code=400, detail="Invalid user identifier.")
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    auto_smtp = _detect_smtp_for_email(email)
    existing_meta = caller.get("user_metadata") or {}
    next_meta = {
        **existing_meta,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": email,
            "password": payload.new_password,
        },
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.put(
            f"{supabase_url}/auth/v1/admin/users/{caller_id}",
            headers=headers,
            json={"password": payload.new_password, "user_metadata": next_meta},
        )
        if resp.status_code not in (200, 204):
            raise HTTPException(status_code=resp.status_code, detail="Failed to update password.")
    return {"updated": True}


class SyncSmtpRequest(BaseModel):
    password: str = ""


@app.post("/api/auth/sync-smtp")
async def sync_user_smtp(
    payload: SyncSmtpRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    email = str(caller.get("email") or "").strip().lower()
    caller_id = str(caller.get("id") or "").strip()
    if not email or not caller_id or not (payload.password or ""):
        return {"synced": False}
    if not re.fullmatch(r"[0-9a-fA-F-]{36}", caller_id):
        return {"synced": False}
    existing_meta = caller.get("user_metadata") or {}
    existing_smtp = existing_meta.get("smtp") if isinstance(existing_meta.get("smtp"), dict) else {}
    if existing_smtp.get("password"):
        return {"synced": True, "already_configured": True}
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_key:
        return {"synced": False}
    auto_smtp = _detect_smtp_for_email(email)
    next_meta = {
        **existing_meta,
        "smtp": {
            "host": auto_smtp["host"],
            "port": auto_smtp["port"],
            "user": email,
            "password": payload.password,
        },
    }
    supabase_url = (os.getenv("SUPABASE_URL", "").strip() or DEFAULT_SUPABASE_URL).rstrip("/")
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=15.0, verify=_get_ssl_context()) as client:
        resp = await client.put(
            f"{supabase_url}/auth/v1/admin/users/{caller_id}",
            headers=headers,
            json={"user_metadata": next_meta},
        )
        return {"synced": resp.status_code == 200, "host": auto_smtp["host"]}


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


class ExportSheetColumn(BaseModel):
    key: str
    label: str


class ExportSheetSpec(BaseModel):
    name: str
    columns: List[ExportSheetColumn]
    rows: List[Dict[str, Any]] = []


class ExportSheetsRequest(BaseModel):
    filename: str = "Gowithus_Export.xlsx"
    sheets: List[ExportSheetSpec]


@app.post("/api/export/sheets-xlsx")
def export_sheets_xlsx(
    payload: ExportSheetsRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Response:
    import io
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill

    if not payload.sheets:
        raise HTTPException(status_code=400, detail="At least one sheet is required.")

    wb = Workbook()
    default_ws = wb.active
    wb.remove(default_ws)

    header_fill = PatternFill(start_color="1D6CE0", end_color="1D6CE0", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)

    for idx, sheet in enumerate(payload.sheets):
        safe_title = re.sub(r'[\\/*?:\[\]]', '', (sheet.name or f"Sheet{idx+1}").strip())[:31] or f"Sheet{idx+1}"
        ws = wb.create_sheet(title=safe_title)
        headers = [col.label for col in sheet.columns]
        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="left", vertical="center")
        for r in sheet.rows:
            ws.append([str(r.get(col.key) or "") for col in sheet.columns])
        for col_idx, col in enumerate(sheet.columns, start=1):
            max_len = max(
                [len(col.label)] + [len(str(r.get(col.key) or "")) for r in sheet.rows[:200]]
            )
            ws.column_dimensions[ws.cell(row=1, column=col_idx).column_letter].width = min(max(max_len + 4, 14), 45)

    buf = io.BytesIO()
    wb.save(buf)
    safe_filename = re.sub(r'[^A-Za-z0-9._-]', '_', payload.filename or "Gowithus_Export.xlsx")
    if not safe_filename.lower().endswith(".xlsx"):
        safe_filename += ".xlsx"

    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@app.post("/api/pdf-preview", dependencies=[Depends(require_authenticated_user)])
async def preview_pdf_pages(file: UploadFile = File(...)) -> Dict[str, Any]:
    filename = file.filename or "document.pdf"
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(file_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 30 MB limit.")
    _validate_upload_magic_bytes(file_bytes, filename)
    pages = await run_in_threadpool(load_pages_from_bytes, file_bytes, filename)
    del file_bytes
    if not pages:
        raise HTTPException(status_code=400, detail="No readable pages found.")
    out = []
    for idx, img in enumerate(pages):
        if img is not None:
            out.append({
                "page_index": idx,
                "preview_url": await run_in_threadpool(image_to_base64_jpeg, img),
            })
            pages[idx] = None
    return {"pages": out}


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
    _validate_upload_magic_bytes(file_bytes, filename)
    try:
        details = extract_ticket_details(file_bytes, filename, issue_from=issue_from)
    finally:
        del file_bytes
    return {"filename": filename, "ticket": details}


STAGE_PRESET_COMMENTS: Dict[str, str] = {}


_MX_SMTP_CACHE: Dict[str, Dict[str, Any]] = {}


def _detect_smtp_for_email(email: str) -> Dict[str, Any]:
    addr = (email or "").strip().lower()
    domain = addr.split("@")[-1] if "@" in addr else ""
    if domain in {"gmail.com", "googlemail.com"}:
        return {"host": "smtp.gmail.com", "port": 587}
    if domain in {"outlook.com", "hotmail.com", "live.com", "msn.com", "office365.com"}:
        return {"host": "smtp.office365.com", "port": 587}
    if domain in {"yahoo.com", "yahoo.in", "ymail.com"}:
        return {"host": "smtp.mail.yahoo.com", "port": 587}
    if domain == "zoho.in":
        return {"host": "smtp.zoho.in", "port": 587}
    if domain == "zoho.com":
        return {"host": "smtp.zoho.com", "port": 587}
    if domain in _MX_SMTP_CACHE:
        return _MX_SMTP_CACHE[domain]
    if domain:
        try:
            import subprocess
            proc = subprocess.run(
                ["nslookup", "-type=mx", domain],
                capture_output=True,
                text=True,
                timeout=5,
            )
            out = (proc.stdout or "").lower()
            if "zoho.in" in out:
                res = {"host": "smtp.zoho.in", "port": 587}
            elif "zoho." in out:
                res = {"host": "smtp.zoho.com", "port": 587}
            elif "google.com" in out or "googlemail.com" in out:
                res = {"host": "smtp.gmail.com", "port": 587}
            elif "outlook.com" in out:
                res = {"host": "smtp.office365.com", "port": 587}
            else:
                res = {"host": "smtp.office365.com", "port": 587}
            _MX_SMTP_CACHE[domain] = res
            return res
        except Exception:
            pass
    return {"host": "smtp.office365.com", "port": 587}


@app.get("/api/auth/detect-smtp")
def detect_smtp_endpoint(email: str = "") -> Dict[str, Any]:
    clean = (email or "").strip().lower()
    if not clean or "@" not in clean:
        return {"host": "", "port": 587}
    return _detect_smtp_for_email(clean)


@app.post("/api/auth/test-smtp")
def test_user_smtp(caller: Dict[str, Any] = Depends(require_authenticated_user)) -> Dict[str, Any]:
    email = str(caller.get("email") or "").strip().lower()
    meta = caller.get("user_metadata") or {}
    smtp_cfg = meta.get("smtp") if isinstance(meta.get("smtp"), dict) else {}
    detected = _detect_smtp_for_email(email)
    host = detected["host"]
    port = detected["port"]
    password = str(smtp_cfg.get("password") or "").strip()
    if not email or not password:
        raise HTTPException(
            status_code=400,
            detail="Mail password not saved yet. Enter your Mail App Password in Account Settings and save.",
        )
    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=12) as server:
                server.login(email, password)
        else:
            with smtplib.SMTP(host, port, timeout=12) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                server.login(email, password)
        return {"ok": True, "email": email, "host": host, "port": port}
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"SMTP login failed on {host}:{port} for {email}: {exc}",
        ) from exc


def _send_via_smtp_server(
    msg: EmailMessage,
    host: str,
    port: int,
    user: str,
    password: str,
) -> None:
    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=15) as server:
            server.login(user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(user, password)
            server.send_message(msg)


def _send_smtp_email(
    subject: str,
    body: str,
    recipients: List[str],
    cc: Optional[List[str]] = None,
    html_body: str = "",
    reply_to: str = "",
    include_default_cc: bool = True,
    from_email: str = "",
    from_name: str = "",
    smtp_override: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    from email.utils import formataddr, formatdate, make_msgid

    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_port = int(os.getenv("SMTP_PORT", "587").strip() or "587")
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_password = os.getenv("SMTP_PASSWORD", "").strip()
    clean_from_email = (from_email or "").strip()
    if clean_from_email and "@" in clean_from_email:
        smtp_from = formataddr((from_name.strip() or "Go With Us Holidays", clean_from_email))
    else:
        smtp_from = os.getenv("SMTP_FROM", smtp_user).strip() or smtp_user
        if smtp_from and "<" not in smtp_from:
            smtp_from = formataddr((from_name.strip() or "Go With Us Holidays", smtp_from))
    default_cc = os.getenv("SMTP_CC", "info@gowithus.in").strip() if include_default_cc else ""

    cc_list: List[str] = []
    for addr in (cc or []):
        a = (addr or "").strip()
        if a and a not in recipients and a not in cc_list:
            cc_list.append(a)
    if include_default_cc:
        if "info@gowithus.in" not in recipients and "info@gowithus.in" not in cc_list:
            cc_list.append("info@gowithus.in")
        if default_cc:
            for addr in default_cc.split(","):
                a = addr.strip()
                if a and a not in recipients and a not in cc_list:
                    cc_list.append(a)

    has_env_smtp = bool(
        smtp_host
        and smtp_user
        and smtp_password
        and not smtp_user.startswith("your-")
        and not smtp_password.startswith("your-")
    )
    ov_user = str((smtp_override or {}).get("user") or "").strip()
    ov_pass = str((smtp_override or {}).get("password") or "").strip()
    detected_ov = _detect_smtp_for_email(ov_user) if ov_user else {"host": "", "port": 587}
    ov_host = detected_ov["host"] or str((smtp_override or {}).get("host") or "").strip()
    ov_port = int(detected_ov["port"] or (smtp_override or {}).get("port") or 587)
    has_override_smtp = bool(ov_host and ov_user and ov_pass)

    if not has_env_smtp and not has_override_smtp:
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
    msg["Date"] = formatdate(localtime=True)
    msg_domain = smtp_user.split("@")[-1] if "@" in smtp_user else "gowithus.in"
    msg["Message-ID"] = make_msgid(domain=msg_domain)
    msg["X-Entity-Ref-ID"] = make_msgid(domain=msg_domain)
    if cc_list:
        msg["Cc"] = ", ".join(cc_list)
    if reply_to:
        msg["Reply-To"] = reply_to
    elif clean_from_email and "@" in clean_from_email:
        msg["Reply-To"] = clean_from_email
    elif smtp_user:
        msg["Reply-To"] = smtp_user
    plain_footer = "\n\nGoWithUs\nhttps://gowithus.in"
    final_body = body if "gowithus.in" in (body or "").lower() else f"{body}{plain_footer}"
    msg.set_content(final_body)
    if html_body:
        public_logo_url = os.getenv(
            "PUBLIC_LOGO_URL",
            "https://gowithus.cloudflare-k.workers.dev/gowithus-logo.png",
        ).strip()
        branded_footer = (
            '<div style="margin-top:20px;padding-top:14px;border-top:1px solid #e2e8f0;'
            'display:flex;align-items:center;gap:10px;font-family:Arial,sans-serif;font-size:12px;color:#475569;">'
            f'<img src="{public_logo_url}" alt="GoWithUs" style="height:28px;vertical-align:middle;margin-right:10px;" />'
            '<span><strong style="color:#0f172a;">GoWithUs</strong> &bull; '
            '<a href="https://gowithus.in" style="color:#2474e5;text-decoration:none;font-weight:600;">gowithus.in</a></span>'
            '</div>'
        )
        final_html = html_body.replace("cid:gowithus-logo", public_logo_url)
        if "gowithus.in" not in final_html.lower():
            if "</body>" in final_html.lower():
                final_html = re.sub(r"</body>", f"{branded_footer}</body>", final_html, count=1, flags=re.IGNORECASE)
            else:
                final_html = f"{final_html}{branded_footer}"
        msg.add_alternative(final_html, subtype="html")

    def _safe_log(val: Any) -> str:
        return str(val).replace("\r", "").replace("\n", "")

    if has_override_smtp:
        try:
            _send_via_smtp_server(msg, ov_host, ov_port, ov_user, ov_pass)
            logger.info(
                "User SMTP email sent via %s (%s) to=%s cc=%s",
                _safe_log(ov_host),
                _safe_log(ov_user),
                _safe_log(recipients),
                _safe_log(cc_list),
            )
            return {
                "sent": True,
                "configured": True,
                "recipient": ", ".join(recipients),
                "cc": ", ".join(cc_list),
                "via": ov_user,
            }
        except Exception as ov_exc:
            logger.info("User SMTP %s failed (%s); falling back to system SMTP", _safe_log(ov_user), type(ov_exc).__name__)
            if not has_env_smtp:
                raise HTTPException(status_code=500, detail=f"Email send failed: {ov_exc}") from ov_exc

    try:
        _send_via_smtp_server(msg, smtp_host, smtp_port, smtp_user, smtp_password)
        logger.info("SMTP email sent to=%s cc=%s", _safe_log(recipients), _safe_log(cc_list))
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
    handler_name: str = "",
    handler_contact: str = "",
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
    sent_stamp = (datetime.utcnow() + timedelta(hours=5, minutes=30)).strftime("%d %b %Y, %I:%M:%S %p")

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
                f"<td bgcolor='#ffffff' style='padding:9px 8px;border-bottom:1px solid #f1f5f9;background-color:#ffffff;text-align:right;width:38%;vertical-align:top;'>"
                f"<span style='display:inline-block;padding:4px 8px;border-radius:6px;background-color:{m_bg};color:{m_fg};font-size:10px;font-weight:700;line-height:1.3;text-align:left;'>{m_stage}</span>"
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
    a[x-apple-data-detectors], .no-link, .no-link a {{ color: #475569 !important; text-decoration: none !important; border-bottom: 0 !important; cursor: default !important; }}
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
              <p style="margin:0 0 12px 0;font-size:13px;color:#1e293b;">
                Dear <strong style="color:#0f172a;">{esc(clean_title)}</strong>,
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;background-color:#ffffff;">
                <tr bgcolor="#ffffff" style="background-color:#ffffff;">
                  <td style="padding:10px 12px;border-right:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;vertical-align:top;width:50%;">
                    <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#64748b;">Application Ref No</div>
                    <div style="margin-top:4px;font-family:monospace;font-size:12px;font-weight:700;color:#1d4ed8;">{app_ref}</div>
                  </td>
                  <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;vertical-align:top;width:50%;">
                    <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#64748b;">Destination Country</div>
                    <div style="margin-top:4px;font-size:12px;font-weight:700;color:#0f172a;">{esc(payload.country or '—')}</div>
                  </td>
                </tr>
                <tr bgcolor="#ffffff" style="background-color:#ffffff;">
                  <td style="padding:10px 12px;border-right:1px solid #e2e8f0;vertical-align:top;width:50%;">
                    <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#64748b;">Visa Category</div>
                    <div style="margin-top:4px;font-size:12px;font-weight:700;color:#0f172a;">{esc(payload.visa_type or '—')}</div>
                  </td>
                  <td style="padding:10px 12px;vertical-align:top;width:50%;">
                    <div style="font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#64748b;">Current Status</div>
                    <div style="margin-top:4px;">
                      <span style="display:inline-block;background-color:{status_bg};color:#ffffff;padding:4px 9px;border-radius:6px;font-size:10px;font-weight:700;line-height:1.3;">{esc(payload.new_status or 'Updated')}</span>
                    </div>
                  </td>
                </tr>
              </table>
              {(f"<div style='margin-top:10px;padding:8px 12px;border-radius:8px;border:1px solid #e2e8f0;background-color:#ffffff;font-size:12px;color:#334155;'><strong style='color:#0f172a;'>Remarks:</strong> {esc(getattr(payload, 'remarks', '').strip())}</div>" if (getattr(payload, 'remarks', '') or '').strip() else '')}
              {member_rows_html}
              <div style="margin-top:14px;padding:9px 11px;border-radius:8px;border:1px solid #fecaca;background-color:#fef2f2;color:#dc2626;font-size:10px;line-height:1.45;">
                Please note that the Embassy has right to ask for additional / original documents and Embassy reserves the right to call for personal appearance. Visa fees once submitted is NON-REFUNDABLE BY ANY REASON as the fee is for processing of the application and is not dependent on either Grant or Rejection of Visa.
              </div>
              {(f"<div style='margin-top:12px;font-size:11px;color:#334155;'>Processed by: <strong style='color:#0f172a;'>{esc(handler_name)}</strong>" + (f" &bull; Contact: <strong style='color:#0f172a;'>{esc(handler_contact)}</strong>" if handler_contact else "") + "</div>" if handler_name else "")}
              <div class="no-link" style="margin-top:14px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;line-height:1.55;color:#475569;text-align:center;">
                <!-- gowithus.in -->
                <div style="font-weight:700;color:#0f172a;font-size:12px;">Go With Us Holidays</div>
                <div style="color:#475569;text-decoration:none;"><a style="color:#475569 !important;text-decoration:none !important;cursor:default;"><span>401,</span> <span>D.B</span> <span>R&#8203;oad,</span> <span>RS</span> <span>Puram,</span> <span>Coimbatore</span> <span>-</span> <span>641&#8203;002</span></a></div>
                <div style="color:#475569;text-decoration:none;"><a style="color:#475569 !important;text-decoration:none !important;cursor:default;">Ph : 0422&#8203; 4355&#8203;953 / 5</a></div>
                <div style="margin-top:4px;font-size:10px;color:#94a3b8;">Updated: {esc(sent_stamp)}</div>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


@app.post("/api/visa/notify-status")
def notify_visa_status(
    payload: VisaStatusNotifyRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    recipients: List[str] = []
    cust_email = (payload.customer_email or "").strip()
    if cust_email and cust_email.lower() not in {"info@gowithus.in", "visa@gowithus.in"}:
        recipients.append(cust_email)
    for m in payload.group_members or []:
        em = (m.get("email") or "").strip() if isinstance(m, dict) else ""
        if (
            em
            and em.lower() not in {"info@gowithus.in", "visa@gowithus.in"}
            and em.lower() not in [r.lower() for r in recipients]
        ):
            recipients.append(em)
    caller_email = str(caller.get("email") or "").strip().lower()
    if len(recipients) > 1 and caller_email:
        filtered = [r for r in recipients if r.strip().lower() != caller_email]
        if filtered:
            recipients = filtered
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
        subject = f"Visa Update: {grp_title} ({len(members)} Pax)"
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
        subject = f"Visa Update: {payload.customer_name or 'Customer'}"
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
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_meta = caller.get("user_metadata") or {}
    caller_name = str(caller_meta.get("full_name") or "").strip() or caller_email
    caller_contact = str(caller_meta.get("contact_no") or caller_meta.get("phone") or "").strip()
    disclaimer_txt = (
        "Please note that the Embassy has right to ask for additional / original documents "
        "and Embassy reserves the right to call for personal appearance. Visa fees once "
        "submitted is NON-REFUNDABLE BY ANY REASON as the fee is for processing of the "
        "application and is not dependent on either Grant or Rejection of Visa."
    )
    handler_txt = (
        f"Processed by: {caller_name}" + (f" | Contact: {caller_contact}" if caller_contact else "")
        if caller_name
        else ""
    )
    footer_txt = "\n".join([
        "Go With Us Holidays",
        "401, D.B Road, RS Puram, Coimbatore - 641002",
        "Ph : 0422 4355953 / 5 | https://gowithus.in",
    ])
    body = "\n".join([
        body,
        "",
        disclaimer_txt,
        *([ "", handler_txt ] if handler_txt else []),
        "",
        footer_txt,
    ])
    html_body = _build_visa_email_html(
        payload,
        stage_message,
        members,
        handler_name=caller_name,
        handler_contact=caller_contact,
    )
    visa_from_email = os.getenv("VISA_FROM_EMAIL", "visa@gowithus.in").strip() or "visa@gowithus.in"
    res = _send_smtp_email(
        subject,
        body,
        recipients,
        cc=["info@gowithus.in"],
        html_body=html_body,
        reply_to=visa_from_email,
        include_default_cc=False,
        from_email=visa_from_email,
        from_name="Go With Us Holidays",
        smtp_override=(
            caller_meta.get("smtp")
            if caller_email == visa_from_email and isinstance(caller_meta.get("smtp"), dict)
            else None
        ),
    )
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


def _time_diff_minutes(saved_hhmm: str, live_hhmm: str) -> Optional[int]:
    try:
        sh, sm = [int(x) for x in _norm_hhmm(saved_hhmm).split(":")]
        lh, lm = [int(x) for x in _norm_hhmm(live_hhmm).split(":")]
        diff = (lh * 60 + lm) - (sh * 60 + sm)
        if diff > 720:
            diff -= 1440
        elif diff < -720:
            diff += 1440
        return diff
    except Exception:
        return None


def _time_diff_label(saved_hhmm: str, live_hhmm: str) -> str:
    diff = _time_diff_minutes(saved_hhmm, live_hhmm)
    if diff is None or diff == 0:
        return ""
    sign = "+" if diff > 0 else "-"
    ad = abs(diff)
    if ad >= 60:
        h, m = divmod(ad, 60)
        return f"{sign}{h}h {m}m" if m else f"{sign}{h}h"
    return f"{sign}{ad}m"


_LIVE_FLIGHT_CACHE: Dict[str, Dict[str, Any]] = {}
_LIVE_FLIGHT_CACHE_TTL = 43200  # 12 hours (scoped by daily slot: 10 AM, 2 PM, 6 PM)
_LIVE_FLIGHT_SLOT_SYNCED_AT: Dict[str, str] = {}
_FLIGHT_PROVIDER_COOLDOWN: Dict[str, float] = {}
_FLIGHT_PROVIDER_COOLDOWN_TTL = 3600  # 1 hour cooldown when a provider hits credit/rate limit


def _is_provider_available(provider: str, now_ts: float) -> bool:
    until_ts = _FLIGHT_PROVIDER_COOLDOWN.get(provider, 0.0)
    return now_ts >= until_ts


def _mark_provider_exhausted(provider: str, now_ts: float) -> None:
    _FLIGHT_PROVIDER_COOLDOWN[provider] = now_ts + _FLIGHT_PROVIDER_COOLDOWN_TTL


def _get_daily_flight_slot(now_dt: Optional[datetime] = None) -> str:
    dt = now_dt or datetime.now()
    hr = dt.hour
    if hr >= 18:
        return f"{dt.date().isoformat()}_18"
    if hr >= 14:
        return f"{dt.date().isoformat()}_14"
    if hr >= 10:
        return f"{dt.date().isoformat()}_10"
    prev_day = (dt.date() - timedelta(days=1)).isoformat()
    return f"{prev_day}_18"


@app.post("/api/flights/check-live", dependencies=[Depends(require_authenticated_user)])
async def check_live_flights(payload: FlightCheckRequest) -> Dict[str, Any]:
    import time

    oag_keys = [
        k
        for k in (
            os.getenv("OAG_FLIGHT_INFO_PRIMARY_KEY", "").strip(),
            os.getenv("OAG_FLIGHT_INFO_SECONDARY_KEY", "").strip(),
        )
        if k
    ]
    serpapi_key = os.getenv("SERPAPI_API_KEY", "").strip()
    api_key = os.getenv("AVIATIONSTACK_API_KEY", "").strip()
    airlabs_key = os.getenv("AIRLABS_API_KEY", "").strip()
    is_configured = bool(oag_keys or serpapi_key or api_key or airlabs_key)
    results: List[Dict[str, Any]] = []
    now_ts = time.time()
    oag_exhausted = not _is_provider_available("oag", now_ts)
    serpapi_exhausted = not _is_provider_available("serpapi", now_ts)
    aviationstack_exhausted = not _is_provider_available("aviationstack", now_ts)
    slot_tag = _get_daily_flight_slot()
    if slot_tag not in _LIVE_FLIGHT_SLOT_SYNCED_AT:
        _LIVE_FLIGHT_SLOT_SYNCED_AT[slot_tag] = datetime.now().isoformat()
    slot_synced_at = _LIVE_FLIGHT_SLOT_SYNCED_AT[slot_tag]

    today_iso = datetime.now().date().isoformat()
    ssl_ctx = _get_ssl_context()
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

            cache_key = f"{slot_tag}|{flt_clean}|{target_iso}|{item.departure_time}|{item.arrival_time}"
            cached_entry = _LIVE_FLIGHT_CACHE.get(cache_key)
            if cached_entry and (now_ts - float(cached_entry.get("ts") or 0)) < _LIVE_FLIGHT_CACHE_TTL:
                results.append({**cached_entry["result"], "id": item.id})
                continue

            if not is_configured:
                results.append({
                    "id": item.id,
                    "flight_number": item.flight_number,
                    "configured": False,
                    "changed": False,
                    "status": "manual_check",
                    "message": "Set OAG_FLIGHT_INFO_PRIMARY_KEY, SERPAPI_API_KEY, or AVIATIONSTACK_API_KEY in backend/.env.",
                    "google_url": google_url,
                })
                continue

            if oag_keys and not oag_exhausted:
                m_flt = re.match(r"^([A-Z0-9]{2})(\d+)$", flt_clean)
                if m_flt:
                    carrier_code, flight_num = m_flt.group(1), str(int(m_flt.group2_val)) if False else str(int(m_flt.group(2)))
                    oag_data = None
                    oag_limit_hit = False
                    for oag_key in oag_keys:
                        try:
                            oag_resp = await client.get(
                                "https://api.oag.com/flight-instances/",
                                params={
                                    "CarrierCode": carrier_code,
                                    "CodeType": "IATA",
                                    "FlightNumber": flight_num,
                                    "DepartureDateTime": target_iso or today_iso,
                                    "version": "v2",
                                },
                                headers={"Subscription-Key": oag_key},
                            )
                            if oag_resp.status_code == 200:
                                oag_data = oag_resp.json() or {}
                                oag_limit_hit = False
                                break
                            if oag_resp.status_code in (401, 403, 429):
                                oag_limit_hit = True
                                continue
                        except Exception as oag_err:
                            logger.warning("OAG Flight Info error for %s: %s", flt_clean, oag_err)
                            break
                    if oag_limit_hit and oag_data is None:
                        oag_exhausted = True
                        _mark_provider_exhausted("oag", now_ts)

                    instances = (oag_data or {}).get("data") or []
                    if instances:
                        matched = instances[0]
                        from_up = (item.travel_from or "").strip().upper()
                        to_up = (item.travel_to or "").strip().upper()
                        for inst in instances:
                            dep_iata = str(((inst.get("departure") or {}).get("airport") or {}).get("iata") or "").upper()
                            arr_iata = str(((inst.get("arrival") or {}).get("airport") or {}).get("iata") or "").upper()
                            if (not from_up or dep_iata == from_up) and (not to_up or arr_iata == to_up):
                                matched = inst
                                break

                        dep_obj = matched.get("departure") or {}
                        arr_obj = matched.get("arrival") or {}
                        dep_date_iso = str((dep_obj.get("date") or {}).get("local") or target_iso or "")
                        live_date = item.travel_date
                        if len(dep_date_iso) == 10 and "-" in dep_date_iso:
                            y, m, d = dep_date_iso.split("-")
                            live_date = f"{d}/{m}/{y}"
                        live_dep_time = str((dep_obj.get("time") or {}).get("local") or "")[:5]
                        live_arr_time = str((arr_obj.get("time") or {}).get("local") or "")[:5]

                        dep_diff_mins = (
                            _time_diff_minutes(item.departure_time, live_dep_time)
                            if (item.departure_time and live_dep_time)
                            else None
                        )
                        dep_diff = (
                            _time_diff_label(item.departure_time, live_dep_time)
                            if (item.departure_time and live_dep_time)
                            else ""
                        )
                        arr_diff_mins = (
                            _time_diff_minutes(item.arrival_time, live_arr_time)
                            if (item.arrival_time and live_arr_time)
                            else None
                        )
                        arr_diff = (
                            _time_diff_label(item.arrival_time, live_arr_time)
                            if (item.arrival_time and live_arr_time)
                            else ""
                        )

                        changes = []
                        if dep_diff_mins is not None and abs(dep_diff_mins) > 0:
                            changes.append(
                                f"Departure changed: {item.departure_time} → {live_dep_time}"
                                + (f" ({dep_diff})" if dep_diff else "")
                            )
                        if arr_diff_mins is not None and abs(arr_diff_mins) > 0:
                            changes.append(
                                f"Arrival changed: {item.arrival_time} → {live_arr_time}"
                                + (f" ({arr_diff})" if arr_diff else "")
                            )

                        res_obj = {
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "pnr": item.pnr,
                            "travel_from": item.travel_from,
                            "travel_to": item.travel_to,
                            "configured": True,
                            "exact_date_match": True,
                            "changed": len(changes) > 0,
                            "status": "changed" if changes else str(matched.get("flightType") or "scheduled").lower(),
                            "live_date": live_date,
                            "live_departure_time": live_dep_time,
                            "live_arrival_time": live_arr_time,
                            "message": " • ".join(changes) if changes else "On time (matches live schedule).",
                            "google_url": google_url,
                        }
                        _LIVE_FLIGHT_CACHE[cache_key] = {"ts": now_ts, "result": res_obj}
                        results.append(res_obj)
                        continue

            if serpapi_key and not serpapi_exhausted:
                try:
                    s_resp = await client.get(
                        "https://serpapi.com/search.json",
                        params={"engine": "google", "q": google_query, "api_key": serpapi_key},
                    )
                    if s_resp.status_code in (401, 403, 429):
                        serpapi_exhausted = True
                        _mark_provider_exhausted("serpapi", now_ts)
                        raise RuntimeError(f"SerpAPI limit ({s_resp.status_code})")
                    s_data = s_resp.json()
                    if s_data.get("error"):
                        serpapi_exhausted = True
                        _mark_provider_exhausted("serpapi", now_ts)
                        raise RuntimeError(str(s_data.get("error")))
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
                        dep_diff_mins = _time_diff_minutes(item.departure_time, live_dep_time) if (item.departure_time and live_dep_time) else None
                        dep_diff = _time_diff_label(item.departure_time, live_dep_time) if (item.departure_time and live_dep_time) else ""

                        changes = []
                        if dep_diff_mins is not None and abs(dep_diff_mins) > 30:
                            changes.append(
                                f"Departure changed: {item.departure_time} → {live_dep_time}"
                                + (f" ({dep_diff})" if dep_diff else "")
                            )
                        if exact_date_match and dep_delay > 30 and not changes:
                            changes.append(f"Status: {live_status} ({dep_delay} min delay)")

                        default_ok_msg = (
                            "On time (matches live schedule)."
                            if exact_date_match
                            else f"Matches current {item.flight_number} schedule (ref {live_date})."
                        )
                        res_obj = {
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "pnr": item.pnr,
                            "travel_from": item.travel_from,
                            "travel_to": item.travel_to,
                            "configured": True,
                            "exact_date_match": exact_date_match,
                            "changed": len(changes) > 0,
                            "status": live_status.lower(),
                            "live_date": live_date,
                            "live_departure_time": live_dep_time,
                            "live_arrival_time": live_arr_time,
                            "time_diff_label": dep_diff if (dep_diff_mins is not None and abs(dep_diff_mins) > 30) else "",
                            "message": " • ".join(changes) if changes else default_ok_msg,
                            "google_url": google_url,
                        }
                        _LIVE_FLIGHT_CACHE[cache_key] = {"ts": now_ts, "result": res_obj}
                        results.append(res_obj)
                        continue

                    if dates_list and target_iso:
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
                except Exception as exc:
                    logger.warning("SerpApi flight check error: %s", type(exc).__name__)
                    if (not api_key or aviationstack_exhausted) and not airlabs_key:
                        results.append({
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "configured": True,
                            "changed": False,
                            "status": "error",
                            "message": "Live schedule sync unavailable.",
                            "google_url": google_url,
                        })
                        continue

            if api_key and not aviationstack_exhausted:
                try:
                    resp = await client.get(
                        "http://api.aviationstack.com/v1/flights",
                        params={"access_key": api_key, "flight_iata": flt_clean, "limit": 1},
                    )
                    if resp.status_code in (401, 403, 429):
                        aviationstack_exhausted = True
                        _mark_provider_exhausted("aviationstack", now_ts)
                        raise RuntimeError(f"AviationStack limit ({resp.status_code})")
                    data = resp.json()
                    if data.get("error"):
                        aviationstack_exhausted = True
                        _mark_provider_exhausted("aviationstack", now_ts)
                        raise RuntimeError(str((data.get("error") or {}).get("code") or "aviationstack_error"))
                    flight_row = (data.get("data") or [None])[0]
                    if flight_row:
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

                        dep_diff_mins = _time_diff_minutes(item.departure_time, live_dep_time) if (item.departure_time and live_dep_time) else None
                        dep_diff = _time_diff_label(item.departure_time, live_dep_time) if (item.departure_time and live_dep_time) else ""
                        delay_min = int(dep_info.get("delay") or 0)
                        changes = []
                        if dep_diff_mins is not None and abs(dep_diff_mins) > 30:
                            changes.append(
                                f"Departure changed: {item.departure_time} → {live_dep_time}"
                                + (f" ({dep_diff})" if dep_diff else "")
                            )
                        if delay_min > 30 and not changes:
                            changes.append(
                                f"Status: {live_status.title()} ({delay_min} min delay)"
                            )

                        res_obj = {
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "configured": True,
                            "changed": len(changes) > 0,
                            "status": live_status or "checked",
                            "live_date": live_date,
                            "live_departure_time": live_dep_time,
                            "live_arrival_time": live_arr_time,
                            "time_diff_label": dep_diff if (dep_diff_mins is not None and abs(dep_diff_mins) > 30) else "",
                            "message": " • ".join(changes) if changes else "On time (matches live schedule).",
                            "google_url": google_url,
                        }
                        _LIVE_FLIGHT_CACHE[cache_key] = {"ts": now_ts, "result": res_obj}
                        results.append(res_obj)
                        continue
                except Exception as exc:
                    logger.warning("AviationStack flight check error: %s", type(exc).__name__)

            if airlabs_key:
                try:
                    al_resp = await client.get(
                        "https://airlabs.co/api/v9/flight",
                        params={"api_key": airlabs_key, "flight_iata": flt_clean},
                    )
                    al_data = (al_resp.json() or {}).get("response") or {}
                    if isinstance(al_data, dict) and al_data.get("dep_time"):
                        dep_str = str(al_data.get("dep_estimated") or al_data.get("dep_time") or "")
                        arr_str = str(al_data.get("arr_estimated") or al_data.get("arr_time") or "")
                        al_status = str(al_data.get("status") or "").lower()
                        al_date_iso = dep_str[:10] if len(dep_str) >= 10 else ""
                        live_date = ""
                        if len(al_date_iso) == 10 and "-" in al_date_iso:
                            y, m, d = al_date_iso.split("-")
                            live_date = f"{d}/{m}/{y}"
                        live_dep_time = dep_str[11:16] if len(dep_str) >= 16 else ""
                        live_arr_time = arr_str[11:16] if len(arr_str) >= 16 else ""
                        saved_dep = _norm_hhmm(item.departure_time)
                        saved_arr = _norm_hhmm(item.arrival_time)
                        dep_changed = bool(saved_dep and live_dep_time and saved_dep != live_dep_time)
                        arr_changed = bool(saved_arr and live_arr_time and saved_arr != live_arr_time)
                        is_cancelled = "cancel" in al_status
                        is_delayed = bool(al_data.get("delayed"))
                        changed = is_cancelled or is_delayed or dep_changed or arr_changed
                        res_obj = {
                            "id": item.id,
                            "flight_number": item.flight_number,
                            "configured": True,
                            "changed": changed,
                            "status": al_status or ("changed" if changed else "on_time"),
                            "live_date": live_date or item.travel_date,
                            "live_departure_time": live_dep_time,
                            "live_arrival_time": live_arr_time,
                            "message": (
                                f"Flight {flt_clean} {al_status or 'updated'}: Dep {live_dep_time}"
                                if changed
                                else f"On Time ({live_dep_time or 'Scheduled'})"
                            ),
                            "google_url": google_url,
                        }
                        _LIVE_FLIGHT_CACHE[cache_key] = {"ts": now_ts, "result": res_obj}
                        results.append(res_obj)
                        continue
                except Exception:
                    pass

            results.append({
                "id": item.id,
                "flight_number": item.flight_number,
                "configured": True,
                "changed": False,
                "status": "not_found",
                "message": "No live schedule returned yet for this flight.",
                "google_url": google_url,
            })

    return {"results": results, "synced_at": slot_synced_at}


_SENT_ALERTS_FILE = Path(__file__).resolve().parent.parent / ".sent_flight_alerts.json"


def _load_sent_flight_alerts() -> set:
    try:
        if _SENT_ALERTS_FILE.is_file():
            data = json.loads(_SENT_ALERTS_FILE.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return set(str(x) for x in data)
    except Exception:
        pass
    return set()


def _save_sent_flight_alerts(keys: set) -> None:
    try:
        _SENT_ALERTS_FILE.write_text(json.dumps(sorted(keys)), encoding="utf-8")
    except Exception:
        pass


@app.post("/api/flights/send-alert")
def send_flight_change_alert(
    payload: FlightAlertRequest,
    caller: Dict[str, Any] = Depends(require_authenticated_user),
) -> Dict[str, Any]:
    recipients: List[str] = []
    if (payload.customer_email or "").strip():
        recipients.append(payload.customer_email.strip())
    if not recipients:
        alert_fallback = os.getenv("ALERT_EMAIL", "").strip() or os.getenv("SMTP_USER", "").strip()
        if alert_fallback:
            recipients.append(alert_fallback)

    if not recipients:
        return {
            "sent": False,
            "configured": False,
            "recipient": "",
            "detail": "No recipient email available (set customer email or ALERT_EMAIL / SMTP_USER).",
        }

    alert_dedup_key = "|".join([
        (payload.flight_number or "").strip().upper(),
        (payload.pnr or "").strip().upper(),
        (payload.saved_date or "").strip(),
        (payload.live_date or "").strip(),
        (payload.live_departure_time or "").strip(),
        (payload.live_arrival_time or "").strip(),
    ])
    sent_keys = _load_sent_flight_alerts()
    if alert_dedup_key in sent_keys:
        return {
            "sent": False,
            "already_sent": True,
            "configured": True,
            "recipient": ", ".join(recipients),
            "detail": "Email alert already sent once for this flight change.",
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
    caller_email = str(caller.get("email") or "").strip().lower()
    caller_meta = caller.get("user_metadata") or {}
    caller_name = str(caller_meta.get("full_name") or "").strip()
    res = _send_smtp_email(
        subject,
        body,
        recipients,
        cc=["info@gowithus.in"],
        reply_to=caller_email,
        from_email=caller_email,
        from_name=caller_name,
        smtp_override=caller_meta.get("smtp") if isinstance(caller_meta.get("smtp"), dict) else None,
    )
    if res.get("sent"):
        sent_keys.add(alert_dedup_key)
        _save_sent_flight_alerts(sent_keys)
    return res


frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
frontend_index = frontend_dist / "index.html"


@app.get("/", include_in_schema=False)
def serve_frontend() -> FileResponse:
    if not frontend_index.is_file():
        raise HTTPException(status_code=503, detail="Frontend build is not available.")
    return FileResponse(str(frontend_index), media_type="text/html")


if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")
