const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function formatVoucherDateParts(ddmmyyyy) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((ddmmyyyy || '').trim())
  if (!m) return null
  const day = Number(m[1])
  const monthIdx = Number(m[2]) - 1
  const year = m[3]
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null
  return {
    day: String(day).padStart(2, '0'),
    month: MONTHS_SHORT[monthIdx],
    year,
    dateObj: new Date(Number(year), monthIdx, day),
  }
}

export function formatVoucherLongDate(ddmmyyyy) {
  const parts = formatVoucherDateParts(ddmmyyyy)
  if (!parts) return ddmmyyyy || '—'
  const weekday = parts.dateObj.toLocaleDateString('en-US', { weekday: 'long' })
  return `${weekday}, ${parts.day} ${parts.month} ${parts.year}`
}

function calculateNights(checkInStr, checkOutStr) {
  const a = formatVoucherDateParts(checkInStr)
  const b = formatVoucherDateParts(checkOutStr)
  if (!a || !b) return null
  const diff = Math.round((b.dateObj.getTime() - a.dateObj.getTime()) / 86400000)
  return diff > 0 ? diff : null
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const EMERGENCY_CONTACT = '+91 422 4355953 / 7558111772 / 9244449449'

/* 7 Famous World Landmarks — crisp line-art only, static, stretched end-to-end (0 to 920) */
const SKYLINE_SVG_MARKUP = `<svg class="no-icon-anim" viewBox="0 0 920 92" width="100%" height="76" preserveAspectRatio="none" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;height:72px;animation:none!important;transform:none!important;transition:none!important;">
  <g stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <!-- 1. Colosseum -->
    <path d="M4 90 L4 34 Q72 20 148 38 L148 90" />
    <line x1="4" y1="51" x2="148" y2="51" />
    <line x1="4" y1="70" x2="148" y2="70" />
    <path d="M16 50 L16 41 Q21 36 26 41 L26 50 M38 50 L38 40 Q43 35 48 40 L48 50 M60 50 L60 40 Q65 35 70 40 L70 50 M82 50 L82 41 Q87 36 92 41 L92 50 M104 50 L104 42 Q109 37 114 42 L114 50" />
    <path d="M16 69 L16 59 Q21 54 26 59 L26 69 M38 69 L38 59 Q43 54 48 59 L48 69 M60 69 L60 59 Q65 54 70 59 L70 69 M82 69 L82 59 Q87 54 92 59 L92 69 M104 69 L104 59 Q109 54 114 59 L114 69 M126 69 L126 59 Q131 54 136 59 L136 69" />
    <path d="M16 90 L16 78 Q21 73 26 78 L26 90 M38 90 L38 78 Q43 73 48 78 L48 90 M60 90 L60 78 Q65 73 70 78 L70 90 M82 90 L82 78 Q87 73 92 78 L92 90 M104 90 L104 78 Q109 73 114 78 L114 90 M126 90 L126 78 Q131 73 136 78 L136 90" />

    <!-- 2. Statue of Liberty -->
    <path d="M180 90 L184 48 L174 28 L168 19" />
    <circle cx="168" cy="16" r="4" />
    <path d="M184 48 L206 48 L211 90" />
    <circle cx="195" cy="38" r="7" />
    <path d="M187 34 L182 28 M191 31 L190 24 M198 31 L199 24 M203 34 L208 28" />
    <path d="M206 48 L219 68 L208 71" />
    <rect x="188" y="63" width="12" height="17" rx="1.5" />

    <!-- 3. Leaning Tower of Pisa -->
    <g transform="rotate(7 266 90)">
      <rect x="250" y="26" width="32" height="64" />
      <rect x="246" y="18" width="40" height="8" />
      <rect x="255" y="10" width="22" height="8" />
      <line x1="250" y1="42" x2="282" y2="42" />
      <line x1="250" y1="58" x2="282" y2="58" />
      <line x1="250" y1="74" x2="282" y2="74" />
      <path d="M255 40 L255 33 Q258 30 261 33 L261 40 M264 40 L264 33 Q267 30 270 33 L270 40 M273 40 L273 33 Q276 30 279 33 L279 40" />
      <path d="M255 56 L255 49 Q258 46 261 49 L261 56 M264 56 L264 49 Q267 46 270 49 L270 56 M273 56 L273 49 Q276 46 279 49 L279 56" />
      <path d="M255 72 L255 65 Q258 62 261 65 L261 72 M264 72 L264 65 Q267 62 270 65 L270 72 M273 72 L273 65 Q276 62 279 65 L279 72" />
    </g>

    <!-- 4. Taj Mahal -->
    <rect x="352" y="58" width="108" height="32" />
    <path d="M379 58 Q379 33 406 22 Q433 33 433 58" />
    <line x1="406" y1="22" x2="406" y2="12" />
    <circle cx="406" cy="10" r="2" />
    <path d="M360 58 Q360 47 369.5 43 Q379 47 379 58" />
    <path d="M433 58 Q433 47 442.5 43 Q452 47 452 58" />
    <path d="M394 90 L394 72 Q406 61 418 72 L418 90" />
    <rect x="331" y="40" width="9" height="50" />
    <path d="M329 40 Q335.5 33 342 40" />
    <rect x="472" y="40" width="9" height="50" />
    <path d="M470 40 Q476.5 33 483 40" />
    <rect x="317" y="52" width="7" height="38" />
    <rect x="488" y="52" width="7" height="38" />

    <!-- 5. London Eye -->
    <circle cx="566" cy="52" r="30" />
    <circle cx="566" cy="52" r="22" />
    <circle cx="566" cy="52" r="4.5" />
    <line x1="566" y1="22" x2="566" y2="82" />
    <line x1="536" y1="52" x2="596" y2="52" />
    <line x1="545" y1="31" x2="587" y2="73" />
    <line x1="587" y1="31" x2="545" y2="73" />
    <line x1="566" y1="52" x2="546" y2="90" />
    <line x1="566" y1="52" x2="586" y2="90" />

    <!-- 6. Eiffel Tower -->
    <line x1="664" y1="5" x2="664" y2="16" />
    <path d="M660 16 L668 16 L673 44 L685 69 L698 90 L680 90 Q664 68 648 90 L630 90 L643 69 L655 44 Z" />
    <line x1="651" y1="44" x2="677" y2="44" />
    <line x1="641" y1="69" x2="687" y2="69" />

    <!-- 7. Tower Bridge -->
    <rect x="748" y="40" width="24" height="50" />
    <path d="M744 40 L760 23 L776 40 Z" />
    <rect x="846" y="40" width="24" height="50" />
    <path d="M842 40 L858 23 L874 40 Z" />
    <line x1="772" y1="49" x2="846" y2="49" />
    <line x1="772" y1="57" x2="846" y2="57" />
    <line x1="772" y1="74" x2="846" y2="74" />
    <path d="M772 49 L790 57 L809 49 L827 57 L846 49" />
    <line x1="712" y1="74" x2="918" y2="74" />
    <path d="M712 74 Q730 65 748 56" />
    <path d="M870 56 Q892 67 918 74" />
    <rect x="756" y="51" width="8" height="10" />
    <rect x="854" y="51" width="8" height="10" />

    <!-- Edge-to-edge level baseline -->
    <line x1="0" y1="90" x2="920" y2="90" stroke="#94a3b8" stroke-width="1.8" />
  </g>
</svg>`

export function buildHotelVoucherPrintHtml(voucher, logoUrl) {
  const checkInText = escapeHtml(formatVoucherLongDate(voucher.check_in_date))
  const checkOutText = escapeHtml(formatVoucherLongDate(voucher.check_out_date))
  const nights = calculateNights(voucher.check_in_date, voucher.check_out_date)
  const nightsLabel = nights ? `${nights} Night${nights > 1 ? 's' : ''}` : '—'

  const guestName = escapeHtml((voucher.passenger_name || '—').toUpperCase())
  const hotelName = escapeHtml(voucher.hotel_name || '—')
  const address = escapeHtml(voucher.hotel_address || '—')
  const hotelContact = escapeHtml(voucher.hotel_contact || '—')
  const voucherDate = escapeHtml(voucher.voucher_date || '—')
  const noOfAdults = escapeHtml(voucher.no_of_adults || voucher.no_of_pax || '—')
  const noOfCnb = escapeHtml(voucher.no_of_cnb || '—')
  const noOfCwb = escapeHtml(voucher.no_of_cwb || '—')
  const noOfRooms = escapeHtml(voucher.no_of_rooms || '—')
  const confirmationNo = escapeHtml(voucher.confirmation_no || voucher.booking_ref || '—')
  const absoluteLogo = logoUrl || `${window.location.origin}/gowithus-logo.png`

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Hotel Voucher${voucher.confirmation_no ? ` - ${escapeHtml(voucher.confirmation_no)}` : ''}</title>
    <style>
      @page { size: A4 portrait; margin: 0; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { margin: 0; padding: 0; background: #e5e7eb; font-family: Calibri, Arial, Helvetica, sans-serif; color: #1e293b; }
      .page {
        width: 210mm;
        min-height: 297mm;
        margin: 0 auto;
        background: #ffffff;
        display: flex;
        overflow: hidden;
      }
      .side-bar {
        width: 20mm;
        flex-shrink: 0;
        background-image: repeating-linear-gradient(
          -35deg,
          #e8e9eb 0px,
          #e8e9eb 12px,
          #f5f6f7 12px,
          #f5f6f7 24px
        );
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .side-text {
        writing-mode: vertical-rl;
        transform: rotate(180deg);
        color: #64748b;
        font-size: 38px;
        font-weight: 800;
        letter-spacing: 0.34em;
        white-space: nowrap;
        line-height: 1;
      }
      .content {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 10mm 13mm 0 13mm;
      }
      .top-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        margin-bottom: 6px;
      }
      .logo {
        width: 195px;
        height: auto;
        display: block;
        image-rendering: -webkit-optimize-contrast;
      }
      .voucher-heading {
        margin: 4px 0 18px 0;
        text-align: center;
        font-size: 26px;
        font-weight: 800;
        letter-spacing: 0.1em;
        color: #64748b;
        text-transform: uppercase;
        white-space: nowrap;
      }
      .header-right {
        text-align: right;
        padding-top: 8px;
      }
      .issued-row {
        font-size: 12.5px;
        color: #475569;
        font-weight: 600;
        white-space: nowrap;
      }
      .issued-row strong { color: #0f172a; }
      .section { margin-bottom: 22px; }
      .section-bar {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        border-bottom: 2px solid #64748b;
        margin-bottom: 12px;
      }
      .section-tab {
        display: inline-block;
        background: #64748b;
        color: #ffffff;
        font-size: 13.5px;
        font-weight: 700;
        padding: 6px 28px 6px 14px;
        clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 100%, 0 100%);
        letter-spacing: 0.02em;
      }
      .section-status {
        font-size: 13px;
        font-weight: 700;
        color: #64748b;
        letter-spacing: 0.04em;
        padding-bottom: 5px;
      }
      .info-grid {
        width: 100%;
        border-collapse: collapse;
        font-size: 13.5px;
      }
      .info-grid td {
        padding: 5px 8px 5px 2px;
        vertical-align: top;
      }
      .info-grid td.k {
        width: 130px;
        color: #64748b;
        font-weight: 600;
      }
      .info-grid td.v {
        color: #0f172a;
        font-weight: 400;
      }
      .info-grid td.v.bold { font-weight: 700; color: #0f172a; }
      .summary-line {
        font-size: 13.5px;
        color: #334155;
        margin: 0 0 6px 2px;
      }
      .summary-line strong { color: #0f172a; }
      .room-table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 12px;
        font-size: 13.5px;
        border: 1px solid #cbd5e1;
      }
      .room-table th {
        background: #e2e8f0;
        color: #0f172a;
        font-weight: 700;
        padding: 9px 12px;
        text-align: center;
        border: 1px solid #cbd5e1;
      }
      .room-table td {
        padding: 11px 12px;
        text-align: center;
        color: #1e293b;
        border: 1px solid #cbd5e1;
      }
      .notice-box {
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-left: 4px solid #64748b;
        border-radius: 6px;
        padding: 11px 15px;
        font-size: 12px;
        color: #334155;
        line-height: 1.55;
        margin-top: 18px;
      }
      .notice-box strong { color: #0f172a; }
      .notice-box ul { margin: 4px 0 0 0; padding-left: 16px; }
      .footer-wrap {
        margin-left: -13mm;
        margin-right: -13mm;
        margin-top: auto;
      }
      .footer-bar {
        background: #64748b;
        color: #ffffff;
        padding: 13px 18px;
        text-align: center;
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.03em;
      }
      @media print {
        body { background: #ffffff; }
        .page { margin: 0; box-shadow: none; }
      }
    </style>
  </head>
  <body>
    <div class="page">
      <div class="side-bar">
        <div class="side-text">Go With Us Holidays</div>
      </div>
      <div class="content">
        <div>
          <div class="top-header">
            <img class="logo" src="${absoluteLogo}" alt="Go with us.in" />
            <div class="header-right">
              <div class="issued-row">Issued Date: <strong>${voucherDate}</strong></div>
            </div>
          </div>
          <h1 class="voucher-heading">Hotel Voucher</h1>

          <!-- Section 1: Hotel Details -->
          <div class="section">
            <div class="section-bar">
              <span class="section-tab">Hotel Details</span>
            </div>
            <table class="info-grid">
              <tr>
                <td class="k">Hotel Name</td>
                <td class="v bold">${hotelName}</td>
              </tr>
              <tr>
                <td class="k">Address</td>
                <td class="v" style="white-space:pre-line;">${address}</td>
              </tr>
              <tr>
                <td class="k">Contact</td>
                <td class="v">${hotelContact}</td>
              </tr>
            </table>
          </div>

          <!-- Section 2: Guest Details -->
          <section class="section">
            <div class="section-bar">
              <span class="section-tab">Guest Details</span>
            </div>
            <table class="info-grid">
              <tr>
                <td class="k">Lead Pax Name</td>
                <td class="v bold">${guestName}</td>
                <td class="k">No of CNB</td>
                <td class="v">${noOfCnb}</td>
              </tr>
              <tr>
                <td class="k">No of Adults</td>
                <td class="v">${noOfAdults}</td>
                <td class="k">No of CWB</td>
                <td class="v">${noOfCwb}</td>
              </tr>
            </table>
          </section>

          <!-- Section 3: Rooms Details -->
          <div class="section">
            <div class="section-bar">
              <span class="section-tab">Rooms Details</span>
            </div>
            <table class="info-grid" style="margin-bottom:8px;">
              <tr>
                <td class="k">Check In</td>
                <td class="v">${checkInText}</td>
                <td class="k">Check Out</td>
                <td class="v">${checkOutText}</td>
              </tr>
              <tr>
                <td class="k">No. Of Nights</td>
                <td class="v"><strong>${nightsLabel}</strong></td>
                <td class="k"></td>
                <td class="v"></td>
              </tr>
            </table>
            <table class="room-table">
              <thead>
                <tr>
                  <th style="width:16%;">No. of Rooms</th>
                  <th style="width:18%;">Status</th>
                  <th style="width:40%;">Room Category / Meal Type</th>
                  <th style="width:26%;">Hotel Confirmation No</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="font-weight:700;">${noOfRooms}</td>
                  <td style="color:#166534;font-weight:700;">Confirmed</td>
                  <td>${[voucher.room_type, voucher.meal_plan].filter(Boolean).map(escapeHtml).join(' / ') || '—'}</td>
                  <td style="font-weight:700;">${confirmationNo}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="notice-box">
            <strong>Important Information:</strong>
            <ul>
              <li><strong>All extras and incidental charges to be paid directly at the hotel.</strong></li>
              <li>Please present this voucher along with a valid government photo ID / passport at check-in.</li>
              <li>Standard hotel check-in / check-out policies and local city taxes (if applicable) apply.</li>
            </ul>
          </div>
        </div>

        <div class="footer-wrap">
          ${SKYLINE_SVG_MARKUP}
          <div class="footer-bar">
            Emergency Contact No : ${EMERGENCY_CONTACT}
          </div>
        </div>
      </div>
    </div>
    <script>
      window.onload = function() { setTimeout(function() { window.print(); }, 250); };
    </script>
  </body>
</html>`
}

export default function HotelVoucherDocument({ voucher }) {
  const checkInText = formatVoucherLongDate(voucher.check_in_date)
  const checkOutText = formatVoucherLongDate(voucher.check_out_date)
  const nights = calculateNights(voucher.check_in_date, voucher.check_out_date)
  const nightsLabel = nights ? `${nights} Night${nights > 1 ? 's' : ''}` : '—'
  const confirmationNo = voucher.confirmation_no || voucher.booking_ref || '—'
  const guestName = (voucher.passenger_name || '—').toUpperCase()

  return (
    <div
      className="mx-auto flex w-full max-w-[780px] overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xl"
      style={{ fontFamily: 'Calibri, Arial, Helvetica, sans-serif' }}
    >
      {/* Left Full-Stretch Striped Sidebar */}
      <div
        className="flex w-[60px] shrink-0 items-center justify-center sm:w-[74px]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(-35deg, #e8e9eb 0px, #e8e9eb 12px, #f5f6f7 12px, #f5f6f7 24px)',
        }}
      >
        <span
          className="select-none whitespace-nowrap text-[28px] font-extrabold tracking-[0.26em] text-slate-500 sm:text-[32px]"
          style={{
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            lineHeight: 1,
          }}
        >
          Go With Us Holidays
        </span>
      </div>

      {/* Main Content */}
      <div className="flex flex-1 flex-col justify-between px-5 pt-5 sm:px-8 sm:pt-7">
        <div>
          {/* Top Header: Logo left, Issued Date right; Hotel Voucher centered below */}
          <div className="mb-1 flex items-start justify-between gap-4">
            <img
              src="/gowithus-logo.png"
              alt="Go with us.in"
              className="w-[165px] shrink-0 object-contain sm:w-[190px]"
              style={{ imageRendering: '-webkit-optimize-contrast' }}
            />
            <p className="pt-2 text-right text-xs font-semibold text-slate-600 whitespace-nowrap sm:text-[12.5px]">
              Issued Date:{' '}
              <strong className="text-slate-900">{voucher.voucher_date || '—'}</strong>
            </p>
          </div>
          <h2 className="mb-4 text-center text-2xl font-extrabold uppercase tracking-[0.1em] text-slate-500 whitespace-nowrap sm:text-[26px]">
            Hotel Voucher
          </h2>

          {/* Section 1: Hotel Details */}
          <section className="mb-5">
            <div className="mb-2.5 border-b-2 border-slate-500">
              <span
                className="inline-block bg-slate-500 py-1.5 pl-3.5 pr-7 text-xs font-bold tracking-wide text-white sm:text-[13.5px]"
                style={{
                  clipPath: 'polygon(0 0, calc(100% - 16px) 0, 100% 100%, 0 100%)',
                }}
              >
                Hotel Details
              </span>
            </div>

            <div className="space-y-2 px-0.5 text-xs sm:text-[13px]">
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">
                  Hotel Name
                </span>
                <span className="font-bold text-slate-900">{voucher.hotel_name || '—'}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">Address</span>
                <span className="whitespace-pre-line text-slate-800">
                  {voucher.hotel_address || '—'}
                </span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">Contact</span>
                <span className="text-slate-900">{voucher.hotel_contact || '—'}</span>
              </div>
            </div>
          </section>

          {/* Section 2: Guest Details */}
          <section className="mb-5">
            <div className="mb-2.5 border-b-2 border-slate-500">
              <span
                className="inline-block bg-slate-500 py-1.5 pl-3.5 pr-7 text-xs font-bold tracking-wide text-white sm:text-[13.5px]"
                style={{
                  clipPath: 'polygon(0 0, calc(100% - 16px) 0, 100% 100%, 0 100%)',
                }}
              >
                Guest Details
              </span>
            </div>

            <div className="grid grid-cols-1 gap-y-2 px-0.5 text-xs sm:grid-cols-2 sm:gap-x-6 sm:text-[13px]">
              <div className="flex gap-3">
                <span className="w-[110px] shrink-0 font-semibold text-slate-500">
                  Lead Pax Name
                </span>
                <span className="font-bold uppercase text-slate-900">{guestName}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">
                  No of CNB
                </span>
                <span className="text-slate-900">{voucher.no_of_cnb || '—'}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-[110px] shrink-0 font-semibold text-slate-500">
                  No of Adults
                </span>
                <span className="text-slate-900">
                  {voucher.no_of_adults || voucher.no_of_pax || '—'}
                </span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">
                  No of CWB
                </span>
                <span className="text-slate-900">{voucher.no_of_cwb || '—'}</span>
              </div>
            </div>
          </section>

          {/* Section 3: Rooms Details */}
          <section className="mb-4">
            <div className="mb-2.5 border-b-2 border-slate-500">
              <span
                className="inline-block bg-slate-500 py-1.5 pl-3.5 pr-7 text-xs font-bold tracking-wide text-white sm:text-[13.5px]"
                style={{
                  clipPath: 'polygon(0 0, calc(100% - 16px) 0, 100% 100%, 0 100%)',
                }}
              >
                Rooms Details
              </span>
            </div>

            <div className="mb-3 grid grid-cols-1 gap-y-2 px-0.5 text-xs sm:grid-cols-2 sm:gap-x-6 sm:text-[13px]">
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">Check In</span>
                <span className="text-slate-900">{checkInText}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">Check Out</span>
                <span className="text-slate-900">{checkOutText}</span>
              </div>
              <div className="flex gap-3">
                <span className="w-[100px] shrink-0 font-semibold text-slate-500">
                  No. Of Nights
                </span>
                <span className="font-bold text-slate-900">{nightsLabel}</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-300 text-xs sm:text-[13px]">
                <thead>
                  <tr className="bg-slate-200/80 text-slate-900">
                    <th className="w-[16%] border border-slate-300 px-3 py-2 text-center font-bold">
                      No. of Rooms
                    </th>
                    <th className="w-[18%] border border-slate-300 px-3 py-2 text-center font-bold">
                      Status
                    </th>
                    <th className="w-[40%] border border-slate-300 px-3 py-2 text-center font-bold">
                      Room Category / Meal Type
                    </th>
                    <th className="w-[26%] border border-slate-300 px-3 py-2 text-center font-bold">
                      Hotel Confirmation No
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-white text-slate-800">
                    <td className="border border-slate-300 px-3 py-2.5 text-center font-bold text-slate-900">
                      {voucher.no_of_rooms || '—'}
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-center font-bold text-emerald-700">
                      Confirmed
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-center">
                      {[voucher.room_type, voucher.meal_plan].filter(Boolean).join(' / ') || '—'}
                    </td>
                    <td className="border border-slate-300 px-3 py-2.5 text-center font-bold text-slate-900">
                      {confirmationNo}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Important Information */}
          <div className="mb-4 rounded-md border border-slate-300 border-l-4 border-l-slate-500 bg-slate-50 px-4 py-2.5 text-xs leading-relaxed text-slate-700">
            <strong className="text-slate-900">Important Information:</strong>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              <li>
                <strong className="text-slate-900">
                  All extras and incidental charges to be paid directly at the hotel.
                </strong>
              </li>
              <li>
                Please present this voucher along with a valid government photo ID / passport at
                check-in.
              </li>
              <li>
                Standard hotel check-in / check-out policies and local city taxes (if applicable)
                apply.
              </li>
            </ul>
          </div>
        </div>

        {/* 7 World Wonders (static, edge-to-edge) & Blue Emergency Contact Footer */}
        <div className="-mx-5 mt-3 sm:-mx-8">
          <div className="w-full" dangerouslySetInnerHTML={{ __html: SKYLINE_SVG_MARKUP }} />
          <div className="bg-slate-500 px-4 py-3 text-center text-[13.5px] font-bold tracking-wide text-white sm:text-[15px]">
            Emergency Contact No :{' '}
            <span className="font-bold text-white">{EMERGENCY_CONTACT}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
