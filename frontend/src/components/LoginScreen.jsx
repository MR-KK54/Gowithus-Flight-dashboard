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
import {
  checkRegistrationApprovalStatus,
  getRememberMePreference,
  resetPasswordWithOtp,
  sendForgotPasswordOtp,
  sendRegistrationOtp,
  setRememberMePreference,
  verifyRegistrationOtp,
} from '../lib/supabase'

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
  const [authMode, setAuthMode] = useState('signin') // 'signin' | 'register' | 'forgot' | 'pending_approval'
  const [pendingApprovalInfo, setPendingApprovalInfo] = useState(null)

  useEffect(() => {
    if (authMode !== 'pending_approval' || !pendingApprovalInfo?.email || pendingApprovalInfo?.rejected) {
      return undefined
    }
    let cancelled = false
    const checkStatus = async () => {
      try {
        const res = await checkRegistrationApprovalStatus(pendingApprovalInfo.email)
        if (cancelled) return
        if (res?.status === 'approved') {
          if (pendingApprovalInfo.password && onSignIn) {
            await onSignIn(pendingApprovalInfo.email, pendingApprovalInfo.password)
          } else {
            setAuthMode('signin')
          }
        } else if (res?.status === 'rejected') {
          setPendingApprovalInfo((prev) => (prev ? { ...prev, rejected: true } : prev))
        }
      } catch {
        // Ignore transient polling error
      }
    }
    const intervalId = window.setInterval(checkStatus, 4000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [authMode, pendingApprovalInfo, onSignIn])
  const [regGivenName, setRegGivenName] = useState('')
  const [regSurname, setRegSurname] = useState('')
  const [regEmail, setRegEmail] = useState('')
  const [regContactNo, setRegContactNo] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [regStep, setRegStep] = useState('form') // 'form' | 'otp'
  const [regOtp, setRegOtp] = useState('')
  const [forgotStep, setForgotStep] = useState('email') // 'email' | 'otp'
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotOtp, setForgotOtp] = useState('')
  const [forgotNewPassword, setForgotNewPassword] = useState('')
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('')
  const [resetMessage, setResetMessage] = useState('')
  const [localError, setLocalError] = useState('')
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

      <section
        className={`grid w-full grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_18px_50px_-15px_rgba(15,23,42,0.14)] ${
          authMode === 'signin' ? 'max-w-[820px] md:grid-cols-2' : 'max-w-[520px]'
        }`}
      >
        {/* Left Column: Zoho-style Sign In / Register / Forgot Password Form */}
        <div className="flex flex-col justify-center p-8 sm:p-10">
          <div className="mb-5">
            <img
              src={branding.logoUrl}
              alt={branding.companyName}
              className="h-9 w-auto max-w-[150px] object-contain"
            />
          </div>

          <div className="mb-5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {authMode === 'register'
                ? 'Register'
                : authMode === 'pending_approval'
                  ? 'Pending Admin Approval'
                  : authMode === 'forgot'
                    ? 'Reset password'
                    : 'Sign in'}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {authMode === 'register'
                ? regStep === 'otp'
                  ? `Enter the 6-digit OTP sent to ${regEmail}`
                  : 'Verify your email with OTP to create your account'
                : authMode === 'pending_approval'
                  ? 'Your registration has been submitted for Admin review'
                  : authMode === 'forgot'
                    ? forgotStep === 'email'
                      ? 'Enter your email address to receive a 6-digit OTP'
                      : `Enter the 6-digit OTP sent to ${forgotEmail}`
                    : `to access ${branding.companyName}`}
            </p>
          </div>

          {configurationError ? (
            <div
              role="alert"
              className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
            >
              Authentication is not configured. Set the Supabase URL and publishable key before
              opening the dashboard.
            </div>
          ) : authMode === 'forgot' ? (
            forgotStep === 'email' ? (
              <form
                key="forgot-email-form"
                autoComplete="off"
                className="space-y-3.5"
                onSubmit={async (e) => {
                  e.preventDefault()
                  setLocalError('')
                  setResetMessage('')
                  setIsSubmitting(true)
                  try {
                    await sendForgotPasswordOtp(forgotEmail)
                    setForgotStep('otp')
                    setResetMessage(`6-digit OTP sent to ${forgotEmail.trim()}. Check your Inbox.`)
                  } catch (err) {
                    setLocalError(err?.message || 'Failed to send OTP.')
                  } finally {
                    setIsSubmitting(false)
                  }
                }}
              >
                <input
                  type="email"
                  required
                  autoComplete="off"
                  name="forgot_email_no_autofill"
                  readOnly
                  onFocus={(e) => {
                    e.currentTarget.readOnly = false
                  }}
                  placeholder="Enter your email address"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
                {localError && (
                  <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {localError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB] disabled:opacity-60"
                >
                  {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  <span>{isSubmitting ? 'Sending OTP…' : 'Send OTP'}</span>
                </button>
                <div className="pt-0.5 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin')
                      setLocalError('')
                      setResetMessage('')
                    }}
                    className="text-xs font-medium text-[#159AFF] hover:underline"
                  >
                    Back to Sign in
                  </button>
                </div>
              </form>
            ) : (
              <form
                key="forgot-otp-form"
                autoComplete="off"
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault()
                  setLocalError('')
                  setResetMessage('')
                  if (forgotNewPassword !== forgotConfirmPassword) {
                    setLocalError('Passwords do not match.')
                    return
                  }
                  setIsSubmitting(true)
                  try {
                    await resetPasswordWithOtp(forgotEmail, forgotOtp, forgotNewPassword)
                    setForgotOtp('')
                    setForgotNewPassword('')
                    setForgotConfirmPassword('')
                    setForgotStep('email')
                    setAuthMode('signin')
                    setResetMessage('Password updated! You can now sign in with your new password.')
                  } catch (err) {
                    setLocalError(err?.message || 'Invalid OTP or failed to reset password.')
                  } finally {
                    setIsSubmitting(false)
                  }
                }}
              >
                <input
                  type="text"
                  required
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="Enter 6-digit OTP"
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, ''))}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3.5 py-2.5 text-sm tracking-widest text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="relative">
                    <input
                      type="text"
                      style={showPassword ? undefined : { WebkitTextSecurity: 'disc' }}
                      required
                      minLength={6}
                      autoComplete="off"
                      placeholder="New password"
                      value={forgotNewPassword}
                      onChange={(e) => setForgotNewPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] py-2 pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      style={showPassword ? undefined : { WebkitTextSecurity: 'disc' }}
                      required
                      minLength={6}
                      autoComplete="off"
                      placeholder="Confirm password"
                      value={forgotConfirmPassword}
                      onChange={(e) => setForgotConfirmPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] py-2 pl-3 pr-9 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {resetMessage && (
                  <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                    {resetMessage}
                  </p>
                )}
                {localError && (
                  <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {localError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB] disabled:opacity-60"
                >
                  {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  <span>{isSubmitting ? 'Resetting…' : 'Verify OTP & Reset Password'}</span>
                </button>
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      setLocalError('')
                      setResetMessage('')
                      try {
                        await sendForgotPasswordOtp(forgotEmail)
                        setResetMessage(`New OTP sent to ${forgotEmail.trim()}.`)
                      } catch (err) {
                        setLocalError(err?.message || 'Failed to resend OTP.')
                      }
                    }}
                    className="font-medium text-[#159AFF] hover:underline"
                  >
                    Resend OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotStep('email')
                      setLocalError('')
                      setResetMessage('')
                    }}
                    className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                  >
                    Change Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('signin')
                      setLocalError('')
                      setResetMessage('')
                    }}
                    className="font-medium text-[#159AFF] hover:underline"
                  >
                    Back to Sign in
                  </button>
                </div>
              </form>
            )
          ) : authMode === 'pending_approval' ? (
            <div className="space-y-4">
              <div
                className={`rounded-xl border p-4 ${
                  pendingApprovalInfo?.rejected
                    ? 'border-red-200 bg-red-50/70'
                    : 'border-amber-200 bg-amber-50/70'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      pendingApprovalInfo?.rejected
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div className="space-y-1 text-xs text-slate-700">
                    <p className="font-bold text-slate-900">
                      {pendingApprovalInfo?.rejected
                        ? 'Registration Declined'
                        : 'Waiting for Super Admin Approval'}
                    </p>
                    <p className="leading-relaxed text-slate-600">
                      {pendingApprovalInfo?.rejected
                        ? 'Your registration request was declined by the Admin. Please contact the Admin if you need access.'
                        : 'Your email has been verified and an approval request has been sent to the Admin. Once approved, you will be automatically redirected to your dashboard.'}
                    </p>
                  </div>
                </div>
                {pendingApprovalInfo && (
                  <div className="mt-3 space-y-1 rounded-lg border border-amber-200/80 bg-white px-3 py-2.5 text-xs text-slate-700">
                    <p>
                      <span className="font-semibold text-slate-500">Name:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {pendingApprovalInfo.fullName}
                      </span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-500">Email:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {pendingApprovalInfo.email}
                      </span>
                    </p>
                    {pendingApprovalInfo.contactNo && (
                      <p>
                        <span className="font-semibold text-slate-500">Mobile:</span>{' '}
                        <span className="font-semibold text-slate-900">
                          {pendingApprovalInfo.contactNo}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingApprovalInfo(null)
                  setResetMessage('')
                  setLocalError('')
                  setAuthMode('signin')
                }}
                className="flex w-full items-center justify-center rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB]"
              >
                Back to Sign in
              </button>
            </div>
          ) : authMode === 'register' ? (
            regStep === 'otp' ? (
              <form
                key="register-otp-form"
                autoComplete="off"
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault()
                  setLocalError('')
                  setResetMessage('')
                  setIsSubmitting(true)
                  try {
                    const submittedFullName = [regGivenName.trim(), regSurname.trim()]
                      .filter(Boolean)
                      .join(' ')
                      .trim()
                    const submittedEmail = regEmail.trim().toLowerCase()
                    const submittedContactNo = regContactNo.trim()
                    await verifyRegistrationOtp({
                      givenName: regGivenName,
                      surname: regSurname,
                      email: regEmail,
                      contactNo: regContactNo,
                      otp: regOtp,
                    })
                    setPendingApprovalInfo({
                      fullName: submittedFullName || submittedEmail,
                      email: submittedEmail,
                      contactNo: submittedContactNo,
                      password: regPassword,
                      rejected: false,
                    })
                    setRegGivenName('')
                    setRegSurname('')
                    setRegEmail('')
                    setRegContactNo('')
                    setRegPassword('')
                    setRegOtp('')
                    setRegStep('form')
                    setResetMessage('')
                    setAuthMode('pending_approval')
                  } catch (err) {
                    setLocalError(err?.message || 'Invalid OTP or registration failed.')
                  } finally {
                    setIsSubmitting(false)
                  }
                }}
              >
                <input
                  type="text"
                  required
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="Enter 6-digit OTP"
                  value={regOtp}
                  onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, ''))}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3.5 py-2.5 text-sm tracking-widest text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
                {resetMessage && (
                  <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                    {resetMessage}
                  </p>
                )}
                {localError && (
                  <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {localError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB] disabled:opacity-60"
                >
                  {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                  <span>{isSubmitting ? 'Verifying…' : 'Verify OTP & Create Account'}</span>
                </button>
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={async () => {
                      setLocalError('')
                      setResetMessage('')
                      try {
                        await sendRegistrationOtp({
                          givenName: regGivenName,
                          surname: regSurname,
                          email: regEmail,
                          contactNo: regContactNo,
                          password: regPassword,
                        })
                        setResetMessage(`New OTP sent to ${regEmail.trim()}.`)
                      } catch (err) {
                        setLocalError(err?.message || 'Failed to resend OTP.')
                      }
                    }}
                    className="font-medium text-[#159AFF] hover:underline"
                  >
                    Resend OTP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegStep('form')
                      setLocalError('')
                      setResetMessage('')
                    }}
                    className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                  >
                    Edit Details
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegStep('form')
                      setAuthMode('signin')
                      setLocalError('')
                      setResetMessage('')
                    }}
                    className="font-medium text-[#159AFF] hover:underline"
                  >
                    Back to Sign in
                  </button>
                </div>
              </form>
            ) : (
            <form
              key="register-form"
              autoComplete="off"
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault()
                setLocalError('')
                setResetMessage('')
                if (
                  !regGivenName.trim() ||
                  !regSurname.trim() ||
                  !regEmail.trim() ||
                  !regContactNo.trim() ||
                  !regPassword.trim()
                ) {
                  setLocalError('Please fill in all registration details (First name, Last name, Email, Mobile no, and Password).')
                  return
                }
                if (regPassword.length < 6) {
                  setLocalError('Password must be at least 6 characters.')
                  return
                }
                setIsSubmitting(true)
                try {
                  await sendRegistrationOtp({
                    givenName: regGivenName,
                    surname: regSurname,
                    email: regEmail,
                    contactNo: regContactNo,
                    password: regPassword,
                  })
                  setRegOtp('')
                  setRegStep('otp')
                  setResetMessage(`6-digit OTP sent to ${regEmail.trim()}. Check your Inbox.`)
                } catch (err) {
                  setLocalError(err?.message || 'Failed to send OTP.')
                } finally {
                  setIsSubmitting(false)
                }
              }}
            >
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  autoComplete="off"
                  name="reg_given_name"
                  placeholder="First name"
                  value={regGivenName}
                  onChange={(e) => setRegGivenName(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
                <input
                  type="text"
                  required
                  autoComplete="off"
                  name="reg_surname"
                  placeholder="Last name"
                  value={regSurname}
                  onChange={(e) => setRegSurname(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="email"
                  required
                  autoComplete="off"
                  name="reg_email_no_autofill"
                  readOnly
                  onFocus={(e) => {
                    e.currentTarget.readOnly = false
                  }}
                  placeholder="Email address"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
                <input
                  type="tel"
                  required
                  autoComplete="off"
                  name="reg_mobile_no_autofill"
                  placeholder="Mobile no"
                  value={regContactNo}
                  onChange={(e) => setRegContactNo(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
                />
              </div>
              <div className="relative">
                <input
                  type="text"
                  style={showPassword ? undefined : { WebkitTextSecurity: 'disc' }}
                  required
                  minLength={6}
                  autoComplete="off"
                  name="reg_pass_field"
                  placeholder="Create password (min 6 chars)"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] py-2 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#159AFF] focus:bg-white"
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
              {localError && (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {localError}
                </p>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-[#159AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0D89EB] disabled:opacity-60"
              >
                {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                <span>{isSubmitting ? 'Sending OTP…' : 'Register'}</span>
              </button>
              <div className="pt-0.5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setRegStep('form')
                    setAuthMode('signin')
                    setLocalError('')
                    setResetMessage('')
                  }}
                  className="text-xs font-medium text-[#159AFF] hover:underline"
                >
                  Back to Sign in
                </button>
              </div>
            </form>
            )
          ) : (
            <form key="signin-form" autoComplete="off" className="space-y-4" onSubmit={handleSubmit}>
              <input
                type="email"
                autoComplete="off"
                name="login_email_no_pm"
                required
                placeholder="Email address"
                value={email}
                onChange={handleEmailChange}
                className="w-full rounded-md border border-slate-200 bg-[#F4F5F7] px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#159AFF] focus:bg-white"
              />

              <div className="relative">
                <input
                  type="text"
                  style={showPassword ? undefined : { WebkitTextSecurity: 'disc' }}
                  autoComplete="off"
                  name="login_pass_no_pm"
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
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('forgot')
                    setForgotStep('email')
                    setForgotEmail('')
                    setForgotOtp('')
                    setForgotNewPassword('')
                    setForgotConfirmPassword('')
                    setLocalError('')
                    setResetMessage('')
                  }}
                  className="text-xs font-medium text-[#159AFF] hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              {resetMessage && (
                <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                  {resetMessage}
                </p>
              )}

              {(localError || error) && (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {localError || error}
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

              <div className="pt-0.5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register')
                    setRegStep('form')
                    setRegOtp('')
                    setRegGivenName('')
                    setRegSurname('')
                    setRegEmail('')
                    setRegContactNo('')
                    setRegPassword('')
                    setLocalError('')
                    setResetMessage('')
                  }}
                  className="text-xs font-medium text-[#159AFF] hover:underline"
                >
                  New user? Register
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right Column: Clean Travel Desk Auto-Sliding Showcase Panel (Login only) */}
        {authMode === 'signin' && (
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
        )}
      </section>

      <footer className="text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} {branding.companyName}. All Rights Reserved.
      </footer>
    </main>
  )
}
