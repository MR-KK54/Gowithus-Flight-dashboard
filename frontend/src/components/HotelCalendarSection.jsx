import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Hotel,
  MapPin,
  MoreVertical,
  Pencil,
  Printer,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import HotelVoucherDocument, { buildHotelVoucherPrintHtml } from './HotelVoucherDocument'

function HotelDateInput({ value, onChange, placeholder = 'DD/MM/YYYY', required = false }) {
  const pickerRef = useRef(null)
  const isoVal = (() => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((value || '').trim())
    return m ? `${m[3]}-${m[2]}-${m[1]}` : ''
  })()

  return (
    <div className="relative flex items-center">
      <input
        type="text"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={10}
        className="h-[34px] w-full rounded-lg border border-slate-300 bg-white pl-3 pr-8 text-xs text-slate-800 placeholder-slate-400 focus:border-[#2474E5] focus:outline-none"
      />
      <button
        type="button"
        onClick={() => {
          if (pickerRef.current?.showPicker) {
            pickerRef.current.showPicker()
          } else {
            pickerRef.current?.click()
          }
        }}
        className="absolute right-1.5 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        title="Pick date"
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        value={isoVal}
        onChange={(e) => {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((e.target.value || '').trim())
          if (m) onChange(`${m[3]}/${m[2]}/${m[1]}`)
        }}
        className="pointer-events-none absolute right-0 top-0 h-0 w-0 opacity-0"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  )
}

function parseDdmmyyyy(val) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((val || '').trim())
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2]) - 1
  const year = Number(m[3])
  const d = new Date(year, month, day)
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null
  }
  return d
}

