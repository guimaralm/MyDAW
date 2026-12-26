import { useMemo, useState } from 'react'
import { play, seek, stop } from '../../actions'
import { ROLE_NAMES, STYLES, planParts, type Role, type StyleId } from '../../lib/polish'
import { polish, type PolishResult } from '../../polishActions'
import { useMasteringStore } from '../../stores/masteringStore'
import { projectData, redo, undo, useProjectStore } from '../../stores/projectStore'
import { useUiStore } from '../../stores/uiStore'
import { Button } from '../ui/Button'
import { Select } from '../ui/Select'
import { Dialog } from './Dialog'

const lufs = (v: number) => (v <= -69 ? 'silent' : `${v.toFixed(1)} LUFS`)

export function PolishDialog({ onClose }: { onClose: () => void }) {
  const state = useProjectStore()
  const isPlaying = useUiStore((s) => s.isPlaying)
  const [styleId, setStyleId] = useState<StyleId>('band')
  const [roles, setRoles] = useState<Record<string, Role>>({})
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<PolishResult | null>(null)
  const [version, setVersion] = useState<'before' | 'after'>('after')
  const style = STYLES.find((s) => s.id === styleId)!
  const parts = useMemo(() => planParts(projectData(state), style, roles), [state, style, roles])

  async function run() {
    stop()
    setError('')
    setProgress('Listening to the song…')
    try {
      setResult(await polish(style, roles, setProgress))
      setVersion('after')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setProgress('')
  }
  function show(next: 'before' | 'after') {
    if (!result || next === version) return
    if (next === 'before') undo()
    else redo()
    useMasteringStore.setState(result[next].mastering)
    setVersion(next)
  }
  function listen() {
    if (isPlaying) return stop()
    seek(result!.from)
    play()
  }
  const close = () => {
    if (!progress) onClose()
  }

  if (result) {
    const { removed, accented } = result.tidied
    return (
      <Dialog title="Make it sound good" onClose={close}>
        <p className="text-[13px]">Done. Compare it with how it was, and keep the one you like.</p>
        <div className="my-4 flex items-center gap-3">
          <Button variant="primary" onClick={listen}>{isPlaying ? 'Stop' : 'Listen'}</Button>
          <div className="flex rounded-lg bg-[var(--bg-app)] p-0.5" role="tablist" aria-label="Compare">
            {(['before', 'after'] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={version === v} onClick={() => show(v)} className={`rounded-md px-3 py-1.5 text-xs capitalize ${version === v ? 'bg-[var(--bg-raised-hover)] text-[var(--text)]' : 'text-[var(--text-dim)]'}`}>
                {v}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-[var(--text-dim)]">{lufs(result[version].lufs)}</span>
        </div>
        <ul className="space-y-1 text-xs text-[var(--text-dim)]">
          {result.sounds.map((s, i) => <li key={i}>{s.track}: <span className="text-[var(--text)]">{s.sound}</span></li>)}
          <li>Levels, EQ, space and stereo position set for every track</li>
          {removed > 0 && <li>{removed} stray {removed === 1 ? 'note' : 'notes'} removed</li>}
          {accented > 0 && <li>Accents added to {accented} notes that were all equally loud</li>}
          <li>Mastered to {lufs(result.after.lufs)}</li>
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { stop(); show('before'); setResult(null) }}>Try another style</Button>
          <Button onClick={close}>{version === 'after' ? 'Keep it' : 'Keep the original'}</Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title="Make it sound good" onClose={close} width="max-w-xl">
      <p className="text-xs text-[var(--text-dim)]">Picks sounds for each track, cleans up the notes, then mixes and masters. You can compare and undo.</p>
      <div className="my-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Style">
        {STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === styleId}
            disabled={!!progress}
            onClick={() => setStyleId(s.id)}
            className={`rounded-xl p-3 text-left ${s.id === styleId ? 'bg-[var(--bg-raised-hover)] ring-1 ring-inset ring-[var(--accent)]' : 'bg-[var(--bg-raised)] hover:bg-[var(--bg-raised-hover)]'}`}
          >
            <span className="block text-[13px] font-medium">{s.name}</span>
            <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-dim)]">{s.hint}</span>
          </button>
        ))}
      </div>
      {parts.length > 0 && (
        <>
          <h3 className="mb-1 text-[11px] text-[var(--text-dim)]">What each track does. Correct any that are wrong.</h3>
          <ul className="divide-y divide-[var(--border)]">
            {parts.map((part) => (
              <li key={part.trackId} className="flex h-9 items-center gap-3 text-xs">
                <span className="min-w-0 flex-1 truncate">{state.tracks.find((t) => t.id === part.trackId)?.name}</span>
                <Select
                  value={part.role}
                  title={`Role of ${state.tracks.find((t) => t.id === part.trackId)?.name}`}
                  className="w-28"
                  options={Object.entries(ROLE_NAMES).map(([value, label]) => ({ value: value as Role, label }))}
                  onChange={(role) => setRoles((r) => ({ ...r, [part.trackId]: role }))}
                />
                <span className="w-36 truncate text-[var(--text-dim)]">{part.sound?.name ?? 'Keeps its sound'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-xs text-[var(--danger)]">{error}</p>}
      <div className="mt-5 flex items-center justify-end gap-3">
        <span role="status" className="mr-auto text-xs text-[var(--text-dim)]">{progress}</span>
        <Button variant="primary" disabled={!!progress || !parts.length} onClick={() => void run()}>{progress ? 'Working…' : 'Make it sound good'}</Button>
      </div>
    </Dialog>
  )
}
