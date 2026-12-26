import { useBridgeStore } from '../../remote/bridge'
import { useRelayStore } from '../../remote/relay'
import { useLastAction } from '../../remote/run'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

export function AssistantButton({ onClick, size = 'sm' }: { onClick: () => void; size?: 'sm' | 'md' }) {
  const local = useBridgeStore((s) => s.status)
  const remote = useRelayStore((s) => s.status)
  const { lastAction } = useLastAction()
  const dot =
    local === 'connected' || remote === 'ready' ? 'bg-white'
    : local === 'searching' || remote === 'connecting' || remote === 'offline' ? 'animate-pulse bg-[var(--text-faint)]'
    : local === 'off' && remote === 'off' ? null
    : 'bg-[var(--danger)]'
  return (
    <Button size={size} onClick={onClick} title={lastAction ? `Assistant. Last change: ${lastAction}` : 'Let an AI assistant control this project'}>
      <span className="flex items-center gap-1.5">
        <Icon name="assistant" size={14} />
        <span className={size === 'sm' ? 'max-[1180px]:sr-only' : ''}>Assistant</span>
        {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
      </span>
    </Button>
  )
}
