import { create } from 'zustand'
import { settleSaves } from '../actions'
import { toast } from '../stores/uiStore'
import { changesProject, runCommand } from './commands'

export const useLastAction = create<{ lastAction: string | null }>(() => ({ lastAction: null }))

let queue: Promise<unknown> = Promise.resolve()

/** Run an assistant's command. One at a time: they build on each other, and several may arrive at once. */
export function runRemote(name: string, args: Record<string, unknown>, stillWanted: () => boolean): Promise<{ result: unknown } | { error: string } | null> {
  const run = queue.then(async () => {
    if (!stillWanted()) return null
    try {
      const result = (await runCommand(name, args)) ?? 'Done.'
      if (changesProject(name)) {
        const lastAction = name.replace(/_/g, ' ')
        useLastAction.setState({ lastAction })
        toast(`Assistant: ${lastAction}`)
        // Once we say it's done, a reload must not lose it.
        await settleSaves()
      }
      return { result }
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
  })
  queue = run
  return run
}
