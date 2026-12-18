import { useState } from 'react'
import { LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react'
import { getRememberMePreference, setRememberMePreference } from '../lib/supabase'

const REMEMBERED_EMAIL_KEY = 'gowithus_remembered_email'

export default function LoginScreen({ onSignIn, error, configurationError = false }) {
  const [rememberMe, setRememberMe] = useState(() => getRememberMePreference())
  const [email, setEmail] = useState(() => {
    if (typeof window === 'undefined') return 'info@gowithus.in'
    if (!getRememberMePreference()) return ''
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || 'info@gowithus.in'
  })
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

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
      if (rememberMe) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim())
      } else {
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
    <main className="flex min-h-screen items-center justify-center bg-[#F3F8FD] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-sky-100 bg-white p-7 shadow-lg sm:p-9">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-[#00529B]">
            {configurationError ? <ShieldCheck className="h-6 w-6" /> : <LockKeyhole className="h-6 w-6" />}
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#00529B]">Go With Us Holidays</h1>
            <p className="text-sm text-slate-500">Passport &amp; travel dashboard</p>
          </div>
        </div>

        {configurationError ? (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Authentication is not configured. Set the Supabase URL and publishable key before opening the dashboard.
          </div>
        ) : (
          <>
            <h2 className="mb-1 text-lg font-bold text-slate-900">Team sign in</h2>
            <p className="mb-6 text-sm text-slate-500">
              Access is limited to accounts invited by your team administrator.
            </p>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <label className="block text-sm font-semibold text-slate-700">
                Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={handleEmailChange}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="block text-sm font-semibold text-slate-700">
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600 select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={handleRememberChange}
                  className="h-4 w-4 rounded border-slate-300 text-[#00529B] focus:ring-sky-500"
                />
                <span>Remember me (save username)</span>
              </label>
              {error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#00529B] px-4 py-2.5 font-semibold text-white transition hover:bg-[#003f78] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}
