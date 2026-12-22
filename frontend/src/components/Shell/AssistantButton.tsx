import { useBridgeStore } from '../../remote/bridge'
import { Button } from '../ui/Button'

const DOT = { off: '', searching: 'animate-pulse bg-[var(--warn)]', connected: 'bg-[#3ecf8e]', blocked: 'bg-[var(--danger)]', elsewhere: 'bg-[var(--danger)]' }

export function AssistantButton({ onClick }: { onClick: () => void }) {
  const { status, lastAction } = useBridgeStore()
  return (
    <Button size="sm" onClick={onClick} title={lastAction ? `Assistant. Last change: ${lastAction}` : 'Let an AI assistant control this project'}>
      <span className="flex items-center gap-1.5">
        {status !== 'off' && <span className={`h-1.5 w-1.5 rounded-full ${DOT[status]}`} />}
        Assistant
      </span>
    </Button>
  )
}
