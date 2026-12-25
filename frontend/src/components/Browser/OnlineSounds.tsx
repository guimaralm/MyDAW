import { useEffect, useRef, useState } from 'react'
import { addMidiTrack, importFiles, loadSample } from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { makeDevice } from '../../audio-engine/devices/presets'
import { setDragSound } from '../../lib/drag'
import { downloadSound, searchSounds, type OnlineSound, type SoundKind } from '../../lib/onlineSounds'
import { setUi, toast, useUiStore } from '../../stores/uiStore'
import { Icon } from '../ui/Icon'
import { Select } from '../ui/Select'

const KINDS: { value: SoundKind; label: string }[] = [
  { value: 'any', label: 'Any length' }, { value: 'hit', label: 'Short hits' }, { value: 'loop', label: 'Loops' },
]
const IDEAS = ['clap', 'vinyl crackle', 'riser', 'vocal', 'impact', 'rain', 'crowd', 'conga']
const length = (s: number) => (s < 10 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`)

async function addToSong(sound: OnlineSound) {
  try {
    const { selectedTrackId } = useUiStore.getState()
    await importFiles([await downloadSound(sound)], { trackId: selectedTrackId ?? undefined, at: audioEngine.getCurrentTime() })
  } catch (e) {
    toast((e as Error).message, true)
  }
}
async function playOnKeys(sound: OnlineSound) {
  try {
    const file = await downloadSound(sound)
    await loadSample(addMidiTrack(makeDevice('sampler'), sound.name), file)
  } catch (e) {
    toast((e as Error).message, true)
  }
}

export function OnlineSounds({ query, asked, onSearch }: { query: string; /** Changes when the person presses Enter. */ asked: number; onSearch: (query: string) => void }) {
  const [kind, setKind] = useState<SoundKind>('any')
  const [state, setState] = useState<{ q: string; kind: SoundKind; page: number; sounds: OnlineSound[]; more: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState<string | null>(null)
  const player = useRef<HTMLAudioElement | null>(null)
  const latest = useRef(0)

  async function search(q: string, k: SoundKind, page: number) {
    if (!q.trim()) return
    const turn = ++latest.current
    setBusy(true)
    setError('')
    try {
      const found = await searchSounds(q, k, page)
      if (turn !== latest.current) return
      setState((s) => ({ q, kind: k, page, more: found.more, sounds: page > 1 && s ? [...s.sounds, ...found.sounds.filter((n) => !s.sounds.some((o) => o.id === n.id))] : found.sounds }))
    } catch (e) {
      if (turn === latest.current) setError((e as Error).message)
    }
    if (turn === latest.current) setBusy(false)
  }
  const run = useRef(search)
  useEffect(() => {
    run.current = search
  })
  useEffect(() => {
    if (asked) void run.current(query, kind, 1)
    // Searching on every keystroke would use up the daily allowance.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])
  useEffect(() => () => player.current?.pause(), [])

  function listen(sound: OnlineSound) {
    player.current?.pause()
    if (playing === sound.id) return setPlaying(null)
    const audio = new Audio(sound.url.replace('-hq.', '-lq.'))
    player.current = audio
    const done = () => setPlaying((p) => (p === sound.id && player.current === audio ? null : p))
    audio.onended = done
    audio.play().catch((e: Error) => {
      done()
      if (e.name !== 'AbortError') toast(`Couldn't play "${sound.name}".`, true)
    })
    setPlaying(sound.id)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-2 pb-2">
        <Select value={kind} options={KINDS} title="Length" className="w-full" onChange={(k) => { setKind(k); if (state) void search(state.q, k, 1) }} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-3" aria-busy={busy}>
        {error && <p role="alert" className="px-3 py-2 text-[11px] leading-snug text-[var(--danger)]">{error}</p>}
        {!state && !busy && !error && (
          <div className="px-3">
            <p className="text-[11px] leading-snug text-[var(--text-dim)]">Thousands of recorded sounds, free to use in any song. Type what you need and press Enter, or try:</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {IDEAS.map((idea) => (
                <button key={idea} type="button" onClick={() => onSearch(idea)} className="rounded-md bg-[var(--bg-raised)] px-2 py-1 text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]">{idea}</button>
              ))}
            </div>
          </div>
        )}
        {state && !busy && !error && !state.sounds.length && <p className="px-3 text-[11px] text-[var(--text-dim)]">Nothing for “{state.q}”. English words find the most.</p>}
        {state?.sounds.map((sound) => (
          <div
            key={sound.id}
            draggable
            data-sound={sound.id}
            onDragStart={(e) => setDragSound(e, { url: sound.url, name: sound.name })}
            onDoubleClick={() => void addToSong(sound)}
            onContextMenu={(e) => {
              e.preventDefault()
              setUi({ menu: { x: e.clientX, y: e.clientY, items: [
                { label: 'Add to the song', onClick: () => void addToSong(sound) },
                { label: 'Play it on the keys', onClick: () => void playOnKeys(sound) },
                { label: 'See it on Freesound', onClick: () => window.open(sound.page, '_blank', 'noopener') },
              ] } })
            }}
            title={`${sound.name}, by ${sound.by}. Drag onto a track or a drum pad, or double-click to add at the playhead`}
            className="group mx-1.5 flex cursor-grab items-center gap-1 rounded-md pr-1.5 text-xs hover:bg-[var(--bg-raised)]"
          >
            <button type="button" aria-label={`${playing === sound.id ? 'Stop' : 'Listen to'} ${sound.name}`} onClick={() => listen(sound)} onDoubleClick={(e) => e.stopPropagation()} className="grid h-7 w-6 shrink-0 place-items-center text-[var(--text-dim)] hover:text-[var(--text)]">
              <Icon name={playing === sound.id ? 'stop' : 'play'} size={11} />
            </button>
            <span className="min-w-0 flex-1 truncate">{sound.name}</span>
            <span className="text-[10px] text-[var(--text-faint)] group-focus-within:hidden group-hover:hidden">{length(sound.seconds)}</span>
            <button type="button" aria-label={`Add ${sound.name} to the song`} onClick={() => void addToSong(sound)} onDoubleClick={(e) => e.stopPropagation()} className="hidden px-1 text-sm leading-none text-[var(--text-dim)] hover:text-[var(--text)] group-focus-within:block group-hover:block">+</button>
          </div>
        ))}
        {busy && <p role="status" className="px-3 py-2 text-[11px] text-[var(--text-dim)]">Searching…</p>}
        {state?.more && !busy && (
          <button type="button" onClick={() => void search(state.q, state.kind, state.page + 1)} className="mx-3 mt-2 text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]">Show more</button>
        )}
      </div>
    </div>
  )
}
