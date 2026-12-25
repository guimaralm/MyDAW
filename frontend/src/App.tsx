import { useCallback, useEffect, useState } from 'react'
import { connectEngine, importFiles, restoreLast } from './actions'
import { Browser } from './components/Browser/Browser'
import { DetailPanel } from './components/Detail/DetailPanel'
import { MasteringPanel } from './components/MasteringPanel/MasteringPanel'
import { ProjectPanel } from './components/ProjectPanel/ProjectPanel'
import { SessionView } from './components/Session/SessionView'
import { AssistantDialog } from './components/Shell/AssistantDialog'
import { ControlBar } from './components/Shell/ControlBar'
import { PolishDialog } from './components/Shell/PolishDialog'
import { ShortcutsDialog } from './components/Shell/ShortcutsDialog'
import { StemJobs } from './components/Shell/StemJobs'
import { WelcomeScreen } from './components/Shell/WelcomeScreen'
import { ArrangementView } from './components/Timeline/ArrangementView'
import { ContextMenu } from './components/Timeline/ContextMenu'
import { CropModal } from './components/Timeline/CropModal'
import { restoreBridge } from './remote/bridge'
import { restoreRelay } from './remote/relay'
import { droppedFiles, hasFiles } from './lib/drag'
import { otherTabs } from './services/tab'
import { useProjectStore } from './stores/projectStore'
import { setUi, toast, useUiStore } from './stores/uiStore'
import { Icon } from './components/ui/Icon'
import { LearnDialog } from './tutorial/LearnDialog'
import { Tutorial } from './tutorial/Tutorial'
import { useKeyboard } from './useKeyboard'

function Toast() {
  const message = useUiStore((s) => s.toast)
  if (!message) return null
  return (
    <div
      role={message.error ? 'alert' : 'status'}
      className={`fixed bottom-5 left-1/2 z-[70] flex max-w-xl -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-2 text-xs shadow-2xl ${
        message.error ? 'border-[var(--danger)] bg-[var(--bg-raised)]' : 'border-[var(--border-strong)] bg-[var(--bg-raised)]'
      }`}
    >
      {message.text}
      <button type="button" aria-label="Dismiss" onClick={() => setUi({ toast: null })} className="text-[var(--text-faint)] hover:text-[var(--text)]"><Icon name="close" size={14} /></button>
    </div>
  )
}

export default function App() {
  const [ready, setReady] = useState(false)
  const [dialog, setDialog] = useState<'projects' | 'shortcuts' | 'crop' | 'assistant' | 'learn' | 'polish' | null>(null)
  const { view, browserOpen, masteringOpen } = useUiStore()
  const isEmpty = useProjectStore((s) => !s.tracks.some((t) => t.kind !== 'return'))
  const openProjects = useCallback(() => setDialog('projects'), [])
  const openLearn = useCallback(() => setDialog('learn'), [])
  const close = useCallback(() => setDialog(null), [])

  useEffect(() => {
    const disconnect = connectEngine()
    restoreLast()
      .catch((e: Error) => toast(`Couldn't reopen your last song. ${e.message}`, true))
      .finally(() => {
        setReady(true)
        // An assistant is talking to one tab. Opening a second one mustn't pull it away from the song.
        void otherTabs().then((others) => {
          restoreBridge(others.size > 0)
          restoreRelay(others.size > 0)
        })
      })
    return disconnect
  }, [])
  useKeyboard(openProjects)

  if (!ready) return <p className="grid h-full place-items-center text-xs text-[var(--text-faint)]">Loading…</p>
  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => e.preventDefault()}>
      {isEmpty ? (
        <WelcomeScreen onProjects={openProjects} onAssistant={() => setDialog('assistant')} onLearn={openLearn} />
      ) : (
        <>
          <ControlBar onProjects={openProjects} onShortcuts={() => setDialog('shortcuts')} onAssistant={() => setDialog('assistant')} onLearn={openLearn} />
          <div
            className="flex min-h-0 flex-1"
            // Files dropped outside a lane shouldn't make the browser navigate away from the project.
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (hasFiles(e)) void droppedFiles(e).then((files) => importFiles(files))
            }}
          >
            {browserOpen && <Browser />}
            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              {view === 'arrangement' ? <ArrangementView onCropAll={() => setDialog('crop')} onPolish={() => setDialog('polish')} /> : <SessionView />}
              <DetailPanel />
            </main>
            {masteringOpen && <MasteringPanel />}
          </div>
          <div className="fixed bottom-4 right-4 z-40 w-96"><StemJobs /></div>
        </>
      )}
      {dialog === 'projects' && <ProjectPanel onClose={close} />}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={close} onLearn={openLearn} />}
      {dialog === 'assistant' && <AssistantDialog onClose={close} />}
      {dialog === 'learn' && <LearnDialog onClose={close} />}
      {dialog === 'crop' && <CropModal onClose={close} />}
      {dialog === 'polish' && <PolishDialog onClose={close} />}
      <Tutorial onLearn={openLearn} />
      <ContextMenu />
      <Toast />
    </div>
  )
}
