import { useEffect, useRef, useState } from 'react'
import { addMidiTrack, barSeconds, importFiles, loadSample } from '../../actions'
import { audioEngine } from '../../audio-engine/AudioEngine'
import { makeDevice } from '../../audio-engine/devices/presets'
import { setDragSound } from '../../lib/drag'
import { CATEGORIES, LIBRARY, cook, type LibrarySample } from '../../lib/sampleLibrary'
import { sampleFile } from '../../lib/samples'
import { SAMPLE_COMMANDS } from '../../remote/sampleCommands'
import { setUi, toast, useUiStore } from '../../stores/uiStore'
import { Icon } from '../ui/Icon'

const TITLES: Record<string, string> = { kick: 'Kicks', rumble: 'Rumbles & subs', bass: 'Bass hits', metal: 'Metal', percussion: 'Percussion', hat: 'Hats', snare: 'Snares & claps', break: 'Drum breaks', loop: 'Loops', impact: 'Impacts', riser: 'Risers & falls', texture: 'Textures', drone: 'Drones', stab: 'Stabs', voice: 'Machine voices', glitch: 'Glitches' }

async function add(s: LibrarySample) {
  const { selectedTrackId } = useUiStore.getState()
  try {
    // Loops go in time with the song; the rest just lands at the playhead.
    if (s.bpm) await SAMPLE_COMMANDS.load_sample({ sample: s.id, as: 'clip', start_bar: 1 + audioEngine.getCurrentTime() / barSeconds() })
    else await importFiles([await sampleFile(s.id)], { trackId: selectedTrackId ?? undefined, at: audioEngine.getCurrentTime() })
  } catch (e) {
    toast((e as Error).message, true)
  }
}

/** Every sample in MyDAW's own library, by category. Each is made the first time it's heard. */
export function LibrarySounds({ query }: { query: string }) {
  const [open, setOpen] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [making, setMaking] = useState<string | null>(null)
  const source = useRef<AudioBufferSourceNode | null>(null)
  const wanted = useRef<string | null>(null)
  const stop = () => {
    wanted.current = null
    source.current?.stop()
    source.current = null
    setPlaying(null)
    setMaking(null)
  }
  useEffect(() => () => {
    wanted.current = null
    source.current?.stop()
  }, [])

  async function listen(s: LibrarySample) {
    const again = playing === s.id || making === s.id
    stop()
    if (again) return
    wanted.current = s.id
    setMaking(s.id)
    try {
      const buffer = await cook(s)
      if (wanted.current !== s.id) return
      const node = await audioEngine.playOnce(buffer)
      if (wanted.current !== s.id) return node.stop()
      source.current = node
      node.onended = () => setPlaying((p) => (p === s.id && source.current === node ? null : p))
      setPlaying(s.id)
    } catch (e) {
      toast((e as Error).message, true)
    }
    setMaking((m) => (m === s.id ? null : m))
  }

  return CATEGORIES.map((category) => {
    const items = LIBRARY.filter((s) => s.category === category && (!query || `${s.name} ${category} ${s.character.join(' ')}`.toLowerCase().includes(query)))
    if (!items.length) return null
    const isOpen = !!query || open === category
    return (
      <div key={category}>
        <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : category)} className="flex w-full items-center gap-1.5 py-1 pl-6 pr-3 text-left text-[11px] text-[var(--text-dim)] hover:text-[var(--text)]">
          <Icon name="chevron" size={12} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
          {TITLES[category]}
          <span className="ml-auto text-[var(--text-faint)]">{items.length}</span>
        </button>
        {isOpen && items.map((s) => (
          <div
            key={s.id} draggable data-sample={s.id}
            onDragStart={(e) => setDragSound(e, { sample: s.id })}
            onDoubleClick={() => void add(s)}
            onContextMenu={(e) => {
              e.preventDefault()
              setUi({ menu: { x: e.clientX, y: e.clientY, items: [
                { label: 'Add to the song', onClick: () => void add(s) },
                { label: 'Play it on the keys', onClick: () => void sampleFile(s.id).then((f) => loadSample(addMidiTrack(makeDevice('sampler'), s.name), f)).catch((x: Error) => toast(x.message, true)) },
              ] } })
            }}
            title={`${s.name}: ${s.character.join(', ')}. Drag onto a track or a drum pad, or double-click to add at the playhead`}
            className="group mx-1.5 flex cursor-grab items-center gap-1 rounded-md pl-4 pr-1.5 text-xs hover:bg-[var(--bg-raised)]"
          >
            <button type="button" aria-label={`${playing === s.id ? 'Stop' : 'Listen to'} ${s.name}`} onClick={() => void listen(s)} onDoubleClick={(e) => e.stopPropagation()} className={`grid h-6 w-6 shrink-0 place-items-center text-[var(--text-dim)] hover:text-[var(--text)] ${making === s.id ? 'animate-pulse' : ''}`}>
              <Icon name={playing === s.id || making === s.id ? 'stop' : 'play'} size={10} />
            </button>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="text-[10px] text-[var(--text-faint)] group-focus-within:hidden group-hover:hidden">{s.bpm ?? s.key ?? ''}</span>
            <button type="button" aria-label={`Add ${s.name} to the song`} onClick={() => void add(s)} onDoubleClick={(e) => e.stopPropagation()} className="hidden px-1 text-sm leading-none text-[var(--text-dim)] hover:text-[var(--text)] group-focus-within:block group-hover:block">+</button>
          </div>
        ))}
      </div>
    )
  })
}
