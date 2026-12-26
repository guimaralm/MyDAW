import { create } from 'zustand'
import { runRemote } from './run'

/** Remote control through the website, for assistants that don't run on this computer. See api/_mcp/relay.js. */
interface RelayState {
  enabled: boolean
  status: 'off' | 'connecting' | 'ready' | 'offline' | 'elsewhere' | 'unavailable'
  /** What the user pastes into their assistant. Anyone who has it can control the open project. */
  link: string | null
}
export const useRelayStore = create<RelayState>(() => ({ enabled: false, status: 'off', link: null }))

const STORED = 'mydaw.remote'
/** A link nobody has used in this long stops working. */
const LIFETIME_MS = 30 * 24 * 3600 * 1000
const SILENCE_MS = 60_000

interface Stored { secret: string; used: number; enabled: boolean }

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const newSecret = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

function read(): Stored | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED) ?? 'null') as Stored | null
    return stored?.secret && Date.now() - stored.used < LIFETIME_MS ? stored : null
  } catch {
    return null
  }
}
const write = (stored: Stored) => localStorage.setItem(STORED, JSON.stringify(stored))

const call = (body: object, init?: RequestInit) =>
  fetch('/api/remote/tab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...init })

let session: { secret: string; tab: string; abort: AbortController } | null = null

async function answer(secret: string, body: object): Promise<void> {
  for (let i = 0; i < 3; i++) {
    try {
      if ((await call({ do: 'answer', secret, ...body })).status < 500) return
    } catch {
      // Offline for a moment.
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
}

async function listen(): Promise<void> {
  const me = { secret: read()?.secret ?? newSecret(), tab: crypto.randomUUID(), abort: new AbortController() }
  session = me
  const wanted = () => session === me
  write({ secret: me.secret, used: Date.now(), enabled: true })
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(me.secret)))
  if (!wanted()) return
  useRelayStore.setState({ enabled: true, status: 'connecting', link: `${location.origin}/api/mcp/${base64url(digest)}` })

  let cursor: string | undefined
  while (wanted()) {
    // A sleeping laptop leaves the connection looking open, so go by the heartbeat.
    const attempt = new AbortController()
    const giveUp = () => attempt.abort()
    me.abort.signal.addEventListener('abort', giveUp)
    let watchdog = window.setTimeout(giveUp, SILENCE_MS)
    let clean = false
    try {
      const response = await call({ do: 'listen', secret: me.secret, tab: me.tab, cursor }, { signal: attempt.signal })
      const isRelay = response.headers.get('Content-Type')?.startsWith('application/x-ndjson')
      if (!isRelay && (response.status === 503 || response.status === 404 || response.status === 405 || response.ok)) {
        if (wanted()) stop('unavailable')
        return
      }
      if (!isRelay || !response.body) throw new Error('refused')
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let text = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done || !wanted()) break
        clearTimeout(watchdog)
        watchdog = window.setTimeout(giveUp, SILENCE_MS)
        const lines = (text + value).split('\n')
        text = lines.pop()!
        for (const line of lines) {
          const m = JSON.parse(line) as { cursor?: string; elsewhere?: boolean; call?: string; name: string; args?: Record<string, unknown> }
          if (m.elsewhere) {
            stop('elsewhere')
            return
          }
          if (m.cursor) cursor = m.cursor
          useRelayStore.setState({ status: 'ready' })
          if (m.call) void runRemote(m.name, m.args ?? {}, wanted).then((reply) => reply && answer(me.secret, { call: m.call, ...reply }))
        }
      }
      clean = true
    } catch {
      if (wanted()) useRelayStore.setState({ status: 'offline' })
    } finally {
      clearTimeout(watchdog)
      me.abort.signal.removeEventListener('abort', giveUp)
      attempt.abort()
    }
    // The server hangs up every few minutes by design; anything else deserves a pause.
    if (wanted()) await new Promise((r) => setTimeout(r, clean ? 250 : 4000))
  }
}

function stop(status: RelayState['status']): void {
  session?.abort.abort()
  session = null
  useRelayStore.setState({ status, enabled: false })
}

function leave(): void {
  if (session) void call({ do: 'leave', secret: session.secret, tab: session.tab }, { keepalive: true }).catch(() => {})
}

export function setRelayEnabled(enabled: boolean): void {
  if (enabled) {
    if (!session) void listen()
    return
  }
  leave()
  const stored = read()
  if (stored) write({ ...stored, enabled: false })
  stop('off')
}

/** The old link stops working at once: this tab was the only thing it led to. */
export function replaceLink(): void {
  leave()
  stop('off')
  localStorage.removeItem(STORED)
  void listen()
}

export function restoreRelay(busyElsewhere = false): void {
  window.addEventListener('pagehide', leave)
  // Back from the browser's page cache: the server has already said goodbye to us.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !session) return
    stop('off')
    void listen()
  })
  if (!read()?.enabled) return
  if (busyElsewhere) useRelayStore.setState({ status: 'elsewhere' })
  else void listen()
}
