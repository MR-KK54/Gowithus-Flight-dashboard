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
        getItem: (key) =>
          (getRememberMePreference() ? window.localStorage : window.sessionStorage).getItem(key),
        setItem: (key, value) => {
          const target = getRememberMePreference() ? window.localStorage : window.sessionStorage
          const other = getRememberMePreference() ? window.sessionStorage : window.localStorage
          other.removeItem(key)
          target.setItem(key, value)
        },
        removeItem: (key) => {
          window.localStorage.removeItem(key)
          window.sessionStorage.removeItem(key)
        },
      }

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null

export async function createTeamUser({ userName, email, password, role = 'staff' }) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase authentication is not configured.')
  }
  const tempClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
  const { data, error } = await tempClient.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: (userName || '').trim(),
        role: role === 'super_admin' ? 'super_admin' : 'staff',
      },
    },
  })
  if (error) throw error
  return data
}

export async function apiFetch(input, init = {}) {
  if (!supabase) {
    throw new Error('Supabase authentication is not configured.')
  }

  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (!data.session?.access_token) {
    throw new Error('Sign in before using the application.')
  }

  const headers = new Headers(init.headers || {})
  headers.set('Authorization', `Bearer ${data.session.access_token}`)
  return fetch(input, { ...init, headers })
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

export async function fetchPassportRecords() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data || []).map(fromDbRow)
}

export async function upsertPassportRecord(record) {
  if (!supabase) return record
  const { data, error } = await supabase
    .from(TABLE)
    .upsert(toDbRow(record), { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
  return fromDbRow(data)
}

export async function uploadPassportMedia(dataUrl, recordId, kind = 'passport') {
  if (!supabase || !dataUrl || !dataUrl.startsWith('data:')) return dataUrl || ''
  try {
    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const ext = (blob.type.split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '') || 'jpg'
    const path = `${recordId}/${kind}-${Date.now()}.${ext}`
    const { error } = await supabase.storage
      .from('passport-media')
      .upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })
    if (error) return dataUrl
    const { data: signed } = await supabase.storage
      .from('passport-media')
      .createSignedUrl(path, 60 * 60 * 24 * 365)
    return signed?.signedUrl || dataUrl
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
    dbPatch.passport_photo = encodePassportMedia(patch.passport_photo, patch.passport_preview)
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

export async function fetchTravelEvents() {
  if (!supabase) return []
  const { data, error } = await supabase
    .from(TRAVEL_TABLE)
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data || []
}

export async function upsertTravelEvent(ev) {
  if (!supabase) return ev
  const row = {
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
    notes: ev.notes || '',
  }
  const { data, error } = await supabase
    .from(TRAVEL_TABLE)
    .upsert(row, { onConflict: 'id' })
    .select()
    .single()
  if (error) throw error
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
  return data || []
}

export async function upsertVisaRecord(v) {
  if (!supabase) return v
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
    stage_history: Array.isArray(v.stage_history) ? v.stage_history : [],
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
