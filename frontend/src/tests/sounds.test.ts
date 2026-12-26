import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GET } from '../../api/sounds.js'
import { downloadSound, fromOpenverse, searchSounds } from '../lib/onlineSounds'

const ask = (query: string) => GET(new Request(`http://localhost/api/sounds?${query}`))
const json = (body: unknown, status = 200) => Response.json(body, { status })
const mp3 = 'https://cdn.freesound.org/previews/1/1_2-hq.mp3'
let web: ReturnType<typeof vi.fn>

beforeEach(() => vi.stubGlobal('fetch', (web = vi.fn())))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('says so when no key is set up', async () => {
  vi.stubEnv('FREESOUND_API_KEY', '')
  const r = await ask('q=clap')
  expect(r.status).toBe(503)
  expect((await r.json()).code).toBe('no_key')
})

it('asks Freesound only for public-domain sounds, and never shows the key', async () => {
  vi.stubEnv('FREESOUND_API_KEY', 'top-secret')
  web.mockResolvedValue(json({ results: [{ id: 7, name: 'Clap.wav', username: 'ana', duration: 0.4, previews: { 'preview-hq-mp3': mp3 }, url: 'https://freesound.org/s/7/' }], next: null }))
  const r = await ask('q=clap&kind=hit&page=2')
  const text = await r.text()
  const [url, options] = web.mock.calls[0]
  expect(url.searchParams.get('filter')).toBe('license:"Creative Commons 0" duration:[0.03 TO 2.5]')
  expect(url.searchParams.get('page')).toBe('2')
  expect(options.headers.Authorization).toBe('Token top-secret')
  expect(text).not.toContain('top-secret')
  expect(JSON.parse(text)).toEqual({ sounds: [{ id: '7', name: 'Clap.wav', by: 'ana', seconds: 0.4, url: mp3, page: 'https://freesound.org/s/7/' }], more: false })
  expect(r.headers.get('cache-control')).toContain('s-maxage')
})

it('turns away empty and odd searches, and does not cache failures', async () => {
  vi.stubEnv('FREESOUND_API_KEY', 'k')
  expect((await ask('q=')).status).toBe(400)
  expect((await ask('q=a&kind=constructor')).status).toBe(400)
  web.mockResolvedValue(json({}, 401))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const r = await ask('q=a')
  expect([r.status, r.headers.get('cache-control')]).toEqual([502, 'no-store'])
})

it('goes to Openverse when there is no key, and remembers the answer', async () => {
  web.mockResolvedValueOnce(json({ code: 'no_key' }, 503))
  web.mockResolvedValueOnce(json({ page: 1, page_count: 3, results: [{ id: 'x', title: 'Big_clap.wav', creator: 'leo', duration: 900, url: 'https://freesound.org/data/previews/1/1_2-hq.mp3', foreign_landing_url: 'https://freesound.org/s/1' }] }))
  const found = await searchSounds('Big clap')
  expect(found).toEqual({ more: true, sounds: [{ id: 'x', name: 'Big clap', by: 'leo', seconds: 0.9, url: mp3, page: 'https://freesound.org/s/1' }] })
  expect(web.mock.calls[1][0]).toContain('license=cc0')
  expect(await searchSounds(' big clap ')).toBe(found)
  expect(web).toHaveBeenCalledTimes(2)
})

it('explains when the free searches run out', async () => {
  web.mockResolvedValueOnce(json({ code: 'no_key' }, 503)).mockResolvedValueOnce(json({}, 429))
  await expect(searchSounds('snare')).rejects.toThrow('last free search')
})

it('only touches the host the sounds live on', async () => {
  const odd = { id: 'x', title: 'a', creator: 'b', duration: 1, url: 'https://evil.example/a.mp3', foreign_landing_url: 'javascript:alert(1)' }
  expect(fromOpenverse({ results: [odd] }, 'any').sounds).toEqual([])
  expect(fromOpenverse({ results: [{ ...odd, url: mp3 }] }, 'any').sounds[0].page).toBe('https://freesound.org')
  await expect(downloadSound({ name: 'a', url: odd.url })).rejects.toThrow("Couldn't download")
  expect(web).not.toHaveBeenCalled()
})
