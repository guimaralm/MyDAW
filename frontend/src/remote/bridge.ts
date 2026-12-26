import { create } from 'zustand'
import { runRemote } from './run'

/** Where mcp/server.js listens on this computer. */
export const BRIDGE_URL = 'ws://127.0.0.1:7420'
const REMEMBER = 'mydaw.assistant'

interface BridgeState {
  /** The user has allowed an assistant to control the project. */
  enabled: boolean
  status: 'off' | 'searching' | 'connected' | 'elsewhere' | 'blocked'
}
export const useBridgeStore = create<BridgeState>(() => ({ enabled: false, status: 'off' }))

let socket: WebSocket | null = null
let retry = 0

/** Chrome asks before a public site may talk to this computer, and fails silently if the answer was no. */
async function isBlocked(): Promise<boolean> {
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state === 'denied'
    } catch {
      // This browser doesn't know that name.
    }
  }
  return false
}

function connect(): void {
  window.clearTimeout(retry)
  const ws = new WebSocket(BRIDGE_URL)
  socket = ws
  if (useBridgeStore.getState().status !== 'blocked') useBridgeStore.setState({ status: 'searching' })
  ws.onopen = () => useBridgeStore.setState({ status: 'connected' })
  ws.onmessage = (event) => {
    const { id, name, args } = JSON.parse(event.data as string) as { id: number; name: string; args: Record<string, unknown> }
    void runRemote(name, args, () => socket === ws).then((reply) => {
      if (reply && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, ...reply }))
    })
  }
  ws.onclose = (event) => {
    if (socket !== ws) return
    socket = null
    // 4000: the server moved on to another MyDAW tab. Reconnecting would only steal it back.
    if (event.code === 4000) useBridgeStore.setState({ status: 'elsewhere', enabled: false })
    else {
      void isBlocked().then((blocked) => {
        if (!socket && useBridgeStore.getState().enabled) useBridgeStore.setState({ status: blocked ? 'blocked' : 'searching' })
      })
      retry = window.setTimeout(connect, 4000)
    }
  }
}

export function setBridgeEnabled(enabled: boolean): void {
  localStorage.setItem(REMEMBER, enabled ? '1' : '')
  useBridgeStore.setState({ enabled })
  if (enabled) {
    if (!socket) connect()
    return
  }
  window.clearTimeout(retry)
  const ws = socket
  socket = null
  ws?.close()
  useBridgeStore.setState({ status: 'off' })
}

/** Pick up where the last visit left off. */
export function restoreBridge(busyElsewhere = false): void {
  if (!localStorage.getItem(REMEMBER)) return
  if (busyElsewhere) useBridgeStore.setState({ status: 'elsewhere' })
  else setBridgeEnabled(true)
}
