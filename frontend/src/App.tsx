import { useCallback, useEffect, useState } from 'react'
import { connectEngine, importFiles, restoreAutosave } from './actions'
import { Browser } from './components/Browser/Browser'
import { DetailPanel } from './components/Detail/DetailPanel'
import { MasteringPanel } from './components/MasteringPanel/MasteringPanel'
import { ProjectPanel } from './components/ProjectPanel/ProjectPanel'
import { SessionView } from './components/Session/SessionView'
import { AssistantDialog } from './components/Shell/AssistantDialog'
import { ControlBar } from './components/Shell/ControlBar'
import { ShortcutsDialog } from './components/Shell/ShortcutsDialog'
import { StemJobs } from './components/Shell/StemJobs'
import { WelcomeScreen } from './components/Shell/WelcomeScreen'
import { ArrangementView } from './components/Timeline/ArrangementView'
import { ContextMenu } from './components/Timeline/ContextMenu'
import { CropModal } from './components/Timeline/CropModal'
import { restoreBridge } from './remote/bridge'
import { restoreRelay } from './remote/relay'
import { useProjectStore } from './stores/projectStore'
import { setUi, toast, useUiStore } from './stores/uiStore'
import { Tutorial } from './tutorial/Tutorial'
import { endTutorial } from './tutorial/store'
import { useKeyboard } from './useKeyboard'

function Toast() {
  const message = useUiStore((s) => s.toast)
  if (!message) return null
  return (
    <div
      role={message.error ? 'alert' : 'status'}
      className={`fixed bottom-5 left-1/2 z-[70] flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-lg border px-4 py-2 text-xs shadow-2xl ${
        message.error ? 'border-[var(--danger)] bg-[#2a161a]' : 'border-[var(--border-strong)] bg-[var(--bg-raised)]'
      }`}
    >
      {message.text}
      <button type="button" aria-label="Dismiss" onClick={() => setUi({ toast: null })} className="text-[var(--text-faint)] hover:text-[var(--text)]">✕</button>
    </div>
  )
}

export default function App() {
  const [ready, setReady] = useState(false)
  const [dialog, setDialog] = useState<'projects' | 'shortcuts' | 'crop' | 'assistant' | null>(null)
  const { view, browserOpen, masteringOpen } = useUiStore()
  const isEmpty = useProjectStore((s) => !s.tracks.some((t) => t.kind !== 'return'))
  const openProjects = useCallback(() => setDialog('projects'), [])
  const close = useCallback(() => setDialog(null), [])

  useEffect(() => {
    const disconnect = connectEngine()
    restoreAutosave()
      .catch(() => toast("Couldn't reopen your last session", true))
      .finally(() => {
        setReady(true)
        restoreBridge()
        restoreRelay()
      })
    return disconnect
  }, [])
  useKeyboard(openProjects)

  if (!ready) return <p className="grid h-full place-items-center text-xs text-[var(--text-faint)]">Loading…</p>
  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => e.preventDefault()}>
      {isEmpty ? (
        <WelcomeScreen onProjects={openProjects} onAssistant={() => setDialog('assistant')} />
      ) : (
        <>
          <ControlBar onProjects={openProjects} onShortcuts={() => setDialog('shortcuts')} onAssistant={() => setDialog('assistant')} />
          <div
            className="flex min-h-0 flex-1"
            // Files dropped outside a lane shouldn't make the browser navigate away from the project.
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (e.dataTransfer.files.length) void importFiles(Array.from(e.dataTransfer.files))
            }}
          >
            {browserOpen && <Browser />}
            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              {view === 'arrangement' ? <ArrangementView onCropAll={() => setDialog('crop')} /> : <SessionView />}
              <DetailPanel />
            </main>
            {masteringOpen && <MasteringPanel />}
          </div>
          <div className="fixed bottom-4 right-4 z-40 w-96"><StemJobs /></div>
        </>
      )}
      {dialog === 'projects' && <ProjectPanel onClose={close} />}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={close} />}
      {dialog === 'assistant' && <AssistantDialog onClose={close} />}
      {dialog === 'crop' && <CropModal onClose={close} />}
      <Tutorial
        onExample={() => {
          endTutorial()
          // Reopening the browser clears whatever was being searched for.
          setUi({ browserOpen: false })
          requestAnimationFrame(() => {
            setUi({ browserOpen: true })
            requestAnimationFrame(() => document.getElementById('example-songs')?.scrollIntoView({ block: 'start' }))
          })
        }}
      />
      <ContextMenu />
      <Toast />
    </div>
  )
}
