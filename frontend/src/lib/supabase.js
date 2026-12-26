import { createClient } from '@supabase/supabase-js'

const runtimeConfig = typeof window === 'undefined' ? {} : window.__GOWITHUS_CONFIG__ || {}
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  runtimeConfig.supabaseUrl ||
  'https://veyiistgxpjwbjgxgyzg.supabase.co'
const supabaseKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  runtimeConfig.supabasePublishableKey ||
  'sb_publishable_Brh4gAMMD6imhBYvG8YwXw_wZRWMPal'

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey)

const REMEMBER_ME_KEY = 'gowithus_remember_me'

export function getRememberMePreference() {
  if (typeof window === 'undefined') return true
  return window.localStorage.getItem(REMEMBER_ME_KEY) !== 'false'
}

export function setRememberMePreference(remember) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(REMEMBER_ME_KEY, remember ? 'true' : 'false')
}

const authStorage =
  typeof window === 'undefined'
    ? undefined
    : {
        getItem: (key) => window.sessionStorage.getItem(key),
        setItem: (key, value) => {
          window.localStorage.removeItem(key)
          window.sessionStorage.setItem(key, value)
        },
        removeItem: (key) => {
          window.sessionStorage.removeItem(key)
          window.localStorage.removeItem(key)
        },
      }

