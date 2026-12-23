import { useRef, useState } from 'react'
import { importAsStems, importFiles, newProject, openProjectData } from '../../actions'
import { EXAMPLE_SONGS, buildSong } from '../../lib/exampleSongs'
import { STYLES, buildStyle } from '../../lib/starters'
import { Button } from '../ui/Button'
import { AssistantButton } from './AssistantButton'
import { StemJobs } from './StemJobs'

/** First run: bring music in, start from a style, or open an empty project. */
export function WelcomeScreen({ onProjects, onAssistant, onLearn }: { onProjects: () => void; onAssistant: () => void; onLearn: () => void }) {
  const files = useRef<HTMLInputElement>(null)
  const song = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  return (
    <div
      className="flex h-full flex-col items-center gap-7 overflow-y-auto px-6 py-10"
      onDragOver={(e) => {
        e.preventDefault()
        setIsDragging(true)
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setIsDragging(false)
        void importFiles(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="mt-auto text-center">
        <h1 className="text-3xl font-semibold tracking-tight">MyDAW</h1>
        <p className="mt-1.5 text-[13px] text-[var(--text-dim)]">Make a track from scratch, or bring one in to edit and master.</p>
      </div>

      <div className={`flex w-full max-w-2xl flex-col items-center gap-4 rounded-xl border-2 border-dashed px-8 py-9 transition-colors ${isDragging ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-strong)] bg-[var(--bg-panel)]'}`}>
        <span className="text-[15px] font-medium">Drop audio, MIDI or a .zip of loops</span>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={newProject}>Empty project</Button>
          <Button onClick={onLearn} title="Tutorials for everything, from a first beat to a finished master">Learn step by step</Button>
          <Button onClick={() => files.current?.click()}>Import audio or MIDI…</Button>
          <Button onClick={() => song.current?.click()} title="Vocals, drums, bass and other. Needs the separation service running.">Split a song into stems…</Button>
          <Button variant="ghost" onClick={onProjects}>Open saved…</Button>
          <AssistantButton onClick={onAssistant} />
        </div>
        <input ref={files} type="file" multiple accept="audio/*,.mid,.midi,.zip" className="hidden" onChange={(e) => { void importFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
        <input ref={song} type="file" multiple accept="audio/*" className="hidden" onChange={(e) => { void importAsStems(Array.from(e.target.files ?? [])); e.target.value = '' }} />
      </div>

      <div className="w-full max-w-2xl">
        <h2 className="mb-2 text-xs font-semibold text-[var(--text-dim)]">Open an example song</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {EXAMPLE_SONGS.map((song) => (
            <button key={song.name} type="button" onClick={() => openProjectData(buildSong(song))} className="rounded-lg border border-[var(--border)] bg-[var(--bg-panel)] p-3 text-left hover:border-[var(--accent)] hover:bg-[var(--bg-raised)]">
              <span className="block text-[13px] font-medium">{song.name}</span>
              <span className="block text-[11px] text-[var(--accent-hover)]">{song.genre}</span>
              <span className="mt-1 block text-[11px] leading-snug text-[var(--text-dim)]">{song.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="w-full max-w-2xl">
        <h2 className="mb-2 text-xs font-semibold text-[var(--text-dim)]">Start from a techno style</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STYLES.map((style) => (
            <button key={style.name} type="button" onClick={() => openProjectData(buildStyle(style))} className="rounded-lg border border-[var(--border)] bg-[var(--bg-panel)] p-3 text-left hover:border-[var(--accent)] hover:bg-[var(--bg-raised)]">
              <span className="block text-[13px] font-medium">{style.name}</span>
              <span className="mt-1 block text-[11px] leading-snug text-[var(--text-dim)]">{style.hint}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mb-auto w-full max-w-2xl"><StemJobs /></div>
    </div>
  )
}
