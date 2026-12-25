function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function requireAuthenticatedUser(request, env) {
  const authHeader = request.headers.get('Authorization') || ''
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ detail: 'Authentication required.' }, 401)
  }
  const token = authHeader.slice(7).trim()
  if (!token) {
    return jsonResponse({ detail: 'Authentication required.' }, 401)
  }
  const supabaseUrl = (env.SUPABASE_URL || '').replace(/\/+$/, '')
  const supabaseKey = (env.SUPABASE_PUBLISHABLE_KEY || '').trim()
  if (!supabaseUrl || !supabaseKey) {
    return jsonResponse({ detail: 'Authentication service is not configured.' }, 503)
  }
  try {
    const resp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`,
      },
    })
    if (!resp.ok) {
      return jsonResponse({ detail: 'Invalid or expired session.' }, 401)
    }
    return null
  } catch {
    return jsonResponse({ detail: 'Authentication check failed.' }, 503)
  }
}

function normHhmm(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return ''
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

function timeDiffLabel(oldVal, newVal) {
  const a = normHhmm(oldVal)
  const b = normHhmm(newVal)
  if (!a || !b || a === b) return ''
  const [ah, am] = a.split(':').map(Number)
  const [bh, bm] = b.split(':').map(Number)
  let diff = bh * 60 + bm - (ah * 60 + am)
  if (diff > 720) diff -= 1440
  if (diff < -720) diff += 1440
  if (diff === 0) return ''
  const sign = diff > 0 ? '+' : '-'
  const abs = Math.abs(diff)
  const hrs = Math.floor(abs / 60)
  const mins = abs % 60
  return hrs > 0 ? `${sign}${hrs}h ${mins}m` : `${sign}${mins}m`
}

function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

function isoToDmy(isoDate) {
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

async function handleCheckLiveFlights(request, env) {
  const payload = await request.json().catch(() => ({}))
  const flights = Array.isArray(payload.flights) ? payload.flights : []
  const serpapiKey = (env.SERPAPI_API_KEY || '').trim()
  const apiKey = (env.AVIATIONSTACK_API_KEY || '').trim()
  const isConfigured = Boolean(serpapiKey || apiKey)
  const todayIso = new Date().toISOString().slice(0, 10)
  const results = []

  for (const item of flights) {
    const flightNumber = String(item.flight_number || '')
    const travelDate = String(item.travel_date || '')
    const fltClean = flightNumber.replace(/\s+/g, '').toUpperCase()
    const googleQuery = `${flightNumber} ${travelDate} flight status`.trim()
    const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(googleQuery)}`

    let targetIso = ''
    if (travelDate.includes('/')) {
      const parts = travelDate.trim().split('/')
      if (parts.length === 3) {
        targetIso = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
      }
    }

    if (targetIso && targetIso < todayIso) {
      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: isConfigured,
        changed: false,
        status: 'past_flight',
        message: 'Previous flight date (skipped).',
        google_url: googleUrl,
      })
      continue
    }

    if (!fltClean) {
      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: isConfigured,
        changed: false,
        status: 'no_flight_number',
        message: 'No flight number provided.',
        google_url: googleUrl,
      })
      continue
    }

    if (!isConfigured) {
      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: false,
        changed: false,
        status: 'manual_check',
        message: 'Set SERPAPI_API_KEY or AVIATIONSTACK_API_KEY in Cloudflare Worker Variables.',
        google_url: googleUrl,
      })
      continue
    }

    let handled = false
    if (serpapiKey) {
      try {
        const sUrl = new URL('https://serpapi.com/search.json')
        sUrl.searchParams.set('engine', 'google')
        sUrl.searchParams.set('q', googleQuery)
        sUrl.searchParams.set('api_key', serpapiKey)
        const sResp = await fetch(sUrl.toString())
        const sData = await sResp.json()
        const flightRes = sData.flight_result || {}
        let datesList = Array.isArray(flightRes.dates) ? flightRes.dates : []

        let matchedEntry = null
        let exactDateMatch = true
        for (const dEntry of datesList) {
          if (targetIso) {
            if (dEntry.date === targetIso && dEntry.departure_airport) {
              matchedEntry = dEntry
              break
            }
          } else if (dEntry.departure_airport && (dEntry.date || '') >= todayIso) {
            matchedEntry = dEntry
            break
          }
        }

        if (!matchedEntry && targetIso) {
          const nextDayIso = addDaysIso(targetIso, 1)
          const nextDayStr = isoToDmy(nextDayIso)
          for (const dEntry of datesList) {
            if (dEntry.date === nextDayIso && dEntry.departure_airport) {
              matchedEntry = dEntry
              exactDateMatch = false
              break
            }
          }
          if (!matchedEntry) {
            const sUrl2 = new URL('https://serpapi.com/search.json')
            sUrl2.searchParams.set('engine', 'google')
            sUrl2.searchParams.set('q', `${flightNumber} ${nextDayStr} flight status`.trim())
            sUrl2.searchParams.set('api_key', serpapiKey)
            const sResp2 = await fetch(sUrl2.toString())
            const sData2 = await sResp2.json()
            const datesList2 = Array.isArray(sData2?.flight_result?.dates) ? sData2.flight_result.dates : []
            for (const dEntry of datesList2) {
              if (dEntry.date === nextDayIso && dEntry.departure_airport) {
                matchedEntry = dEntry
                exactDateMatch = false
                break
              }
            }
            if (!datesList.length && datesList2.length) datesList = datesList2
          }
        }

        if (matchedEntry) {
          const depAp = matchedEntry.departure_airport || {}
          const arrAp = matchedEntry.arrival_airport || {}
          const meta = matchedEntry.metadata || {}
          const depIso = String(depAp.time || depAp.scheduled_time || '')
          const arrIso = String(arrAp.time || arrAp.scheduled_time || '')
          let liveDate = travelDate
          let liveDepTime = ''
          let liveArrTime = ''
          if (depIso.length >= 16) {
            liveDate = isoToDmy(depIso.slice(0, 10))
            liveDepTime = depIso.slice(11, 16)
          }
          if (arrIso.length >= 16) {
            liveArrTime = arrIso.slice(11, 16)
          }

          const liveStatus = String(matchedEntry.status || meta.status || 'Scheduled')
          const depDelay = Number(meta.departure_delay || 0)
          const depDiff = item.departure_time && liveDepTime ? timeDiffLabel(item.departure_time, liveDepTime) : ''
          const arrDiff = item.arrival_time && liveArrTime ? timeDiffLabel(item.arrival_time, liveArrTime) : ''

          const changes = []
          if (exactDateMatch && liveDate && travelDate && liveDate !== travelDate) {
            changes.push(`Date changed: ${travelDate} → ${liveDate}`)
          }
          if (liveDepTime && item.departure_time && liveDepTime !== normHhmm(item.departure_time)) {
            changes.push(`Departure changed: ${item.departure_time} → ${liveDepTime}${depDiff ? ` (${depDiff})` : ''}`)
          }
          if (liveArrTime && item.arrival_time && liveArrTime !== normHhmm(item.arrival_time)) {
            changes.push(`Arrival changed: ${item.arrival_time} → ${liveArrTime}${arrDiff ? ` (${arrDiff})` : ''}`)
          }
          if (exactDateMatch && (['delay', 'cancel', 'divert'].some((w) => liveStatus.toLowerCase().includes(w)) || depDelay > 0)) {
            changes.push(`Status: ${liveStatus}${depDelay > 0 ? ` (${depDelay} min delay)` : ''}`)
          }

          const defaultOkMsg = exactDateMatch
            ? 'On time (matches Google).'
            : `Matches current ${flightNumber} schedule (ref ${liveDate}).`

          results.push({
            id: item.id,
            flight_number: flightNumber,
            pnr: item.pnr,
            travel_from: item.travel_from,
            travel_to: item.travel_to,
            configured: true,
            source: 'google',
            exact_date_match: exactDateMatch,
            changed: changes.length > 0,
            status: liveStatus.toLowerCase(),
            live_date: liveDate,
            live_departure_time: liveDepTime,
            live_arrival_time: liveArrTime,
            time_diff_label: depDiff || arrDiff,
            message: changes.length ? changes.join(' • ') : defaultOkMsg,
            google_url: googleUrl,
          })
          handled = true
        } else if (datesList.length && targetIso) {
          results.push({
            id: item.id,
            flight_number: flightNumber,
            configured: true,
            source: 'google',
            changed: false,
            status: 'not_found',
            message: 'Live schedule opens within 48–72h of departure.',
            google_url: googleUrl,
          })
          handled = true
        }
      } catch {
        if (!apiKey) {
          results.push({
            id: item.id,
            flight_number: flightNumber,
            configured: true,
            changed: false,
            status: 'error',
            message: 'Google sync unavailable; check on Google.',
            google_url: googleUrl,
          })
          handled = true
        }
      }
    }

    if (handled) continue

    if (!apiKey) {
      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: true,
        changed: false,
        status: 'not_found',
        message: 'No live flight box returned on Google yet.',
        google_url: googleUrl,
      })
      continue
    }

    try {
      const avUrl = new URL('http://api.aviationstack.com/v1/flights')
      avUrl.searchParams.set('access_key', apiKey)
      avUrl.searchParams.set('flight_iata', fltClean)
      avUrl.searchParams.set('limit', '1')
      const resp = await fetch(avUrl.toString())
      const data = await resp.json()
      const flightRow = (data.data || [])[0]
      if (!flightRow) {
        results.push({
          id: item.id,
          flight_number: flightNumber,
          configured: true,
          changed: false,
          status: 'not_found',
          message: 'No live schedule returned yet for this flight.',
          google_url: googleUrl,
        })
        continue
      }

      const depInfo = flightRow.departure || {}
      const arrInfo = flightRow.arrival || {}
      const liveStatus = String(flightRow.flight_status || '').toLowerCase()
      const liveDepIso = depInfo.estimated || depInfo.scheduled || ''
      const liveArrIso = arrInfo.estimated || arrInfo.scheduled || ''
      const liveIsoDate = liveDepIso.length >= 10 ? liveDepIso.slice(0, 10) : ''

      const allowedDates = new Set()
      if (targetIso) {
        allowedDates.add(targetIso)
        allowedDates.add(addDaysIso(targetIso, 1))
      }
      if ((liveIsoDate && liveIsoDate < todayIso) || (allowedDates.size && liveIsoDate && !allowedDates.has(liveIsoDate))) {
        results.push({
          id: item.id,
          flight_number: flightNumber,
          configured: true,
          changed: false,
          status: 'not_found',
          message: 'Live schedule opens within 48–72h of departure.',
          google_url: googleUrl,
        })
        continue
      }

      const liveDate = liveDepIso.length >= 16 ? isoToDmy(liveDepIso.slice(0, 10)) : ''
      const liveDepTime = liveDepIso.length >= 16 ? liveDepIso.slice(11, 16) : ''
      const liveArrTime = liveArrIso.length >= 16 ? liveArrIso.slice(11, 16) : ''

      const changes = []
      if (liveDate && travelDate && liveDate !== travelDate) changes.push(`Date changed: ${travelDate} → ${liveDate}`)
      if (liveDepTime && item.departure_time && liveDepTime !== item.departure_time) {
        changes.push(`Departure changed: ${item.departure_time} → ${liveDepTime}`)
      }
      if (liveArrTime && item.arrival_time && liveArrTime !== item.arrival_time) {
        changes.push(`Arrival changed: ${item.arrival_time} → ${liveArrTime}`)
      }
      if (liveStatus === 'cancelled' || liveStatus === 'diverted' || (depInfo.delay || 0) > 0) {
        changes.push(`Status: ${liveStatus}${depInfo.delay ? ` (${depInfo.delay} min delay)` : ''}`)
      }

      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: true,
        changed: changes.length > 0,
        status: liveStatus || 'checked',
        live_date: liveDate,
        live_departure_time: liveDepTime,
        live_arrival_time: liveArrTime,
        message: changes.length ? changes.join(' • ') : 'On time (matches saved schedule).',
        google_url: googleUrl,
      })
    } catch (err) {
      results.push({
        id: item.id,
        flight_number: flightNumber,
        configured: true,
        changed: false,
        status: 'error',
        message: `Live check error: ${err?.name || 'FetchError'}`,
        google_url: googleUrl,
      })
    }
  }

  return jsonResponse({ results })
}

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'SAMEORIGIN')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  headers.set('X-Robots-Tag', 'noindex, nofollow')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const contentLength = Number(request.headers.get('content-length') || 0)
    if (contentLength > 32 * 1024 * 1024) {
      return withSecurityHeaders(
        jsonResponse({ detail: 'Request payload exceeds 32 MB limit.' }, 413),
      )
    }

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return withSecurityHeaders(
        jsonResponse({ status: 'ok', service: 'Gowithus Cloudflare Worker' }),
      )
    }

    if (url.pathname === '/api/countries' && request.method === 'GET') {
      return withSecurityHeaders(jsonResponse({ countries: [] }))
    }

    if (url.pathname === '/api/flights/check-live' && request.method === 'POST') {
      const authError = await requireAuthenticatedUser(request, env)
      if (authError) return withSecurityHeaders(authError)
      const hasWorkerFlightKey = Boolean(
        (env.SERPAPI_API_KEY || '').trim() || (env.AVIATIONSTACK_API_KEY || '').trim(),
      )
      const hasBackendUrl = Boolean((env.BACKEND_URL || '').trim())
      if (hasWorkerFlightKey || !hasBackendUrl) {
        return withSecurityHeaders(await handleCheckLiveFlights(request, env))
      }
    }

    if (url.pathname.startsWith('/api/')) {
      const backendBase = (env.BACKEND_URL || '').trim().replace(/\/+$/, '')
      if (backendBase) {
        try {
          const targetUrl = `${backendBase}${url.pathname}${url.search}`
          const proxyHeaders = new Headers(request.headers)
          proxyHeaders.delete('host')
          const upstreamRes = await fetch(targetUrl, {
            method: request.method,
            headers: proxyHeaders,
            body:
              request.method !== 'GET' && request.method !== 'HEAD'
                ? request.body
                : undefined,
            redirect: 'follow',
          })
          return withSecurityHeaders(upstreamRes)
        } catch (err) {
          return withSecurityHeaders(
            jsonResponse(
              {
                detail: `Failed to reach Python backend (${err?.message || 'upstream error'}).`,
              },
              502,
            ),
          )
        }
      }

      return withSecurityHeaders(
        jsonResponse(
          {
            detail:
              'Backend URL not configured. Set BACKEND_URL in Cloudflare Workers to your live Python FastAPI server.',
          },
          501,
        ),
      )
    }

    return withSecurityHeaders(await env.ASSETS.fetch(request))
  },
}