function getTabId() {
  if (typeof window === 'undefined') return 'ssr'
  let id = window.sessionStorage.getItem('gowithus_tab_id')
  if (!id) {
    id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`
    window.sessionStorage.setItem('gowithus_tab_id', id)
  }
  return id
}

export const TAB_AUTH_STORAGE_KEY = `gowithus-auth-${getTabId()}`

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        storage: authStorage,
        storageKey: TAB_AUTH_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null

export const APP_MODULES = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'customers', label: 'Customers' },
  { id: 'travel', label: 'Air Ticket' },
  { id: 'boarding_pass', label: 'Boarding Pass' },
  { id: 'tour_calendar', label: 'Tour Calendar' },
  { id: 'hotel', label: 'Hotel' },
  { id: 'visa', label: 'Visa' },
  { id: 'flight_report', label: 'Reports' },
]

export const ALL_MODULE_IDS = APP_MODULES.map((m) => m.id)
export const PROFILE_EDIT_PERMISSION = 'profile_edit'

const TEAM_USERS_TABLE = 'team_users'
const TEAM_USERS_STORAGE_KEY = 'gowithus_team_users_v1'

function readLocalTeamUsers() {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(TEAM_USERS_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocalTeamUsers(users) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(TEAM_USERS_STORAGE_KEY, JSON.stringify(users))
  } catch {
    // Ignore storage errors
  }
}

function normalizeTeamUser(row) {
  const email = (row.email || row.user_name || '').trim().toLowerCase()
  const givenName = (row.given_name ?? row.givenName ?? '').trim()
  const surname = (row.surname || '').trim()
  const fullName =
    (row.full_name ?? row.fullName ?? '').trim() ||
    [givenName, surname].filter(Boolean).join(' ').trim() ||
    email
  const role = (row.role || 'staff') === 'super_admin' ? 'super_admin' : 'staff'
  const rawModules = Array.isArray(row.modules) ? row.modules : ALL_MODULE_IDS
  const canEditProfile =
    role === 'super_admin' ||
    Boolean(row.can_edit_profile) ||
    rawModules.includes(PROFILE_EDIT_PERMISSION)
  const modules =
    role === 'super_admin'
      ? [...ALL_MODULE_IDS]
      : rawModules.filter((id) => ALL_MODULE_IDS.includes(id))
  return {
    email,
    given_name: givenName,
    surname,
    full_name: fullName,
    contact_no: (row.contact_no ?? row.contactNo ?? '').trim(),
    role,
    modules,
    can_edit_profile: canEditProfile,
    approved: row.approved !== false,
    updated_at: row.updated_at || new Date().toISOString(),
  }
}

export async function fetchTeamUsers() {
  const localUsers = readLocalTeamUsers().map(normalizeTeamUser).filter((u) => u.email)
  if (!supabase) return { users: localUsers, synced: false }
  const mergedMap = new Map()
  localUsers.forEach((u) => mergedMap.set(u.email, u))

  let syncedFromTable = false
  try {
    const { data, error } = await supabase
      .from(TEAM_USERS_TABLE)
      .select('*')
      .order('created_at', { ascending: true })
    if (!error) {
      syncedFromTable = true
      ;(data || []).forEach((row) => {
        const normalized = normalizeTeamUser(row)
        if (normalized.email) mergedMap.set(normalized.email, normalized)
      })
    }
  } catch {
    // ignore table error
  }

  let syncedFromBackend = false
  const backendEmails = new Set()
  try {
    const resp = await apiFetch('/api/admin/list-users')
    if (resp.ok) {
      const json = await resp.json().catch(() => ({}))
      if (Array.isArray(json.users) && json.users.length > 0) {
        syncedFromBackend = true
        json.users.forEach((row) => {
          const normalized = normalizeTeamUser(row)
          if (normalized.email) {
            backendEmails.add(normalized.email)
            const existing = mergedMap.get(normalized.email)
            mergedMap.set(normalized.email, {
              ...(existing || {}),
              ...normalized,
              modules:
                existing?.modules?.length
                  ? existing.modules
                  : normalized.modules,
            })
          }
        })
      }
    }
  } catch {
    // ignore backend fallback error
  }

  if (syncedFromBackend) {
    for (const em of Array.from(mergedMap.keys())) {
      if (!backendEmails.has(em)) {
        mergedMap.delete(em)
      }
    }
  }

  const merged = Array.from(mergedMap.values())
  writeLocalTeamUsers(merged)
  return { users: merged, synced: syncedFromTable || syncedFromBackend }
}

export async function upsertTeamUser(entry) {
  const normalized = normalizeTeamUser(entry)
  if (!normalized.email) throw new Error('User email is required.')

  const localUsers = readLocalTeamUsers().map(normalizeTeamUser).filter((u) => u.email)
  const idx = localUsers.findIndex((u) => u.email === normalized.email)
  if (idx >= 0) {
    localUsers[idx] = normalized
  } else {
    localUsers.push(normalized)
  }
  writeLocalTeamUsers(localUsers)

  if (!supabase) return { user: normalized, synced: false }
  try {
    const upsertPayload = {
      email: normalized.email,
      given_name: normalized.given_name,
      surname: normalized.surname,
      full_name: normalized.full_name,
      contact_no: normalized.contact_no,
      role: normalized.role,
      modules:
        normalized.can_edit_profile && normalized.role !== 'super_admin'
          ? [...normalized.modules, PROFILE_EDIT_PERMISSION]
          : normalized.modules,
      approved: normalized.approved,
      updated_at: normalized.updated_at,
    }
    let { data, error } = await supabase
      .from(TEAM_USERS_TABLE)
      .upsert(upsertPayload, { onConflict: 'email' })
      .select()
      .single()
    if (error) {
      // Fallback if team_users table does not yet have an 'approved' column
      const { approved: _omit, ...basePayload } = upsertPayload
      const retry = await supabase
        .from(TEAM_USERS_TABLE)
        .upsert(basePayload, { onConflict: 'email' })
        .select()
        .single()
      if (retry.error) return { user: normalized, synced: false }
      return { user: { ...normalizeTeamUser(retry.data), approved: normalized.approved }, synced: true }
    }
    return { user: normalizeTeamUser(data), synced: true }
  } catch {
    return { user: normalized, synced: false }
  }
}

export async function createTeamUser({
  userName,
  email,
  givenName,
  surname,
  contactNo,
  password,
  role = 'staff',
  modules = ALL_MODULE_IDS,
}) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase authentication is not configured.')
  }
  const cleanEmail = (email || userName || '').trim().toLowerCase()
  const cleanGivenName = (givenName || '').trim()
  const cleanSurname = (surname || '').trim()
  const fullName = [cleanGivenName, cleanSurname].filter(Boolean).join(' ').trim() || cleanEmail
  const cleanRole = role === 'super_admin' ? 'super_admin' : 'staff'
  const cleanModules =
    cleanRole === 'super_admin'
      ? [...ALL_MODULE_IDS]
      : (Array.isArray(modules) ? modules : ALL_MODULE_IDS).filter((id) =>
          ALL_MODULE_IDS.includes(id)
        )
  // Try backend Admin API first (auto-confirms user immediately if SUPABASE_SERVICE_ROLE_KEY is set)
  try {
    const adminResp = await apiFetch('/api/admin/create-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        given_name: cleanGivenName,
        surname: cleanSurname,
        full_name: fullName,
        contact_no: (contactNo || '').trim(),
        role: cleanRole,
        modules: cleanModules,
      }),
    })
    if (adminResp.ok) {
      const adminData = await adminResp.json()
      await upsertTeamUser({
        email: cleanEmail,
        given_name: cleanGivenName,
        surname: cleanSurname,
        full_name: fullName,
        contact_no: (contactNo || '').trim(),
        role: cleanRole,
        modules: cleanModules,
      })
      return { ...adminData, needsEmailConfirmation: false }
    }
    if (adminResp.status !== 501 && adminResp.status !== 404 && adminResp.status !== 405) {
      const errJson = await adminResp.json().catch(() => ({}))
      if (errJson.detail) throw new Error(errJson.detail)
    }
  } catch (err) {
    if (err?.message && !/501|not configured|fetch/i.test(err.message)) {
      // Only rethrow real validation/Supabase errors, otherwise fall back to client signUp
      if (!/Failed to fetch|NetworkError/i.test(err.message)) {
        throw err
      }
    }
  }

  const tempClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
  const { data, error } = await tempClient.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: {
        user_name: cleanEmail,
        given_name: cleanGivenName,
        surname: cleanSurname,
        full_name: fullName,
        contact_no: (contactNo || '').trim(),
        role: cleanRole,
        modules: cleanModules,
      },
    },
  })
  if (error) throw error
  if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
    throw new Error(
      'This email already exists in Supabase Auth. Use "Forgot password?" on the Sign in screen or reset the password in Supabase Dashboard → Authentication → Users.'
    )
  }
  await upsertTeamUser({
    email: cleanEmail,
    given_name: cleanGivenName,
    surname: cleanSurname,
    full_name: fullName,
    contact_no: (contactNo || '').trim(),
    role: cleanRole,
    modules: cleanModules,
  })
  return { ...data, needsEmailConfirmation: Boolean(data?.user && !data?.session) }
}

export async function updateTeamUserDetails(oldEmail, entry) {
  const cleanOld = String(oldEmail || entry?.email || '').trim().toLowerCase()
  const cleanNew = String(entry?.email || cleanOld).trim().toLowerCase()
  const cleanGiven = String(entry?.given_name || '').trim()
  const cleanSur = String(entry?.surname || '').trim()
  const computedFullName =
    String(entry?.full_name || '').trim() ||
    [cleanGiven, cleanSur].filter(Boolean).join(' ').trim() ||
    cleanNew
  const saved = await upsertTeamUser({
    ...entry,
    email: cleanNew,
    given_name: cleanGiven,
    surname: cleanSur,
    full_name: computedFullName,
  })
  if (cleanOld && cleanNew && cleanOld !== cleanNew) {
    const localUsers = readLocalTeamUsers()
      .map(normalizeTeamUser)
      .filter((u) => u.email && u.email !== cleanOld)
    writeLocalTeamUsers(localUsers)
    if (supabase) {
      await supabase.from(TEAM_USERS_TABLE).delete().eq('email', cleanOld).catch(() => {})
    }
  }
  try {
    await apiFetch('/api/admin/update-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        old_email: cleanOld,
        email: cleanNew,
        given_name: cleanGiven,
        surname: cleanSur,
        full_name: computedFullName,
        contact_no: entry?.contact_no || '',
        role: entry?.role || 'staff',
        modules: Array.isArray(entry?.modules) ? entry.modules : [],
        approved: entry?.approved !== false,
        smtp_password: entry?.smtp_password || '',
        password: entry?.password || '',
      }),
    })
  } catch {
    // ignore if offline
  }
  return saved
}

export async function sendRegistrationOtp({ givenName, surname, email, contactNo, password }) {
  const cleanEmail = (email || '').trim().toLowerCase()
  const cleanGiven = (givenName || '').trim()
  const cleanSur = (surname || '').trim()
  const fullName = [cleanGiven, cleanSur].filter(Boolean).join(' ').trim() || cleanEmail
  const resp = await apiFetch('/api/auth/register-send-otp', {
    skipAuth: true,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: cleanEmail,
      password,
      given_name: cleanGiven,
      surname: cleanSur,
      full_name: fullName,
      contact_no: (contactNo || '').trim(),
    }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to send registration OTP.')
  return data
}

export async function checkRegistrationApprovalStatus(email) {
  const cleanEmail = (email || '').trim().toLowerCase()
  if (!cleanEmail) return { status: 'unknown' }
  const resp = await apiFetch(
    `/api/auth/approval-status?email=${encodeURIComponent(cleanEmail)}`,
    { skipAuth: true }
  )
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) return { status: 'unknown' }
  return data
}

export async function verifyRegistrationOtp({ givenName, surname, email, contactNo, otp }) {
  const cleanEmail = (email || '').trim().toLowerCase()
  const cleanGiven = (givenName || '').trim()
  const cleanSur = (surname || '').trim()
  const fullName = [cleanGiven, cleanSur].filter(Boolean).join(' ').trim() || cleanEmail
  const resp = await apiFetch('/api/auth/register-verify-otp', {
    skipAuth: true,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cleanEmail, otp }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to verify OTP.')

  await upsertTeamUser({
    email: cleanEmail,
    given_name: cleanGiven,
    surname: cleanSur,
    full_name: fullName,
    contact_no: (contactNo || '').trim(),
    role: 'staff',
    modules: [...ALL_MODULE_IDS],
    approved: false,
  })
  return data
}

export async function registerPendingUser({ givenName, surname, email, contactNo, password }) {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase authentication is not configured.')
  }
  const cleanEmail = (email || '').trim().toLowerCase()
  const cleanGiven = (givenName || '').trim()
  const cleanSur = (surname || '').trim()
  const fullName = [cleanGiven, cleanSur].filter(Boolean).join(' ').trim() || cleanEmail

  let usedBackend = false
  try {
    const resp = await apiFetch('/api/auth/register-pending', {
      skipAuth: true,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        given_name: cleanGiven,
        surname: cleanSur,
        full_name: fullName,
        contact_no: (contactNo || '').trim(),
      }),
    })
    if (resp.ok) {
      usedBackend = true
    } else if (resp.status !== 501 && resp.status !== 404 && resp.status !== 405) {
      const errJson = await resp.json().catch(() => ({}))
      if (errJson.detail) throw new Error(errJson.detail)
    }
  } catch (err) {
    if (err?.message && !/501|not configured|Failed to fetch|NetworkError/i.test(err.message)) {
      throw err
    }
  }

  if (!usedBackend) {
    const tempClient = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await tempClient.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          user_name: cleanEmail,
          given_name: cleanGiven,
          surname: cleanSur,
          full_name: fullName,
          contact_no: (contactNo || '').trim(),
          role: 'staff',
          approved: false,
        },
      },
    })
    if (error) throw error
    if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
      throw new Error('This email is already registered.')
    }
  }

  await upsertTeamUser({
    email: cleanEmail,
    given_name: cleanGiven,
    surname: cleanSur,
    full_name: fullName,
    contact_no: (contactNo || '').trim(),
    role: 'staff',
    modules: [...ALL_MODULE_IDS],
    approved: false,
  })
  return { registered: true, email: cleanEmail }
}

export async function sendPasswordChangeOtp() {
  const resp = await apiFetch('/api/auth/send-password-otp', { method: 'POST' })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to send OTP.')
  return data
}

export async function verifyPasswordChangeOtp(otp, newPassword) {
  const resp = await apiFetch('/api/auth/verify-password-otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp, new_password: newPassword }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to verify OTP.')
  return data
}

export async function changePasswordDirect(newPassword) {
  const resp = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ new_password: newPassword }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to update password.')
  return data
}

export async function sendForgotPasswordOtp(email) {
  const resp = await apiFetch('/api/auth/forgot-password-otp', {
    skipAuth: true,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to send reset OTP.')
  return data
}

export async function resetPasswordWithOtp(email, otp, newPassword) {
  const resp = await apiFetch('/api/auth/reset-password-otp', {
    skipAuth: true,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, otp, new_password: newPassword }),
  })
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new Error(data.detail || 'Failed to reset password.')
  return data
}

export async function deleteTeamUser(email) {
  const cleanEmail = String(email || '').trim().toLowerCase()
  if (!cleanEmail) throw new Error('User email is required.')

  try {
    await apiFetch('/api/admin/delete-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail }),
    })
  } catch {
    // proceed with directory/local removal even if offline
  }

  const localUsers = readLocalTeamUsers()
    .map(normalizeTeamUser)
    .filter((u) => u.email && u.email !== cleanEmail)
  writeLocalTeamUsers(localUsers)

  if (!supabase) return { deleted: true, synced: false }
  try {
    const { error } = await supabase.from(TEAM_USERS_TABLE).delete().eq('email', cleanEmail)
    if (error) return { deleted: true, synced: false }
    return { deleted: true, synced: true }
  } catch {
    return { deleted: true, synced: false }
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')

export function getApiUrl(path) {
  return typeof path === 'string' && path.startsWith('/api') && API_BASE
    ? `${API_BASE}${path}`
    : path
}

let _refreshPromise = null
async function getValidAccessToken(forceRefresh = false) {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  let activeSession = data.session
  const needsRefresh =
    forceRefresh ||
    (activeSession?.expires_at &&
      activeSession.expires_at * 1000 < Date.now() + 60000)
  if (needsRefresh && activeSession) {
    if (!_refreshPromise) {
      _refreshPromise = supabase.auth
        .refreshSession()
        .catch(() => null)
        .finally(() => {
          _refreshPromise = null
        })
    }
    const refreshed = await _refreshPromise
    if (refreshed?.data?.session?.access_token) {
      activeSession = refreshed.data.session
    }
  }
  return activeSession?.access_token || ''
}

export async function apiFetch(input, init = {}) {
  const { skipAuth = false, ...fetchInit } = init
  const url = getApiUrl(input)

  if (skipAuth) {
    return fetch(url, fetchInit)
  }

  if (!supabase) {
    throw new Error('Supabase authentication is not configured.')
  }

  const token = await getValidAccessToken(false)
  if (!token) {
    throw new Error('Sign in before using the application.')
  }

  const headers = new Headers(fetchInit.headers || {})
  headers.set('Authorization', `Bearer ${token}`)
  const resp = await fetch(url, { ...fetchInit, headers })
  if (resp.status === 401) {
    const freshToken = await getValidAccessToken(true)
    if (freshToken && freshToken !== token) {
      headers.set('Authorization', `Bearer ${freshToken}`)
      return fetch(url, { ...fetchInit, headers })
    }
  }
  return resp
}

const TABLE = 'passport_records'

function encodePassportMedia(photo, passportPreview) {
  const p = photo || ''
  const doc = passportPreview || ''
  if (!doc) return p
  return JSON.stringify({ __gwu_media: true, photo: p, passport: doc })
}

function decodePassportMedia(raw) {
  if (!raw || typeof raw !== 'string') return { photo: '', passport: '' }
  if (raw.startsWith('{"__gwu_media":')) {
    try {
      const parsed = JSON.parse(raw)
      return {
        photo: parsed.photo || '',
        passport: parsed.passport || '',
      }
    } catch {
      return { photo: raw, passport: '' }
    }
  }
  return { photo: raw, passport: '' }
}

/**
 * Convert a frontend passenger record (camelCase family metadata)
 * into a database row for `public.passport_records`.
 */
export function toDbRow(record) {
  return {
    id: String(record.id),
    title: record.title || '',
    first_name: record.first_name || '',
    last_name: record.last_name || '',
    date_of_birth: record.date_of_birth || '',
    nationality: record.nationality || '',
    passport_number: record.passport_number || '',
    issue_date: record.issue_date || '',
    expiry_date: record.expiry_date || '',
    issue_country: record.issue_country || '',
    company_name: record.company_name || '',
    phone_number: record.phone_number || '',
    email_address: record.email_address || '',
    address: record.address || '',
    passport_photo: encodePassportMedia(record.passport_photo, record.passport_preview),
    family_head_id: record.familyHeadId || '',
    family_head_name: record.familyHeadName || '',
    family_role: record.familyRole || '',
    family_match_reason: record.familyMatchReason || '',
    family_matched: Boolean(record.familyMatched),
  }
}

/**
 * Convert a `public.passport_records` row into the frontend record shape.
 */
export function fromDbRow(row) {
  const media = decodePassportMedia(row.passport_photo)
  return {
    id: row.id,
    title: row.title || '',
    first_name: row.first_name || '',
    last_name: row.last_name || '',
    date_of_birth: row.date_of_birth || '',
    nationality: row.nationality || '',
    passport_number: row.passport_number || '',
    issue_date: row.issue_date || '',
    expiry_date: row.expiry_date || '',
    issue_country: row.issue_country || '',
    company_name: row.company_name || '',
    phone_number: row.phone_number || '',
    email_address: row.email_address || '',
    address: row.address || '',
    passport_photo: media.photo,
    passport_preview: media.passport,
    familyHeadId: row.family_head_id || '',
    familyHeadName: row.family_head_name || '',
    familyRole: row.family_role || '',
    familyMatchReason: row.family_match_reason || '',
    familyMatched: Boolean(row.family_matched),
  }
}

const FAST_RECORD_COLUMNS =
  'id,title,first_name,last_name,date_of_birth,nationality,passport_number,issue_date,expiry_date,issue_country,company_name,phone_number,email_address,address,family_head_id,family_head_name,family_role,family_match_reason,family_matched,created_at'

export async function fetchPassportRecords() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(TABLE)
    .select(FAST_RECORD_COLUMNS)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map(fromDbRow)
}

export async function fetchPassportRecordMedia(id) {
  if (!supabase || !id) return { passport_photo: '', passport_preview: '' }
  const { data, error } = await supabase
    .from(TABLE)
    .select('passport_photo')
    .eq('id', String(id))
    .single()
  if (error || !data) return { passport_photo: '', passport_preview: '' }
  const media = decodePassportMedia(data.passport_photo)
  return {
    passport_photo: media.photo,
    passport_preview: media.passport,
  }
}

export async function upsertPassportRecord(record) {
  if (!supabase) return record
  const recWithStorage = { ...record }
  if (recWithStorage.passport_photo?.startsWith('data:')) {
    recWithStorage.passport_photo = await uploadPassportMedia(
      recWithStorage.passport_photo,
      recWithStorage.id,
      'photo'
    )
  }
  if (recWithStorage.passport_preview?.startsWith('data:')) {
    recWithStorage.passport_preview = await uploadPassportMedia(
      recWithStorage.passport_preview,
      recWithStorage.id,
      'passport'
    )
  }
  const { data, error } = await supabase
    .from(TABLE)
    .upsert(toDbRow(recWithStorage), { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return fromDbRow(data)
}

const STORAGE_BUCKET = 'Gowithus Passport and Photo'

export async function uploadPassportMedia(dataUrl, recordId, kind = 'passport') {
  if (!supabase || !dataUrl || !dataUrl.startsWith('data:')) return dataUrl || ''
  try {
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const rawExt = (blob.type.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '')
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt || 'jpg'
    const path = `${recordId}/${kind}-${Date.now()}.${ext}`
    const { error } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })
    if (error) return dataUrl
    const { data: signed } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(path, 60 * 60 * 24 * 365 * 5)
    if (signed?.signedUrl) return signed.signedUrl
    const { data: pub } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path)
    return pub?.publicUrl || dataUrl
  } catch {
    return dataUrl
  }
}

export async function updatePassportRecord(id, patch) {
  if (!supabase) return null
  const dbPatch = {}
  const keyMap = {
    title: 'title',
    first_name: 'first_name',
    last_name: 'last_name',
    date_of_birth: 'date_of_birth',
    nationality: 'nationality',
    passport_number: 'passport_number',
    issue_date: 'issue_date',
    expiry_date: 'expiry_date',
    issue_country: 'issue_country',
    company_name: 'company_name',
    phone_number: 'phone_number',
    email_address: 'email_address',
    address: 'address',
    passport_photo: 'passport_photo',
    familyHeadId: 'family_head_id',
    familyHeadName: 'family_head_name',
    familyRole: 'family_role',
    familyMatchReason: 'family_match_reason',
    familyMatched: 'family_matched',
  }
  for (const [k, v] of Object.entries(patch)) {
    const col = keyMap[k]
    if (col) dbPatch[col] = v ?? (col === 'family_matched' ? false : '')
  }
  if (patch.passport_preview !== undefined || patch.passport_photo !== undefined) {
    let nextPhoto = patch.passport_photo
    let nextPassport = patch.passport_preview
    if (nextPhoto && nextPhoto.startsWith('data:')) {
      nextPhoto = await uploadPassportMedia(nextPhoto, id, 'photo')
    }
    if (nextPassport && nextPassport.startsWith('data:')) {
      nextPassport = await uploadPassportMedia(nextPassport, id, 'passport')
    }
    if (nextPhoto === undefined || nextPassport === undefined) {
      const existing = await fetchPassportRecordMedia(id)
      if (nextPhoto === undefined) nextPhoto = existing.passport_photo
      if (nextPassport === undefined) nextPassport = existing.passport_preview
    }
    dbPatch.passport_photo = encodePassportMedia(nextPhoto, nextPassport)
  }
  const { data, error } = await supabase
    .from(TABLE)
    .update(dbPatch)
    .eq('id', String(id))
    .select()
    .single()
  if (error) throw error
  return fromDbRow(data)
}

export async function deletePassportRecord(id) {
  if (!supabase) return
  const { error } = await supabase.from(TABLE).delete().eq('id', String(id))
  if (error) throw error
}

export async function clearAllPassportRecords() {
  if (!supabase) return
  const { error } = await supabase.from(TABLE).delete().neq('id', '')
  if (error) throw error
}

export async function checkDatabaseHealth() {
  if (!supabase) return false
  try {
    const { error } = await supabase
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
    return !error
  } catch {
    return false
  }
}

const TRAVEL_TABLE = 'travel_events'
const TRAVEL_META_CACHE_KEY = 'gowithus_travel_meta_cache_v1'

function readTravelMetaCache() {
  try {
    if (typeof window === 'undefined') return {}
    const raw = window.localStorage.getItem(TRAVEL_META_CACHE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function writeTravelMetaCache(ev) {
  try {
    if (typeof window === 'undefined' || !ev?.id) return
    const cache = readTravelMetaCache()
    cache[String(ev.id)] = {
      passenger_count: Math.max(1, Number(ev.passenger_count) || 1),
      passengers: Array.isArray(ev.passengers) ? ev.passengers : [],
      client_id: ev.client_id || '',
      client_name: ev.client_name || '',
      trip_type: ev.trip_type || 'one_way',
    }
    window.localStorage.setItem(TRAVEL_META_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // ignore storage quota errors
  }
}

function extractPaxFromNotes(rawNotes) {
  const str = String(rawNotes || '')
  const match = str.match(/\s*\[PAX_META:(\{.*\})\]$/)
  if (!match) return { cleanNotes: str, meta: null }
  try {
    const meta = JSON.parse(match[1])
    return { cleanNotes: str.slice(0, match.index).trim(), meta }
  } catch {
    return { cleanNotes: str, meta: null }
  }
}

export async function fetchTravelEvents() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(TRAVEL_TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  const metaCache = readTravelMetaCache()
  return (data || []).map((row) => {
    const cached = metaCache[String(row.id)] || {}
    const { cleanNotes, meta: noteMeta } = extractPaxFromNotes(row.notes)
    const passengers =
      Array.isArray(row.passengers) && row.passengers.length > 0
        ? row.passengers
        : Array.isArray(noteMeta?.passengers) && noteMeta.passengers.length > 0
          ? noteMeta.passengers
          : Array.isArray(cached.passengers) && cached.passengers.length > 0
            ? cached.passengers
            : row.passenger_name
              ? [row.passenger_name]
              : []
    const passengerCount = Math.max(
      1,
      Number(row.passenger_count) ||
        Number(noteMeta?.passenger_count) ||
        Number(cached.passenger_count) ||
        passengers.length ||
        1
    )
    return {
      ...row,
      notes: cleanNotes,
      passenger_count: passengerCount,
      passengers,
      client_id: row.client_id || noteMeta?.client_id || cached.client_id || '',
      client_name: row.client_name || noteMeta?.client_name || cached.client_name || '',
      trip_type: noteMeta?.trip_type || cached.trip_type || row.trip_type || 'one_way',
    }
  })
}

export async function upsertTravelEvent(ev) {
  writeTravelMetaCache(ev)
  if (!supabase) return ev
  const cleanNotes = extractPaxFromNotes(ev.notes).cleanNotes
  const baseRow = {
    id: String(ev.id),
    passenger_name: ev.passenger_name || '',
    passport_number: ev.passport_number || '',
    travel_from: ev.travel_from || '',
    travel_to: ev.travel_to || '',
    destination: ev.destination || ev.travel_to || '',
    pnr: ev.pnr || '',
    flight_number: ev.flight_number || '',
    travel_date: ev.travel_date || '',
    return_date: ev.return_date || '',
    departure_time: ev.departure_time || '',
    arrival_time: ev.arrival_time || '',
    trip_type: ev.trip_type || 'one_way',
    return_flight_number: ev.return_flight_number || '',
    return_pnr: ev.return_pnr || '',
    return_from: ev.return_from || '',
    return_to: ev.return_to || '',
    return_departure_time: ev.return_departure_time || '',
    return_arrival_time: ev.return_arrival_time || '',
    issue_from: ev.issue_from || '',
    notes: cleanNotes,
  }
  const paxList = Array.isArray(ev.passengers) ? ev.passengers : []
  const paxCount = Math.max(1, Number(ev.passenger_count) || paxList.length || 1)
  const extendedRow = {
    ...baseRow,
    passenger_count: paxCount,
    passengers: paxList,
    client_id: ev.client_id || '',
    client_name: ev.client_name || '',
  }
  let { data, error } = await supabase
    .from(TRAVEL_TABLE)
    .upsert(extendedRow, { onConflict: 'id' })
    .select()
    .single()
  if (error) {
    // Fallback if Supabase travel_events table does not yet have extended columns:
    // store pax metadata cleanly in notes so it persists across all devices.
    const metaJson = JSON.stringify({
      passenger_count: paxCount,
      passengers: paxList,
      client_id: ev.client_id || '',
      client_name: ev.client_name || '',
      trip_type: ev.trip_type || 'one_way',
    })
    const fallbackRow = {
      ...baseRow,
      trip_type: ev.trip_type === 'return_only' ? 'one_way' : baseRow.trip_type,
      notes: `${cleanNotes ? `${cleanNotes} ` : ''}[PAX_META:${metaJson}]`,
    }
    const retry = await supabase
      .from(TRAVEL_TABLE)
      .upsert(fallbackRow, { onConflict: 'id' })
      .select()
      .single()
    if (retry.error) throw retry.error
    data = {
      ...retry.data,
      notes: cleanNotes,
      passenger_count: paxCount,
      passengers: paxList,
      client_id: ev.client_id || '',
      client_name: ev.client_name || '',
      trip_type: ev.trip_type || 'one_way',
    }
  }
  return data
}

export async function deleteTravelEvent(id) {
  if (!supabase) return
  const { error } = await supabase.from(TRAVEL_TABLE).delete().eq('id', String(id))
  if (error) throw error
}

const VISA_TABLE = 'visa_records'

export async function fetchVisaRecords() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(VISA_TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map((r) => {
    const hist = Array.isArray(r.stage_history) ? r.stage_history : []
    const lastMeta = [...hist].reverse().find((h) => h && typeof h === 'object') || {}
    return {
      ...r,
      group_members: Array.isArray(r.group_members) && r.group_members.length > 0
        ? r.group_members
        : Array.isArray(lastMeta._group_members)
          ? lastMeta._group_members
          : [],
      group_name: r.group_name || lastMeta._group_name || '',
      vendor_name: r.vendor_name || lastMeta._vendor_name || '',
      application_number: r.application_number || lastMeta._application_number || '',
      remarks: r.remarks || lastMeta._remarks || '',
      submission_date: r.submission_date || lastMeta._submission_date || '',
      created_by: r.created_by || lastMeta._created_by || '',
      updated_by: r.updated_by || lastMeta._updated_by || lastMeta.updated_by || '',
    }
  })
}

export async function upsertVisaRecord(v) {
  if (!supabase) return v
  const hist = Array.isArray(v.stage_history) ? [...v.stage_history] : []
  if (hist.length > 0) {
    const last = hist[hist.length - 1] || {}
    hist[hist.length - 1] = {
      ...last,
      ...(Array.isArray(v.group_members) && v.group_members.length > 0
        ? { _group_members: v.group_members }
        : {}),
      ...(v.group_name ? { _group_name: v.group_name } : {}),
      ...(v.vendor_name ? { _vendor_name: v.vendor_name } : {}),
      ...(v.application_number ? { _application_number: v.application_number } : {}),
      ...(v.remarks ? { _remarks: v.remarks } : {}),
      ...(v.submission_date ? { _submission_date: v.submission_date } : {}),
      ...(v.created_by ? { _created_by: v.created_by } : {}),
      ...(v.updated_by ? { _updated_by: v.updated_by } : {}),
    }
  }
  const row = {
    id: String(v.id),
    customer_name: v.customer_name || '',
    customer_email: v.customer_email || '',
    passport_number: v.passport_number || '',
    country: v.country || '',
    visa_type: v.visa_type || '',
    visa_number: v.visa_number || '',
    issue_date: v.issue_date || '',
    expiry_date: v.expiry_date || '',
    status: v.status || 'Applied',
    stage_history: hist,
    notes: v.notes || '',
  }
  const { data, error } = await supabase
    .from(VISA_TABLE)
    .upsert(row, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deleteVisaRecord(id) {
  if (!supabase) return
  const { error } = await supabase.from(VISA_TABLE).delete().eq('id', String(id))
  if (error) throw error
}

const TOUR_TABLE = 'tour_events'
const HOTEL_TABLE = 'hotel_events'
const SETTINGS_TABLE = 'app_settings'

export async function fetchTourEvents() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(TOUR_TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map((row) => ({ ...(row.payload || {}), id: row.id }))
}

export async function upsertTourEvent(t) {
  if (!supabase) return t
  const id = String(t.id)
  const { data, error } = await supabase
    .from(TOUR_TABLE)
    .upsert({ id, payload: { ...t, id }, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return { ...(data?.payload || t), id: data?.id || id }
}

export async function deleteTourEvent(id) {
  if (!supabase) return
  const { error } = await supabase.from(TOUR_TABLE).delete().eq('id', String(id))
  if (error) throw error
}

export async function fetchHotelEvents() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(HOTEL_TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map((row) => ({ ...(row.payload || {}), id: row.id }))
}

export async function upsertHotelEvent(h) {
  if (!supabase) return h
  const id = String(h.id)
  const { data, error } = await supabase
    .from(HOTEL_TABLE)
    .upsert({ id, payload: { ...h, id }, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return { ...(data?.payload || h), id: data?.id || id }
}

export async function deleteHotelEvent(id) {
  if (!supabase) return
  const { error } = await supabase.from(HOTEL_TABLE).delete().eq('id', String(id))
  if (error) throw error
}

export async function fetchAppSetting(key) {
  if (!supabase) return null
  const { data, error } = await supabase
    .from(SETTINGS_TABLE)
    .select('value')
    .eq('key', String(key))
    .maybeSingle()
  if (error) throw error
  return data?.value ?? null
}

export function scheduleDailyFlightSlotChecks(callback) {
  // Run once on mount (served from backend's slot cache) and then only at 10:00 AM, 2:00 PM (14:00), and 6:00 PM (18:00)
  const SLOTS = [10, 14, 18]
  callback()
  let timerId = null
  const scheduleNext = () => {
    const now = new Date()
    const upcoming = []
    for (const hr of SLOTS) {
      const target = new Date(now)
      target.setHours(hr, 0, 0, 0)
      if (target > now) upcoming.push(target)
    }
    if (upcoming.length === 0) {
      const tomorrow = new Date(now)
      tomorrow.setDate(tomorrow.getDate() + 1)
      tomorrow.setHours(SLOTS[0], 0, 0, 0)
      upcoming.push(tomorrow)
    }
    const waitMs = Math.max(1000, upcoming[0].getTime() - now.getTime())
    timerId = setTimeout(() => {
      callback()
      scheduleNext()
    }, waitMs)
  }
  scheduleNext()
  return () => {
    if (timerId) clearTimeout(timerId)
  }
}

export async function upsertAppSetting(key, value) {
  if (!supabase) return value
  const { error } = await supabase
    .from(SETTINGS_TABLE)
    .upsert({ key: String(key), value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) throw error
  return value
}
