"""Excel (.xlsx) export generator for confirmed passport records."""

from io import BytesIO
from typing import Any, Dict, List

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


EXCEL_COLUMNS = [
    ("#", 6),
    ("Family Role & Name", 30),
    ("Company Name", 22),
    ("Title", 10),
    ("First Name", 22),
    ("Last Name", 22),
    ("Date of Birth", 15),
    ("Nationality", 20),
    ("Passport Number", 18),
    ("Issue Date", 15),
    ("Expiry Date", 15),
    ("Issue Country", 20),
    ("Phone Number", 18),
    ("Email Address", 26),
    ("Address", 32),
]


def generate_passengers_xlsx(records: List[Dict[str, Any]]) -> bytes:
    """Generate a formatted Excel (.xlsx) workbook from confirmed passenger records."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Passport Records"

    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    head_fill = PatternFill(start_color="EFF6FF", end_color="EFF6FF", fill_type="solid")
    alt_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    body_font = Font(name="Calibri", size=10, color="0F172A")
    bold_font = Font(name="Calibri", size=10, bold=True, color="1E3A8A")
    thin_side = Side(style="thin", color="CBD5E1")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    # Header row
    for col_idx, (title, width) in enumerate(EXCEL_COLUMNS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=title)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center" if col_idx == 1 else "left", vertical="center")
        cell.border = cell_border
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    ws.row_dimensions[1].height = 24
    ws.freeze_panes = "A2"

    # Data rows
    for idx, rec in enumerate(records, start=1):
        row_num = idx + 1
        role = (rec.get("family_role") or "").strip()
        head_name = (rec.get("family_head_name") or "").strip()
        full_name = " ".join(p for p in [rec.get("first_name"), rec.get("last_name")] if p).strip()
        if role and role.lower() in ("head", "grandfather", "grandmother"):
            family_label = f"{'Family Head' if role == 'Head' else role} — {head_name or full_name}"
        elif role and head_name:
            family_label = f"{role} of {head_name}"
        elif role:
            family_label = role
        else:
            family_label = head_name or "—"

        values = [
            idx,
            family_label,
            rec.get("company_name") or "",
            rec.get("title") or "",
            rec.get("first_name") or "",
            rec.get("last_name") or "",
            rec.get("date_of_birth") or "",
            rec.get("nationality") or "",
            rec.get("passport_number") or "",
            rec.get("issue_date") or "",
            rec.get("expiry_date") or "",
            rec.get("issue_country") or "",
            rec.get("phone_number") or "",
            rec.get("email_address") or "",
            rec.get("address") or "",
        ]
        is_head = role.lower() in ("head", "grandfather", "grandmother")
        for col_idx, val in enumerate(values, start=1):
            cell = ws.cell(row=row_num, column=col_idx, value=val)
            cell.border = cell_border
            cell.alignment = Alignment(horizontal="center" if col_idx == 1 else "left", vertical="center")
            if is_head:
                cell.fill = head_fill
                cell.font = bold_font if col_idx in (4, 5) else body_font
            else:
                if idx % 2 == 0:
                    cell.fill = alt_fill
                cell.font = body_font
        ws.row_dimensions[row_num].height = 20

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf.getvalue()
