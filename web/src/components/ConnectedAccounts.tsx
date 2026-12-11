import { useCallback, useEffect, useRef, useState } from 'react'
import type { GoogleCapability, GoogleConnections, GoogleConnectionApp, GoogleDisconnectResult } from '../types'

type AuthFetch = (input: string, init?: RequestInit) => Promise<Response>

const BASE = 'https://api.proappstore.online/v1/connectors/google-calendar/connections'
const GOOGLE_CONNECTIONS_URL = 'https://myaccount.google.com/connections'

const CAPABILITY_TEXT: Record<GoogleCapability, string> = {
  'calendar.read': 'Read your calendars',
  'meet.read': 'Read Google Meet records',
  'calendar.write': 'Create and update calendar events',
}

const SAVED_NOTE = 'Records an app already saved are not deleted.'

class ApiError extends Error {
  code: string
  constructor(code: string) { super(code); this.code = code }
}

const ERROR_TEXT: Record<string, string> = {
  recent_sign_in_required: 'For your safety, sign in again before disconnecting Google.',
  connection_changed: 'This connection changed since you loaded the page. It has been reloaded, so please check it and try again.',
  cross_app_acknowledgement_required: 'The list of apps changed since you loaded the page. It has been reloaded, so please review it and confirm again.',
  personal_sign_in_required: 'Sign in with your own ProAppStore account to manage Google access. A shared or app-linked sign-in cannot do this.',
}

const RELOAD_CODES = new Set(['connection_changed', 'cross_app_acknowledgement_required'])

type Pending = { kind: 'app'; app: GoogleConnectionApp } | { kind: 'all' }

const buttonBase = 'rounded-xl px-4 py-2 text-sm font-semibold min-h-11 disabled:opacity-60'
const secondaryButton = `${buttonBase} border border-[var(--line)] text-[var(--ink)] hover:bg-[var(--panel-hover)]`
const dangerButton = `${buttonBase} bg-[var(--error)] text-white`

