/**
 * Search of Freesound's public-domain sounds. The key stays here, and equal searches are answered
 * from the CDN for a day, which keeps a public site within the key's daily allowance.
 */
const KINDS = { any: '', hit: ' duration:[0.03 TO 2.5]', loop: ' tag:loop duration:[1 TO 40]' }
const reply = (body, status = 200, cache = 'no-store') => Response.json(body, { status, headers: { 'Cache-Control': cache } })

export async function GET(request) {
  const key = process.env.FREESOUND_API_KEY
  if (!key) return reply({ error: 'No Freesound key is set up here.', code: 'no_key' }, 503)
  const asked = new URL(request.url).searchParams
  const query = (asked.get('q') ?? '').trim().slice(0, 100)
  const kind = asked.get('kind') ?? 'any'
  const page = Math.min(20, Math.max(1, Math.trunc(Number(asked.get('page')) || 1)))
  if (!query || !Object.hasOwn(KINDS, kind)) return reply({ error: 'What should I look for?' }, 400)
  const url = new URL('https://freesound.org/apiv2/search/')
  url.search = new URLSearchParams({
    query, page: String(page), page_size: '30', fields: 'id,name,username,duration,previews,url', filter: `license:"Creative Commons 0"${KINDS[kind]}`,
  })
  try {
    const response = await fetch(url, { headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(12_000) })
    if (response.status === 404) return reply({ sounds: [], more: false })
    if (response.status === 429) return reply({ error: 'Too many searches for now. Try again in a while.', code: 'busy' }, 429)
    if (!response.ok) throw new Error(`Freesound answered ${response.status}`)
    const { results, next } = await response.json()
    const sounds = results.map((r) => ({ id: String(r.id), name: r.name, by: r.username, seconds: r.duration, url: r.previews['preview-hq-mp3'], page: r.url }))
    return reply({ sounds, more: !!next }, 200, 'public, s-maxage=86400, stale-while-revalidate=604800')
  } catch (e) {
    console.error('sounds:', e.message)
    return reply({ error: "Freesound isn't answering right now. Try again in a moment." }, 502)
  }
}
