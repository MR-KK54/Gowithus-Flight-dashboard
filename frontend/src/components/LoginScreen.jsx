import { useEffect, useState } from 'react'
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  FileBadge2,
  FileCheck2,
  LoaderCircle,
  Plane,
  ShieldCheck,
} from 'lucide-react'
import { getRememberMePreference, setRememberMePreference } from '../lib/supabase'

const REMEMBERED_EMAIL_KEY = 'gowithus_remembered_email'
const COMPANY_PROFILE_KEY = 'gowithus_company_profile'

function getSavedCompanyBranding() {
  if (typeof window === 'undefined') {
    return { companyName: 'Go With Us Holidays', logoUrl: '/gowithus-logo.png' }
  }
  try {
    const saved = window.localStorage.getItem(COMPANY_PROFILE_KEY)
    if (saved) {
      const parsed = JSON.parse(saved)
      return {
        companyName: parsed.companyName || 'Go With Us Holidays',
        logoUrl: parsed.logoUrl || '/gowithus-logo.png',
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { companyName: 'Go With Us Holidays', logoUrl: '/gowithus-logo.png' }
}

export default function LoginScreen({ onSignIn, error, configurationError = false }) {
  const branding = getSavedCompanyBranding()
  const [rememberMe, setRememberMe] = useState(() => getRememberMePreference())
  const [email, setEmail] = useState(() => {
    if (typeof window === 'undefined') return 'info@gowithus.in'
    if (!getRememberMePreference()) return ''
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || 'info@gowithus.in'
  })
  const [isEditingEmail, setIsEditingEmail] = useState(() => !email)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [slideIndex, setSlideIndex] = useState(0)

  const showcaseSlides = [
    {
      title: 'Unified Travel Operations',
      description:
        'Manage customer passports, live flight timing alerts, 48h boarding passes, and visa tracking securely in one place.',
      tag: 'Passports • Flights • Visas',
      pill: email.trim() || 'info@gowithus.in',
      LeftIcon: ShieldCheck,
      RightIcon: Plane,
      accentBg: 'bg-[#4F46E5]',
    },
    {
      title: 'Live Flight & 48h Boarding Alerts',
      description:
        'Cross-check flight timings with Google live status and get instant 48-hour boarding pass reminders before departure.',
      tag: 'Real-Time Flight Sync',
      pill: 'On-Time & Delay Monitor',
      LeftIcon: Bell,
      RightIcon: Plane,
      accentBg: 'bg-[#0EA5E9]',
    },
    {
      title: 'Smart Passport OCR & Alerts',
      description:
        'Scan passports with ICAO 9303 MRZ validation and track 6-month expiry dates and customer birthdays automatically.',
      tag: 'Auto OCR • Expiry Watch',
      pill: '6-Month Expiry Guard',
      LeftIcon: FileCheck2,
      RightIcon: CalendarClock,
      accentBg: 'bg-[#F59E0B]',
    },
    {
      title: 'End-to-End Visa Tracking',
      description:
        'Monitor every customer visa from document received through review, application, approval, and collection.',
      tag: '7-Stage Visa Pipeline',
      pill: 'Approved & Ready Alerts',
      LeftIcon: FileBadge2,
      RightIcon: CheckCircle2,
      accentBg: 'bg-[#10B981]',
    },
  ]

  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % 4)
    }, 4000)
    return () => clearInterval(timer)
  }, [])

  const activeSlide = showcaseSlides[slideIndex]
  const SlideLeftIcon = activeSlide.LeftIcon
  const SlideRightIcon = activeSlide.RightIcon

  const handleEmailChange = (event) => {
    const nextEmail = event.target.value
    setEmail(nextEmail)
    if (typeof window !== 'undefined' && rememberMe) {
      window.localStorage.setItem(REMEMBERED_EMAIL_KEY, nextEmail.trim())
    }
  }

  const handleRememberChange = (event) => {
    const checked = event.target.checked
    setRememberMe(checked)
    setRememberMePreference(checked)
    if (typeof window !== 'undefined') {
      if (checked && email.trim()) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim())
      } else if (!checked) {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
      }
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setRememberMePreference(rememberMe)
    if (typeof window !== 'undefined') {
      if (rememberMe && email.trim()) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim())
      } else if (!rememberMe) {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY)
      }
    }
    setIsSubmitting(true)
    try {
      await onSignIn(email, password)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main
      className="flex min-h-screen flex-col items-center justify-between px-4 py-8"
      style={{
        background:
          'linear-gradient(135deg, #f8fafc 0%, #f1f5f9 38%, #ffffff 38%, #f4f6f9 72%, #eef2f6 100%)',
      }}
    >
      <div />

      <section className="grid w-full max-w-[820px] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_18px_50px_-15px_rgba(15,23,42,0.14)] md:grid-cols-2">
        {/* Left Column: Zoho-style Sign In Form */}
        <div className="flex flex-col justify-center p-8 sm:p-10">
          <div className="mb-5">
            <img
              src={branding.logoUrl}
              alt={branding.companyName}
              className="h-9 w-auto max-w-[150px] object-contain"
            />
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h1>
          <p className="mt-1 mb-6 text-sm text-slate-500">
            to access {branding.companyName}
          </p>

          {configurationError ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
            >
              Authentication is not configured. Set the Supabase URL and publishable key before
              opening the dashboard.
            </div>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit}>
              {!isEditingEmail && email.trim() ? (
                <div className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-3.5 py-2.5 text-sm">
                  <span className="truncate font-medium text-slate-800">{email}</span>
                  <button
                    type="button"
                    onClick={() => setIsEditingEmail(true)}
                    className="ml-3 shrink-0 text-xs font-semibold text-[#159AFF] hover:underline"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <input
                  type="email"
                  autoComplete="username"
                  required
                  placeholder="Email address"
                  value={email}
                  onChange={handleEmailChange}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#159AFF] focus:bg-white"
                />
              )}

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Enter password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] py-2.5 pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#159AFF] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={handleRememberChange}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#159AFF] focus:ring-[#159AFF]"
                  />
                  <span>Remember me</span>
                </label>
              </div>

              {error && (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                <span>{isSubmitting ? 'Signing in…' : 'Sign in'}</span>
              </button>
            </form>
          )}
        </div>

        {/* Right Column: Clean Travel Desk Auto-Sliding Showcase Panel */}
        <div className="hidden flex-col items-center justify-center border-l border-slate-100 bg-white p-10 text-center md:flex">
          <div className="relative mb-6 flex h-44 w-56 items-center justify-center">
            {/* Soft Laptop / Travel Card Illustration */}
            <div className="relative flex h-32 w-48 flex-col items-center justify-center rounded-xl border-2 border-slate-600 bg-slate-50 shadow-sm transition-all duration-300">
              <div className="flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1.5 shadow-xs">
                <SlideLeftIcon className="h-4 w-4 text-[#159AFF]" />
                <span className="max-w-[130px] truncate text-[11px] font-semibold text-slate-700">
                  {activeSlide.pill}
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                <SlideRightIcon className="h-3.5 w-3.5 text-[#159AFF]" />
                <span>{activeSlide.tag}</span>
              </div>
            </div>
            {/* Base line of laptop */}
            <div className="absolute bottom-4 h-1.5 w-52 rounded-full bg-slate-600" />
            {/* Floating badges */}
            <div
              className={`absolute left-3 top-2 flex h-9 w-9 items-center justify-center rounded-full text-white shadow-md transition-colors duration-300 ${activeSlide.accentBg}`}
            >
              <SlideLeftIcon className="h-4 w-4" />
            </div>
            <div className="absolute right-4 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#159AFF] text-white shadow-md">
              <SlideRightIcon className="h-4 w-4" />
            </div>
          </div>

          <h2 className="text-base font-bold text-slate-900 transition-opacity duration-300">
            {activeSlide.title}
          </h2>
          <p className="mt-2 min-h-[54px] max-w-[260px] text-xs leading-relaxed text-slate-500">
            {activeSlide.description}
          </p>

          <div className="mt-5 flex items-center gap-1.5">
            {showcaseSlides.map((s, idx) => (
              <button
                key={s.title}
                type="button"
                onClick={() => setSlideIndex(idx)}
                aria-label={`Show slide ${idx + 1}: ${s.title}`}
                className={`h-1.5 rounded-full transition-all ${
                  idx === slideIndex ? 'w-5 bg-[#159AFF]' : 'w-1.5 bg-slate-300 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      <footer className="text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} {branding.companyName}. All Rights Reserved.
      </footer>
    </main>
  )
}
