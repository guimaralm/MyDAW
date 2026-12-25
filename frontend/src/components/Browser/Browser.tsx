import { useState } from 'react'
import { openProjectData } from '../../actions'
import { EFFECT_DEFS, INSTRUMENT_DEFS } from '../../audio-engine/devices/params'
import { EFFECT_PRESETS, SYNTH_PRESETS, makeDevice } from '../../audio-engine/devices/presets'
import { RECORDED } from '../../audio-engine/devices/recorded'
import { placeDevice } from '../../lib/deviceActions'
import { setDragDevice, type DragDevice } from '../../lib/drag'
import { EXAMPLE_SONGS, buildSong } from '../../lib/exampleSongs'
import { STYLES, buildStyle } from '../../lib/starters'
import { useProjectStore } from '../../stores/projectStore'
import { useUiStore } from '../../stores/uiStore'
import { Icon } from '../ui/Icon'

interface Item extends DragDevice {
  hint?: string
}
const SECTIONS: { title: string; items: Item[] }[] = [
  { title: 'Instruments', items: Object.values(INSTRUMENT_DEFS).filter((d) => d.type !== 'recorded').map((d) => ({ type: d.type, name: d.name, params: {}, hint: d.hint })) },
  { title: 'Real instruments', items: RECORDED.map((r, inst) => ({ type: 'recorded', name: r.name, params: { inst }, hint: `${r.group}, recorded` })) },
  { title: 'Synth presets', items: SYNTH_PRESETS.map((p) => ({ type: 'synth', ...p })) },
  { title: 'Drum kits', items: INSTRUMENT_DEFS.drums.params[0].options!.map((k, i) => ({ type: 'drums', name: `Kit ${k}`, params: { kit: i } })) },
  { title: 'Effects', items: Object.values(EFFECT_DEFS).map((d) => ({ type: d.type, name: d.name, params: {}, hint: d.hint })) },
  { title: 'Effect presets', items: EFFECT_PRESETS },
]

export function Browser() {
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<Set<string>>(new Set(['Synth presets', 'Effect presets']))
  const q = query.trim().toLowerCase()

  function add(item: Item) {
    const { selectedTrackId } = useUiStore.getState()
    if (selectedTrackId === 'master' && item.type in EFFECT_DEFS) {
      useProjectStore.getState().addDevice('master', makeDevice(item.type, item.params))
    } else placeDevice(item, selectedTrackId)
  }

  return (
    <aside className="flex w-[196px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-panel)]">
      <div className="p-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search sounds"
          aria-label="Search sounds"
          className="w-full rounded-lg bg-[var(--bg-app)] px-2.5 py-1.5 text-xs placeholder:text-[var(--text-faint)] focus:outline focus:outline-1 focus:outline-[var(--accent)]"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {SECTIONS.map((section) => {
          const items = section.items.filter((i) => !q || `${i.name} ${i.hint ?? ''}`.toLowerCase().includes(q))
          if (!items.length) return null
          const isOpen = !!q || !closed.has(section.title)
          return (
            <div key={section.title}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setClosed((c) => {
                  const next = new Set(c)
                  if (!next.delete(section.title)) next.add(section.title)
                  return next
                })}
                className="flex w-full items-center gap-1.5 px-3 pb-1 pt-2.5 text-left text-[11px] font-semibold text-[var(--text-dim)] hover:text-[var(--text)]"
              >
                <Icon name="chevron" size={12} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                {section.title}
              </button>
              {isOpen && items.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  draggable
                  onDragStart={(e) => setDragDevice(e, { type: item.type, params: item.params, name: item.name })}
                  onDoubleClick={() => add(item)}
                  onKeyDown={(e) => e.key === 'Enter' && add(item)}
                  title={`${item.hint ? `${item.hint}. ` : ''}Drag onto a track, or double-click to add`}
                  className="mx-1.5 block w-[calc(100%-12px)] cursor-grab truncate rounded-md py-1 pl-6 pr-2 text-left text-xs text-[var(--text)] hover:bg-[var(--bg-raised)] focus-visible:bg-[var(--bg-raised)]"
                >
                  {item.name}
                </button>
              ))}
            </div>
          )
        })}
        {!q && (
          <div>
            {[
              { title: 'Example songs', items: EXAMPLE_SONGS.map((s) => ({ name: s.name, hint: `${s.genre}, ${s.hint}`, build: () => buildSong(s) })) },
              { title: 'Techno styles', items: STYLES.map((s) => ({ name: s.name, hint: s.hint, build: () => buildStyle(s) })) },
            ].map((group) => (
              <div key={group.title}>
                <h3 className="px-3 pb-1 pt-3 text-[11px] font-semibold text-[var(--text-dim)]">{group.title}</h3>
                {group.items.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    title={item.hint}
                    onClick={() => {
                      const { clips, sessionClips } = useProjectStore.getState()
                      if ((clips.length || sessionClips.length) && !window.confirm(`Replace the open project with "${item.name}"? Unsaved changes will be lost.`)) return
                      openProjectData(item.build())
                    }}
                    className="mx-1.5 block w-[calc(100%-12px)] truncate rounded-md py-1 pl-6 pr-2 text-left text-xs hover:bg-[var(--bg-raised)]"
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