function getTodayDdmmyyyy() {
  const d = new Date()
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

function getCustomerFullName(rec) {
  return [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' ')
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function HotelCalendarSection({
  hotels = [],
  records = [],
  openAddInitially = false,
  onBack,
  onAddHotel,
  onUpdateHotel,
  onDeleteHotel,
}) {
  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedDay, setSelectedDay] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddForm, setShowAddForm] = useState(openAddInitially)
  const [editingHotelId, setEditingHotelId] = useState(null)
  const [openMenu, setOpenMenu] = useState(null) // { ev, top, right }
  const [viewingHotel, setViewingHotel] = useState(null)
  const [voucherHotel, setVoucherHotel] = useState(null)

  useEffect(() => {
    if (!openMenu) return undefined
    const handleOutside = (e) => {
      if (!e.target.closest?.('[data-hotel-menu]')) {
        setOpenMenu(null)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [openMenu])

  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false)
  const [pendingVoucherPrompt, setPendingVoucherPrompt] = useState(null)
  const customerBoxRef = useRef(null)

  const [voucherDate, setVoucherDate] = useState(getTodayDdmmyyyy)
  const [passengerName, setPassengerName] = useState('')
  const [hotelName, setHotelName] = useState('')
  const [hotelAddress, setHotelAddress] = useState('')
  const [hotelContact, setHotelContact] = useState('')
  const [checkInDate, setCheckInDate] = useState('')
  const [checkOutDate, setCheckOutDate] = useState('')
  const [noOfAdults, setNoOfAdults] = useState('')
  const [noOfCnb, setNoOfCnb] = useState('')
  const [noOfCwb, setNoOfCwb] = useState('')
  const [noOfRooms, setNoOfRooms] = useState('')
  const [roomType, setRoomType] = useState('')
  const [mealPlan, setMealPlan] = useState('')
  const [confirmationNo, setConfirmationNo] = useState('')

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  })

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay()
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate()
    const cells = []
    for (let i = firstDay - 1; i >= 0; i--) {
      cells.push({ day: prevMonthDays - i, offset: -1 })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, offset: 0 })
    }
    let nextDay = 1
    while (cells.length % 7 !== 0) {
      cells.push({ day: nextDay++, offset: 1 })
    }
    return cells
  }, [viewYear, viewMonth])

  const hotelsByDay = useMemo(() => {
    const map = {}
    for (const ev of hotels) {
      const dt = parseDdmmyyyy(ev.check_in_date)
      if (dt && dt.getFullYear() === viewYear && dt.getMonth() === viewMonth) {
        const d = dt.getDate()
        if (!map[d]) map[d] = []
        map[d].push(ev)
      }
      const outDt = parseDdmmyyyy(ev.check_out_date)
      if (outDt && outDt.getFullYear() === viewYear && outDt.getMonth() === viewMonth) {
        const rd = outDt.getDate()
        if (!map[rd]) map[rd] = []
        if (!map[rd].some((x) => x.id === ev.id)) {
          map[rd].push(ev)
        }
      }
    }
    return map
  }, [hotels, viewYear, viewMonth])

  const selectedDateLabel = useMemo(() => {
    if (!selectedDay) return ''
    const dd = String(selectedDay).padStart(2, '0')
    const mm = String(viewMonth + 1).padStart(2, '0')
    return `${dd}/${mm}/${viewYear}`
  }, [selectedDay, viewMonth, viewYear])

  const matchingCustomers = useMemo(() => {
    const q = passengerName.trim().toLowerCase()
    const list = records.map((r) => ({
      id: r.id,
      fullName: getCustomerFullName(r),
      passport: r.passport_number || '',
      email: r.email || '',
    }))
    if (!q) return list.slice(0, 8)
    return list
      .filter((c) => {
        const hay = `${c.fullName} ${c.passport} ${c.email}`.toLowerCase()
        return hay.includes(q)
      })
      .slice(0, 8)
  }, [records, passengerName])

  const filteredHotels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return [...hotels]
      .filter((ev) => {
        if (selectedDay) {
          const dt = parseDdmmyyyy(ev.check_in_date)
          const outDt = parseDdmmyyyy(ev.check_out_date)
          const matchIn =
            dt &&
            dt.getFullYear() === viewYear &&
            dt.getMonth() === viewMonth &&
            dt.getDate() === selectedDay
          const matchOut =
            outDt &&
            outDt.getFullYear() === viewYear &&
            outDt.getMonth() === viewMonth &&
            outDt.getDate() === selectedDay
          if (!matchIn && !matchOut) return false
        }
        if (!q) return true
        const hay = [
          ev.passenger_name,
          ev.hotel_name,
          ev.hotel_address,
          ev.hotel_contact,
          ev.check_in_date,
          ev.check_out_date,
          ev.no_of_adults,
          ev.no_of_cnb,
          ev.no_of_cwb,
          ev.no_of_pax,
          ev.no_of_rooms,
          ev.room_type,
          ev.meal_plan,
          ev.confirmation_no,
          ev.booking_ref,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => {
        const da = parseDdmmyyyy(a.check_in_date)?.getTime() || 0
        const db = parseDdmmyyyy(b.check_in_date)?.getTime() || 0
        return da - db
      })
  }, [hotels, selectedDay, viewYear, viewMonth, searchQuery])

  const handlePrevMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const handleToday = () => {
    const now = new Date()
    setViewYear(now.getFullYear())
    setViewMonth(now.getMonth())
    setSelectedDay(null)
  }

  const resetForm = () => {
    setEditingHotelId(null)
    setVoucherDate(getTodayDdmmyyyy())
    setPassengerName('')
    setHotelName('')
    setHotelAddress('')
    setHotelContact('')
    setCheckInDate('')
    setCheckOutDate('')
    setNoOfAdults('')
    setNoOfCnb('')
    setNoOfCwb('')
    setNoOfRooms('')
    setRoomType('')
    setMealPlan('')
    setConfirmationNo('')
    setCustomerDropdownOpen(false)
  }

  const handleEditHotel = (ev) => {
    setEditingHotelId(ev.id)
    setVoucherDate(ev.voucher_date || getTodayDdmmyyyy())
    setPassengerName(ev.passenger_name || '')
    setHotelName(ev.hotel_name || '')
    setHotelAddress(ev.hotel_address || '')
    setHotelContact(ev.hotel_contact || '')
    setCheckInDate(ev.check_in_date || '')
    setCheckOutDate(ev.check_out_date || '')
    setNoOfAdults(ev.no_of_adults || ev.no_of_pax || '')
    setNoOfCnb(ev.no_of_cnb || '')
    setNoOfCwb(ev.no_of_cwb || '')
    setNoOfRooms(ev.no_of_rooms || '')
    setRoomType(ev.room_type || '')
    setMealPlan(ev.meal_plan || '')
    setConfirmationNo(ev.confirmation_no || ev.booking_ref || '')
    setOpenMenu(null)
    setShowAddForm(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const buildHotelPayload = () => ({
    id: editingHotelId || `hotel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    voucher_date: voucherDate.trim() || getTodayDdmmyyyy(),
    passenger_name: passengerName.trim(),
    hotel_name: hotelName.trim(),
    hotel_address: hotelAddress.trim(),
    hotel_contact: hotelContact.trim(),
    check_in_date: checkInDate.trim(),
    check_out_date: checkOutDate.trim(),
    no_of_adults: noOfAdults.trim(),
    no_of_cnb: noOfCnb.trim(),
    no_of_cwb: noOfCwb.trim(),
    no_of_pax: noOfAdults.trim(),
    no_of_rooms: noOfRooms.trim(),
    room_type: roomType.trim(),
    meal_plan: mealPlan.trim(),
    confirmation_no: confirmationNo.trim(),
    booking_ref: confirmationNo.trim(),
    created_at: new Date().toISOString(),
  })

  const handleCreateHotel = (e, openVoucherAfter = false) => {
    e.preventDefault()
    if (!passengerName.trim() || !hotelName.trim() || !checkInDate.trim()) return
    const payload = buildHotelPayload()
    if (editingHotelId && onUpdateHotel) {
      onUpdateHotel(payload)
    } else {
      onAddHotel?.(payload)
    }
    resetForm()
    setShowAddForm(false)
    if (openVoucherAfter) {
      setVoucherHotel(payload)
    } else {
      setPendingVoucherPrompt(payload)
    }
  }

  const handlePrintVoucher = (voucher) => {
    const win = window.open('', '_blank', 'width=850,height=900')
    if (!win) return
    const logoUrl = `${window.location.origin}/gowithus-logo.png`
    win.document.write(buildHotelVoucherPrintHtml(voucher, logoUrl))
    win.document.close()
  }

  return (
    <div className="space-y-5">
      {/* Add / Edit Hotel Booking Form */}
      {showAddForm && (
        <section className="rounded-xl border border-blue-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-sm font-bold text-slate-900">
              {editingHotelId ? 'Edit Hotel Booking' : 'Add Hotel Booking'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false)
                setEditingHotelId(null)
              }}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form
            onSubmit={(e) => handleCreateHotel(e, false)}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {/* Searchable Customer / Guest Name */}
            <div className="relative" ref={customerBoxRef}>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Customer / Guest Name *
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={passengerName}
                  onFocus={() => {
                    if (records.length > 0) setCustomerDropdownOpen(true)
                  }}
                  onBlur={() => {
                    setTimeout(() => setCustomerDropdownOpen(false), 150)
                  }}
                  onChange={(e) => {
                    setPassengerName(e.target.value)
                    if (records.length > 0) setCustomerDropdownOpen(true)
                  }}
                  placeholder="Search customer or type guest name..."
                  className="h-[34px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-7 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
                {passengerName && (
                  <button
                    type="button"
                    onClick={() => {
                      setPassengerName('')
                      setCustomerDropdownOpen(true)
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear guest name"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {customerDropdownOpen && matchingCustomers.length > 0 && (
                <ul className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                  {matchingCustomers.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          setPassengerName(c.fullName)
                          setCustomerDropdownOpen(false)
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-blue-50"
                      >
                        <span className="truncate font-semibold text-slate-800">
                          {c.fullName}
                        </span>
                        {c.passport && (
                          <span className="shrink-0 font-mono text-[10px] text-slate-500">
                            {c.passport}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Hotel Name *
              </label>
              <input
                type="text"
                required
                value={hotelName}
                onChange={(e) => setHotelName(e.target.value)}
                placeholder="e.g. BEST WESTERN PREMIER"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Voucher Date
              </label>
              <HotelDateInput
                value={voucherDate}
                onChange={setVoucherDate}
                placeholder="DD/MM/YYYY"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Hotel Address
              </label>
              <input
                type="text"
                value={hotelAddress}
                onChange={(e) => setHotelAddress(e.target.value)}
                placeholder="e.g. Gut Kronsberg 1, Hannover, 30539"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Hotel Contact
              </label>
              <input
                type="text"
                value={hotelContact}
                onChange={(e) => setHotelContact(e.target.value)}
                placeholder="e.g. +49 511 8740"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Check-in Date *
              </label>
              <HotelDateInput
                value={checkInDate}
                onChange={setCheckInDate}
                placeholder="DD/MM/YYYY"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Check-out Date
              </label>
              <HotelDateInput
                value={checkOutDate}
                onChange={setCheckOutDate}
                placeholder="DD/MM/YYYY"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Confirmation No
              </label>
              <input
                type="text"
                value={confirmationNo}
                onChange={(e) => setConfirmationNo(e.target.value)}
                placeholder="e.g. BK051579/1"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4 lg:col-span-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  No of Adults
                </label>
                <input
                  type="text"
                  value={noOfAdults}
                  onChange={(e) => setNoOfAdults(e.target.value)}
                  placeholder="e.g. 02"
                  className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  No of CNB
                </label>
                <input
                  type="text"
                  value={noOfCnb}
                  onChange={(e) => setNoOfCnb(e.target.value)}
                  placeholder="e.g. 0"
                  className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  No of CWB
                </label>
                <input
                  type="text"
                  value={noOfCwb}
                  onChange={(e) => setNoOfCwb(e.target.value)}
                  placeholder="e.g. 0"
                  className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  No of Rooms
                </label>
                <input
                  type="text"
                  value={noOfRooms}
                  onChange={(e) => setNoOfRooms(e.target.value)}
                  placeholder="e.g. 01 Room"
                  className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Room Type
              </label>
              <input
                type="text"
                value={roomType}
                onChange={(e) => setRoomType(e.target.value)}
                placeholder="e.g. Deluxe Double Room"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Meal Plan
              </label>
              <input
                type="text"
                value={mealPlan}
                onChange={(e) => setMealPlan(e.target.value)}
                placeholder="e.g. Breakfast"
                className="h-[34px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="h-[34px] rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-[34px] rounded-lg bg-[#2474E5] px-4 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {editingHotelId ? 'Update Hotel' : 'Save Hotel'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Month Calendar Grid */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#2474E5]">
              <Hotel className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Hotel Calendar — {monthLabel}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (showAddForm) {
                  setShowAddForm(false)
                  setEditingHotelId(null)
                } else {
                  resetForm()
                  setShowAddForm(true)
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Hotel'}</span>
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#1d63dc] to-[#2b7fff] px-4 py-2.5 text-white shadow-xs">
          <span className="inline-flex items-center gap-2 text-sm font-bold tracking-wide">
            <Hotel className="h-4 w-4" />
            {monthLabel}
          </span>

          <div className="inline-flex items-center overflow-hidden rounded-lg border border-white/25 bg-white/10 divide-x divide-white/20">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mb-1.5 grid grid-cols-7 gap-2 text-center text-[10.5px] font-bold uppercase tracking-widest text-slate-400">
          {WEEKDAYS.map((w, i) => (
            <div
              key={w}
              className={`py-1 ${i === 0 || i === 6 ? 'text-sky-600/80' : 'text-slate-400'}`}
            >
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-2">
          {calendarCells.map((cell, idx) => {
            const { day, offset } = cell
            if (offset !== 0) {
              const targetDate = new Date(viewYear, viewMonth + offset, day)
              return (
                <button
                  key={`adj-${offset}-${day}-${idx}`}
                  type="button"
                  onClick={() => {
                    setViewYear(targetDate.getFullYear())
                    setViewMonth(targetDate.getMonth())
                    setSelectedDay(day)
                  }}
                  className="flex min-h-[92px] w-full flex-col rounded-xl border border-slate-100/80 bg-slate-50/50 p-2 text-left opacity-55 transition hover:border-slate-200 hover:bg-slate-50 hover:opacity-80"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-semibold text-slate-400">
                    {day}
                  </span>
                </button>
              )
            }
            const dayHotels = hotelsByDay[day] || []
            const isToday =
              day === today.getDate() &&
              viewMonth === today.getMonth() &&
              viewYear === today.getFullYear()
            const isSelected = selectedDay === day
            const cellDate = new Date(viewYear, viewMonth, day)
            const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
            const isPastDay = cellDate < todayStart

            return (
              <button
                key={`day-${day}`}
                type="button"
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`flex min-h-[92px] w-full flex-col rounded-xl border p-2 text-left transition focus:outline-none ${
                  isSelected
                    ? 'border-[#1d6ce0] bg-blue-50/90 shadow-sm ring-2 ring-[#1d6ce0]/30'
                    : isToday
                      ? 'border-[#1d6ce0] border-t-[3px] bg-sky-50/50 shadow-xs'
                      : dayHotels.length > 0
                        ? 'border-sky-200/90 border-t-[3px] border-t-[#2474E5] bg-white shadow-2xs hover:bg-sky-50/30'
                        : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${
                      isToday
                        ? 'bg-[#1d6ce0] text-white shadow-2xs'
                        : isSelected
                          ? 'bg-blue-100 text-[#1d6ce0]'
                          : 'text-slate-800'
                    }`}
                  >
                    {day}
                  </span>
                  {isToday && (
                    <span className="rounded-full bg-[#1d6ce0]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#1d6ce0]">
                      Today
                    </span>
                  )}
                </div>
                <div className="mt-1.5 w-full space-y-1">
                  {dayHotels.slice(0, 2).map((ev) => (
                    <div
                      key={`${ev.id}-${day}`}
                      className={`flex items-center justify-between gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                        isPastDay
                          ? 'border-[#DFC5A6] bg-[#F5E6D3] text-[#7C4A21]'
                          : isToday
                            ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                            : 'border-amber-300 bg-amber-100 text-amber-900'
                      }`}
                      title={`${ev.passenger_name || ev.hotel_name}${ev.city ? ` • ${ev.city}` : ''}`}
                    >
                      <span className="truncate">{ev.passenger_name || ev.hotel_name}</span>
                      {ev.city && (
                        <span className="shrink-0 font-mono text-[8.5px] font-bold opacity-80">
                          {ev.city.slice(0, 3).toUpperCase()}
                        </span>
                      )}
                    </div>
                  ))}
                  {dayHotels.length > 2 && (
                    <div className="px-1 text-[9.5px] font-semibold text-[#1d6ce0]">
                      +{dayHotels.length - 2} more
                    </div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Hotel Bookings List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">Hotel Bookings</h3>
            {selectedDateLabel && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-200"
              >
                <span>Date: {selectedDateLabel}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guest, hotel, date..."
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 focus:border-[#2474E5] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredHotels.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
            No hotel bookings found. Click &ldquo;Add Hotel&rdquo; to schedule a new hotel booking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] table-fixed border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="w-[20%] px-3 py-2.5">Customer / Guest</th>
                  <th className="w-[22%] px-3 py-2.5">Hotel</th>
                  <th className="w-[12%] px-3 py-2.5">Check-in</th>
                  <th className="w-[12%] px-3 py-2.5">Check-out</th>
                  <th className="w-[22%] px-3 py-2.5">Confirmation / Details</th>
                  <th className="w-[12%] px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHotels.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {ev.passenger_name || 'Guest'}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#2474E5]">
                        <MapPin className="h-3 w-3" />
                        {ev.hotel_name || ev.location || '—'}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-700">
                      {ev.check_in_date || '—'}
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-700">
                      {ev.check_out_date || '—'}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      <div className="space-y-0.5">
                        {(ev.confirmation_no || ev.booking_ref) && (
                          <span className="inline-block rounded bg-[#fff200] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0b2d6b]">
                            {ev.confirmation_no || ev.booking_ref}
                          </span>
                        )}
                        {(ev.room_type || ev.meal_plan) && (
                          <p className="text-[11px] text-slate-500">
                            {[ev.room_type, ev.meal_plan].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setVoucherHotel(ev)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1d6ce0] hover:bg-blue-100"
                        >
                          <FileText className="h-3 w-3" />
                          <span>Voucher</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewingHotel(ev)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Details
                        </button>
                        <div data-hotel-menu>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              const rect = e.currentTarget.getBoundingClientRect()
                              setOpenMenu((prev) =>
                                prev?.ev?.id === ev.id
                                  ? null
                                  : {
                                      ev,
                                      top:
                                        rect.bottom + 110 > window.innerHeight
                                          ? Math.max(8, rect.top - 105)
                                          : rect.bottom + 6,
                                      right: Math.max(8, window.innerWidth - rect.right),
                                    }
                              )
                            }}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                              openMenu?.ev?.id === ev.id
                                ? 'border-blue-200 bg-blue-50 text-[#1d4ed8] shadow-2xs'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                            title="More actions"
                            aria-label="More actions"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Hotel Details Modal */}
      {viewingHotel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">Hotel Details</h3>
              <button
                type="button"
                onClick={() => setViewingHotel(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Customer / Guest</dt>
                <dd className="text-right font-semibold text-slate-900">
                  {viewingHotel.passenger_name || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Hotel Name</dt>
                <dd className="text-right font-semibold text-slate-900">
                  {viewingHotel.hotel_name || '—'}
                </dd>
              </div>
              {viewingHotel.hotel_address && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Address</dt>
                  <dd className="text-right text-slate-700">{viewingHotel.hotel_address}</dd>
                </div>
              )}
              {viewingHotel.hotel_contact && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Contact</dt>
                  <dd className="text-right text-slate-700">{viewingHotel.hotel_contact}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Check-in Date</dt>
                <dd className="font-semibold text-slate-900">
                  {viewingHotel.check_in_date || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Check-out Date</dt>
                <dd className="font-semibold text-slate-900">
                  {viewingHotel.check_out_date || '—'}
                </dd>
              </div>
              {(viewingHotel.no_of_adults || viewingHotel.no_of_pax) && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">No of Adults</dt>
                  <dd className="font-semibold text-slate-900">
                    {viewingHotel.no_of_adults || viewingHotel.no_of_pax}
                  </dd>
                </div>
              )}
              {viewingHotel.no_of_cnb && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">No of CNB</dt>
                  <dd className="font-semibold text-slate-900">{viewingHotel.no_of_cnb}</dd>
                </div>
              )}
              {viewingHotel.no_of_cwb && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">No of CWB</dt>
                  <dd className="font-semibold text-slate-900">{viewingHotel.no_of_cwb}</dd>
                </div>
              )}
              {viewingHotel.no_of_rooms && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">No of Rooms</dt>
                  <dd className="font-semibold text-slate-900">{viewingHotel.no_of_rooms}</dd>
                </div>
              )}
              {viewingHotel.room_type && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Room Type</dt>
                  <dd className="font-semibold text-slate-900">{viewingHotel.room_type}</dd>
                </div>
              )}
              {viewingHotel.meal_plan && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Meal Plan</dt>
                  <dd className="font-semibold text-slate-900">{viewingHotel.meal_plan}</dd>
                </div>
              )}
              {(viewingHotel.confirmation_no || viewingHotel.booking_ref) && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Confirmation No</dt>
                  <dd className="rounded bg-[#fff200] px-1.5 py-0.5 font-mono font-bold text-[#0b2d6b]">
                    {viewingHotel.confirmation_no || viewingHotel.booking_ref}
                  </dd>
                </div>
              )}
            </dl>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setViewingHotel(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected = viewingHotel
                  setViewingHotel(null)
                  setVoucherHotel(selected)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>View Voucher</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hotel Voucher Preview Modal */}
      {voucherHotel && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 sm:p-6">
          <div className="w-full max-w-[820px] rounded-2xl bg-slate-100 p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 text-[#1d6ce0]">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Hotel Voucher Preview</h3>
                  <p className="text-[11px] text-slate-500">
                    {voucherHotel.passenger_name} — {voucherHotel.hotel_name}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintVoucher(voucherHotel)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVoucherHotel(null)}
                  className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                  aria-label="Close voucher preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <HotelVoucherDocument voucher={voucherHotel} />
          </div>
        </div>
      )}
      {openMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenMenu(null)}
          />
          <div
            data-hotel-menu
            style={{ top: openMenu.top, right: openMenu.right }}
            className="animate-three-dots-menu fixed z-50 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                const target = openMenu.ev
                setOpenMenu(null)
                handleEditHotel(target)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5 text-slate-500" />
              <span>Edit</span>
            </button>
            {onDeleteHotel && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    const target = openMenu.ev
                    setOpenMenu(null)
                    onDeleteHotel(target.id)
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-red-600 transition hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {pendingVoucherPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#2474E5]">
                  <FileText className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Hotel Saved</h3>
                  <p className="text-xs text-slate-500">
                    {pendingVoucherPrompt.passenger_name} • {pendingVoucherPrompt.hotel_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingVoucherPrompt(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-slate-600">
              Do you want to download the Hotel Voucher now?
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingVoucherPrompt(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Not Now
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingVoucherPrompt
                  setPendingVoucherPrompt(null)
                  handlePrintVoucher(target)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Voucher</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
