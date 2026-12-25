import { useEffect, useState } from 'react'
import { newProject, open, save, versions } from '../../actions'
import { deleteProject, listProjects, type ProjectRecord } from '../../services/persistence'
import { toast, useUiStore } from '../../stores/uiStore'
import { Dialog } from '../Shell/Dialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

export function ProjectPanel({ onClose }: { onClose: () => void }) {
  const current = useUiStore((s) => s.project)
  const [name, setName] = useState('')
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  const [earlier, setEarlier] = useState<ProjectRecord[]>([])
  const [busy, setBusy] = useState(false)
  const refresh = () => {
    void listProjects().then(setProjects)
    void versions().then(setEarlier)
  }
  useEffect(refresh, [])

  async function run(job: () => Promise<unknown>) {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="Projects" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void run(async () => { await save(name.trim()); toast(`Saved "${name.trim()}"`); onClose() })
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={current ? `Save "${current.name}" as…` : 'Name this project'}
            aria-label="Project name"
            className="min-w-0 flex-1 rounded-lg bg-[var(--bg-app)] px-2.5 py-1.5 text-xs placeholder:text-[var(--text-faint)] focus:outline focus:outline-1 focus:outline-[var(--accent)]"
          />
          <Button variant="primary" type="submit" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
        </form>
        {projects.length === 0 ? (
          <p className="text-[11px] text-[var(--text-faint)]">No saved projects yet. Name this one and it saves itself from then on, in this browser.</p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-md bg-[var(--bg-raised)] px-2.5 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate">{p.name}{p.id === current?.id && <span className="text-[var(--text-faint)]"> (open)</span>}</span>
                <span className="text-[10px] text-[var(--text-faint)]">{new Date(p.savedAt).toLocaleDateString()}</span>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => { await open(p.id); onClose() })}>Open</Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Delete ${p.name}`}
                  title="Delete project"
                  onClick={() => window.confirm(`Delete "${p.name}"? This can't be undone.`) && void run(async () => { await deleteProject(p.id); refresh() })}
                >
                  <Icon name="close" size={14} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {earlier.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-[var(--text-dim)] hover:text-[var(--text)]">Earlier versions and unsaved songs</summary>
            <ul className="mt-2 flex max-h-48 flex-col gap-1 overflow-y-auto">
              {earlier.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 rounded-md bg-[var(--bg-raised)] px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{p.of?.name || p.name || 'Unsaved song'}</span>
                  <span className="text-[10px] text-[var(--text-faint)]">{new Date(p.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => { await open(p.id); onClose() })}>Open</Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        <Button
          className="self-start"
          onClick={() => {
            newProject()
            onClose()
          }}
        >
          New project
        </Button>
      </div>
    </Dialog>
  )
}
