/**
 * Who this tab is. Each tab keeps its own working copy, so two of them never write over each other.
 * The id survives a reload (sessionStorage) and a lock shows that the tab is alive.
 */
const STORED = 'mydaw.tab'
const LOCK = 'mydaw-tab:'

let id: string | null = null
export const tabId = (): string => (id ??= crypto.randomUUID())

function hold(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        resolve(!!lock)
        return lock ? new Promise<void>(() => {}) : undefined
      })
      .catch(() => resolve(true))
  })
}

export async function claimTab(): Promise<void> {
  if (id || typeof navigator === 'undefined' || !navigator.locks) return
  const stored = sessionStorage.getItem(STORED)
  let mine = stored ?? crypto.randomUUID()
  id = mine
  // After a reload the old page may take a moment to let go. A duplicated tab never gets it.
  for (let i = 0; stored && i < 10; i++) {
    if (await hold(LOCK + mine)) return
    await new Promise((r) => setTimeout(r, 60))
  }
  if (stored) mine = crypto.randomUUID()
  id = mine
  sessionStorage.setItem(STORED, mine)
  await hold(LOCK + mine)
}

/** Ids of the other MyDAW tabs open in this browser. */
export async function otherTabs(): Promise<Set<string>> {
  if (typeof navigator === 'undefined' || !navigator.locks) return new Set()
  const { held = [] } = await navigator.locks.query()
  return new Set(held.flatMap((l) => (l.name?.startsWith(LOCK) && l.name !== LOCK + id ? [l.name.slice(LOCK.length)] : [])))
}
