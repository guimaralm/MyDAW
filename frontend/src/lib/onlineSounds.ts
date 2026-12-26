/**
 * Free sounds from the internet. All of them are CC0: usable in any song, sold or not, no credit
 * needed. They come from Freesound through our own server, which holds the key. Where no key is set
 * up, Openverse has the same sounds without one, for a few searches a day per person.
 */
export interface OnlineSound {
  id: string
  name: string
  by: string
  seconds: number
  /** An MP3 that any page may read. */
  url: string
  /** Where it lives, with its licence. */
  page: string
}
export type SoundKind = 'any' | 'hit' | 'loop'
export interface SoundPage {
  sounds: OnlineSound[]
  more: boolean
}

const cleanName = (name: string) => name.replace(/\.(wav|aiff?|mp3|ogg|flac|m4a)$/i, '').replace(/[_/\\]+/g, ' ').trim() || 'Sound'
/** Only the host the previews live on: these addresses get fetched and played. */
const fileUrl = (url: unknown): string | null => {
  const fixed = String(url).replace('https://freesound.org/data/previews/', 'https://cdn.freesound.org/previews/')
  return fixed.startsWith('https://cdn.freesound.org/') ? fixed : null
}
const tidy = (sounds: OnlineSound[]): OnlineSound[] =>
  sounds.flatMap((s) => {
    const url = fileUrl(s.url)
    return url ? [{ ...s, url, name: cleanName(s.name), page: s.page.startsWith('https://') ? s.page : 'https://freesound.org' }] : []
  })

export function fromOpenverse(data: { results: Record<string, unknown>[]; page?: number; page_count?: number }, kind: SoundKind): SoundPage {
  const sounds = data.results.map((r) => ({
    id: String(r.id), name: String(r.title ?? 'Sound'), by: String(r.creator ?? 'unknown'), seconds: Number(r.duration ?? 0) / 1000, url: String(r.url), page: String(r.foreign_landing_url ?? ''),
  }))
  return { sounds: tidy(sounds).filter((s) => kind !== 'hit' || s.seconds <= 2.5), more: (data.page ?? 1) < (data.page_count ?? 1) }
}

const seen = new Map<string, SoundPage>()
/** For commands that name a sound found earlier. */
const byId = new Map<string, OnlineSound>()
export const foundSound = (id: string): OnlineSound | undefined => byId.get(id)

export async function searchSounds(query: string, kind: SoundKind = 'any', page = 1): Promise<SoundPage> {
  const q = query.trim().toLowerCase()
  const key = `${kind}|${page}|${q}`
  const known = seen.get(key)
  if (known) return known
  const found = await (async () => {
    let own: Response | null = null
    try {
      own = await fetch(`/api/sounds?${new URLSearchParams({ q, kind, page: String(page) })}`)
    } catch {
      throw new Error("Couldn't search. Check your connection and try again.")
    }
    // A copy of MyDAW without the server part answers with a page or a 404.
    const isOurs = own.headers.get('content-type')?.includes('json')
    if (isOurs) {
      const body = (await own.json()) as SoundPage & { error?: string; code?: string }
      if (own.ok) return { sounds: tidy(body.sounds), more: body.more }
      if (body.code !== 'no_key') throw new Error(body.error ?? 'The search failed. Try again in a moment.')
    }
    const words = kind === 'loop' ? `${q} loop` : q
    const response = await fetch(`https://api.openverse.org/v1/audio/?${new URLSearchParams({ q: words, source: 'freesound', license: 'cc0', page_size: '20', page: String(page) })}`).catch(() => null)
    if (response?.status === 429 || response?.status === 401) throw new Error('That was the last free search for today. They come back tomorrow.')
    if (!response?.ok) throw new Error("The sound library isn't answering right now. Try again in a moment.")
    return fromOpenverse(await response.json(), kind)
  })()
  for (const s of found.sounds) byId.set(s.id, s)
  seen.set(key, found)
  return found
}

export async function downloadSound(sound: Pick<OnlineSound, 'url' | 'name'>): Promise<File> {
  const url = fileUrl(sound.url)
  const response = url ? await fetch(url).catch(() => null) : null
  if (!response?.ok) throw new Error(`Couldn't download "${sound.name}". Check your connection and try again.`)
  return new File([await response.blob()], `${sound.name}.mp3`, { type: 'audio/mpeg' })
}
