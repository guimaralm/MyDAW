import { startTutorial } from '../../tutorial/store'
import { Button } from '../ui/Button'
import { Dialog } from './Dialog'

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Playing',
    rows: [
      ['Space', 'Play / pause'], ['Home', 'Back to start'], ['R', 'Record'], ['⌘L', 'Loop the selection, or on/off'],
      ['Tab', 'Session / Arrangement'], ['M', 'Typing keyboard: A–L play notes, Z / X change octave'],
    ],
  },
  {
    title: 'Editing',
    rows: [
      ['⌘Z / ⇧⌘Z', 'Undo / redo'], ['⌘C / ⌘X / ⌘V', 'Copy, cut, paste at the playhead'], ['⌘D', 'Duplicate the selection or clip'],
      ['⇧⌘D', 'Copy the selection to a new track'], ['⌘E', 'Cut every track at the playhead'], ['Delete', 'Delete the selection or clip'],
      ['⌘U', 'Quantize notes (piano roll)'], ['⌘A', 'Select all'], ['⌘S', 'Save'], ['Esc', 'Clear the selection'],
    ],
  },
  {
    title: 'Mouse',
    rows: [
      ['Drag a clip title', 'Move it, also to another track'], ['Drag inside a clip', 'Select a range'], ['Alt + drag', 'Move from anywhere on the clip'],
      ['Drag clip edges', 'Trim; MIDI clips loop out'], ['Shift + drag', 'Set the loop'], ['Hold ⌘ while dragging', 'Ignore the grid'],
      ['⌘ + scroll', 'Zoom at the pointer'], ['Double-click a MIDI lane', 'New clip'], ['Right-click', 'More actions'],
    ],
  },
]

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard & mouse" onClose={onClose} width="max-w-lg">
      <div className="mb-3 flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] p-3">
        <p className="text-xs text-[var(--text-dim)]">New here? Make your first loop, step by step.</p>
        <Button size="sm" onClick={() => startTutorial() && onClose()}>Start the tutorial</Button>
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} className="mb-3">
          <h3 className="pb-1 text-[11px] font-semibold text-[var(--text-faint)]">{g.title}</h3>
          <dl>
            {g.rows.map(([keys, label]) => (
              <div key={keys} className="flex items-center justify-between gap-4 border-b border-[var(--border)] py-1.5 last:border-0">
                <dt className="text-xs text-[var(--text-dim)]">{label}</dt>
                <dd className="shrink-0 rounded border border-[var(--border)] bg-[var(--bg-raised)] px-1.5 py-0.5 text-[10px]">{keys}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </Dialog>
  )
}
