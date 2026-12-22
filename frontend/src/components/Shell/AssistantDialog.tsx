import { setBridgeEnabled, useBridgeStore } from '../../remote/bridge'
import { Button } from '../ui/Button'
import { Dialog } from './Dialog'

const STATUS = {
  off: 'Off. Nothing outside this page can touch your project.',
  searching: 'Waiting for an assistant on this computer…',
  connected: 'Connected. Ask your assistant for something.',
  blocked: 'Your browser is blocking it. Click the icon left of the address, allow access to apps on this device or the local network, then reload.',
  elsewhere: 'Another MyDAW tab has taken over the connection.',
}
const CODE = 'block select-text overflow-x-auto whitespace-pre rounded-md bg-[var(--bg-app)] p-2.5 font-mono text-[11px] leading-relaxed'

export function AssistantDialog({ onClose }: { onClose: () => void }) {
  const { enabled, status } = useBridgeStore()
  return (
    <Dialog title="Control with an AI assistant" onClose={onClose} width="max-w-lg">
      <div className="flex flex-col gap-4 text-xs leading-relaxed text-[var(--text-dim)]">
        <p>Let Claude, or any app that speaks MCP, write parts, mix and arrange in this project while you watch. You can undo what it does to the music with ⌘Z.</p>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--bg-raised)] p-3">
          <span role="status" className={status === 'connected' ? 'text-[#3ecf8e]' : ''}>{STATUS[status]}</span>
          <Button variant={enabled ? 'default' : 'primary'} onClick={() => setBridgeEnabled(!enabled)}>{enabled ? 'Turn off' : 'Allow control'}</Button>
        </div>
        <div>
          <h3 className="mb-1.5 font-semibold text-[var(--text)]">Set it up once</h3>
          <p className="mb-1.5">Get the code from github.com/guimaralm/MyDAW and run <code>npm install</code> in it. Then, for Claude Code:</p>
          <code className={CODE}>claude mcp add mydaw -- node /path/to/MyDAW/mcp/server.js</code>
          <p className="mb-1.5 mt-3">For Claude Desktop, in Settings → Developer → Edit Config:</p>
          <code className={CODE}>{`{ "mcpServers": { "mydaw": {
  "command": "node",
  "args": ["/path/to/MyDAW/mcp/server.js"]
} } }`}</code>
        </div>
        <p>It works only from this computer. If the browser asks whether this site may reach devices on your local network, allow it.</p>
      </div>
    </Dialog>
  )
}
