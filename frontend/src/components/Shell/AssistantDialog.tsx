import { useState, type ReactNode } from 'react'
import { setBridgeEnabled, useBridgeStore } from '../../remote/bridge'
import { replaceLink, setRelayEnabled, useRelayStore } from '../../remote/relay'
import { Button } from '../ui/Button'
import { Dialog } from './Dialog'

const REMOTE = {
  off: 'Off',
  connecting: 'Connecting…',
  ready: 'Ready. Keep this tab open while your assistant works.',
  offline: 'No connection. Trying again…',
  elsewhere: 'Another MyDAW tab has taken over.',
  unavailable: "This copy of MyDAW isn't set up for it.",
}
const LOCAL = {
  off: 'Off',
  searching: 'Waiting for an assistant on this computer…',
  connected: 'Connected. Ask your assistant for something.',
  blocked: 'Your browser is blocking it. Click the icon left of the address, allow access to apps on this device or the local network, then reload.',
  elsewhere: 'Another MyDAW tab has taken over.',
}
const CODE = 'block select-text overflow-x-auto whitespace-pre rounded-md bg-[var(--bg-app)] p-2.5 font-mono text-[11px] leading-relaxed'

function Way({ title, status, good, enabled, primary, onToggle, children }: { title: string; status: string; good: boolean; enabled: boolean; primary?: boolean; onToggle: () => void; children?: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-raised)] p-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="font-semibold text-[var(--text)]">{title}</h3>
          <p role="status" className={good ? 'text-[#3ecf8e]' : ''}>{status}</p>
        </div>
        <Button className="shrink-0" variant={primary && !enabled ? 'primary' : 'default'} onClick={onToggle}>{enabled ? 'Turn off' : 'Turn on'}</Button>
      </div>
      {children}
    </section>
  )
}

export function AssistantDialog({ onClose }: { onClose: () => void }) {
  const local = useBridgeStore()
  const remote = useRelayStore()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(remote.link!)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard access: the link is there to select by hand.
    }
  }

  return (
    <Dialog title="Control with an AI assistant" onClose={onClose} width="max-w-lg">
      <div className="flex flex-col gap-3 text-xs leading-relaxed text-[var(--text-dim)]">
        <p>Let Claude, ChatGPT or any app that speaks MCP write parts, mix and arrange in this project while you watch. You can undo what it does to the music with ⌘Z.</p>

        <Way title="From anywhere" status={REMOTE[remote.status]} good={remote.status === 'ready'} enabled={remote.enabled} primary onToggle={() => setRelayEnabled(!remote.enabled)}>
          {remote.enabled && remote.link && (
            <>
              <div className="flex items-center gap-2">
                <input
                  readOnly value={remote.link} aria-label="Private link" onFocus={(e) => e.target.select()}
                  className="min-w-0 flex-1 rounded-md bg-[var(--bg-app)] px-2.5 py-2 font-mono text-[11px] text-[var(--text)]"
                />
                <Button variant="primary" className="shrink-0" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
              </div>
              <p>Add it to your assistant as a custom connector (a remote MCP server), with no sign-in. In Claude, that is in Settings → Connectors. You only do this once.</p>
              <div className="flex items-start justify-between gap-4">
                <p>Anyone with this link can change the project open here. If it gets out, make a new one and the old one stops working.</p>
                <Button size="sm" className="shrink-0" onClick={replaceLink}>New link</Button>
              </div>
            </>
          )}
        </Way>

        <Way title="From this computer only" status={LOCAL[local.status]} good={local.status === 'connected'} enabled={local.enabled} onToggle={() => setBridgeEnabled(!local.enabled)}>
          <details>
            <summary className="cursor-pointer">Nothing goes through the internet, and it can import your files. How to set it up</summary>
            <p className="mb-1.5 mt-2">Get the code from github.com/guimaralm/MyDAW and run <code>npm install</code> in it. Then, for Claude Code:</p>
            <code className={CODE}>claude mcp add mydaw -- node /path/to/MyDAW/mcp/server.js</code>
            <p className="mb-1.5 mt-3">For apps set up with a JSON file, such as Claude Desktop or Cursor:</p>
            <code className={CODE}>{`{ "mcpServers": { "mydaw": {
  "command": "node",
  "args": ["/path/to/MyDAW/mcp/server.js"]
} } }`}</code>
            <p className="mt-3">If the browser asks whether this site may reach devices on your local network, allow it.</p>
          </details>
        </Way>
      </div>
    </Dialog>
  )
}