export function ConnectedAccounts({ authFetch, onSignInAgain }: { authFetch: AuthFetch; onSignInAgain: () => void }) {
  const [data, setData] = useState<GoogleConnections | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const confirmRef = useRef<HTMLDivElement>(null)

  const call = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const res = await authFetch(`${BASE}${path}`, init)
    const body = await res.json().catch(() => ({})) as { error?: string }
    if (!res.ok) throw new ApiError(body.error ?? `http_${res.status}`)
    return body as T
  }, [authFetch])

  const load = useCallback(async () => {
    try {
      setData(await call<GoogleConnections>(''))
      setLoadError(null)
    } catch (e) {
      setLoadError(e instanceof ApiError && ERROR_TEXT[e.code] ? ERROR_TEXT[e.code]! : 'Could not load your Google connections.')
    }
  }, [call])

  useEffect(() => { void load() }, [load])
  useEffect(() => { if (pending) confirmRef.current?.focus() }, [pending])

  const run = async (action: () => Promise<string>) => {
    setBusy(true); setActionError(null); setNeedsSignIn(false); setNotice(null)
    try {
      setNotice(await action())
      setPending(null)
      await load()
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'unknown'
      setActionError(ERROR_TEXT[code] ?? 'Something went wrong. Nothing was changed. Please try again.')
      setNeedsSignIn(code === 'recent_sign_in_required')
      if (RELOAD_CODES.has(code)) { setPending(null); await load() }
    } finally {
      setBusy(false)
    }
  }

  const post = (path: string, body: unknown) => call<GoogleDisconnectResult>(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  const confirm = () => {
    if (!pending || !data?.account) return
    const account = data.account
    if (pending.kind === 'app') {
      const { app } = pending
      return run(async () => {
        await post(`/apps/${encodeURIComponent(app.app_id)}/revoke`, { expected_authorization_version: app.authorization_version })
        return `${app.name} can no longer use your Google account. ${SAVED_NOTE}`
      })
    }
    return run(async () => {
      const result = await post('/disconnect', { expected_version: account.version, acknowledged_apps: data.apps.length })
      return result.provider_revoked === false
        ? `Google access was ended for every app, but Google could not be told to drop it. Finish at ${GOOGLE_CONNECTIONS_URL}. ${SAVED_NOTE}`
        : `Google was disconnected for every app. ${SAVED_NOTE}`
    })
  }

  const cancel = () => setPending(null)

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-bold text-[var(--ink)]">Connected accounts</h2>

      {notice && (
        <p role="status" className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-sm text-[var(--ink)]">
          {notice}{notice.includes('Finish at') && (
            <> <a href={GOOGLE_CONNECTIONS_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--accent)] underline">Open Google connections</a></>
          )}
        </p>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-[var(--error)] p-4 text-sm text-[var(--ink)]">
          <p>{actionError}</p>
          {needsSignIn && <button onClick={onSignInAgain} className={`${secondaryButton} mt-3`}>Sign in again</button>}
        </div>
      )}

      {!data && !loadError && <p className="text-sm text-[var(--muted)]" role="status">Loading your connections...</p>}

      {loadError && (
        <div role="alert" className="rounded-2xl border border-[var(--error)] p-6">
          <p className="text-sm text-[var(--ink)]">{loadError}</p>
          <button onClick={() => { setLoadError(null); void load() }} className={`${secondaryButton} mt-3`}>Try again</button>
        </div>
      )}

      {data && !data.account && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6">
          <h3 className="font-bold text-[var(--ink)]">No Google account connected</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">
            When an app asks to use your Google Calendar and you allow it, it will appear here so you can take access away again.
          </p>
        </div>
      )}

      {data?.account && (
        <>
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Google account</p>
            <p className="mt-1 break-all text-lg font-bold text-[var(--ink)]">{data.account.email ?? 'Connected'}</p>
            <p className="mt-1 text-sm text-[var(--muted)]">{SAVED_NOTE}</p>
          </div>

          <h3 className="text-sm font-semibold text-[var(--ink)]">Apps that can use this account</h3>
          {data.apps.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No app currently has access.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.apps.map(a => (
                <li key={a.app_id} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-[var(--ink)]">{a.name}</p>
                      <ul className="mt-1 list-disc pl-5 text-sm text-[var(--muted)]">
                        {a.capabilities.map(c => <li key={c}>{CAPABILITY_TEXT[c] ?? c}</li>)}
                      </ul>
                      {a.legacy && (
                        <p className="mt-2 text-xs text-[var(--warning)]">Granted before the current consent screen existed.</p>
                      )}
                    </div>
                    <button onClick={() => { setActionError(null); setNotice(null); setPending({ kind: 'app', app: a }) }} disabled={busy} className={secondaryButton}>
                      Remove <span className="sr-only">{a.name}'s access</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {pending ? (
            <div
              ref={confirmRef}
              tabIndex={-1}
              role="alertdialog"
              aria-labelledby="confirm-title"
              aria-describedby="confirm-body"
              onKeyDown={e => { if (e.key === 'Escape') cancel() }}
              className="rounded-2xl border border-[var(--error)] bg-[color-mix(in_srgb,var(--error)_5%,transparent)] p-6"
            >
              {pending.kind === 'app' ? (
                <>
                  <h3 id="confirm-title" className="font-bold text-[var(--error)]">Remove {pending.app.name}?</h3>
                  <p id="confirm-body" className="mt-1 text-sm text-[var(--muted)]">
                    {pending.app.name} will stop being able to use your Google account. Other apps keep their access. {SAVED_NOTE}
                  </p>
                </>
              ) : (
                <>
                  <h3 id="confirm-title" className="font-bold text-[var(--error)]">Disconnect Google for every app?</h3>
                  <div id="confirm-body">
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {data.warning ?? `Disconnecting the Google account ends Google access for every app listed here. ${SAVED_NOTE}`}
                    </p>
                    {data.apps.length > 0 && (
                      <ul className="mt-2 list-disc pl-5 text-sm text-[var(--ink)]">
                        {data.apps.map(a => <li key={a.app_id} className="break-words">{a.name}</li>)}
                      </ul>
                    )}
                  </div>
                </>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <button onClick={confirm} disabled={busy} className={dangerButton}>
                  {busy ? 'Working...' : pending.kind === 'app' ? 'Remove access' : 'Disconnect Google'}
                </button>
                <button onClick={cancel} disabled={busy} className={secondaryButton}>Cancel</button>
              </div>
            </div>
          ) : (
            <button onClick={() => { setActionError(null); setNotice(null); setPending({ kind: 'all' }) }} disabled={busy} className={`${dangerButton} self-start`}>
              Disconnect Google for every app
            </button>
          )}
        </>
      )}

      <p className="text-xs text-[var(--muted)]">
        You can also review what Google has granted at{' '}
        <a href={GOOGLE_CONNECTIONS_URL} target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--ink)]">myaccount.google.com/connections</a>.
      </p>
    </div>
  )
}
