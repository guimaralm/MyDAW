/**
 * Passes commands from an assistant on the internet to an open MyDAW tab, and answers back.
 * The two may land on different server instances, so they meet in Redis.
 *
 * The tab holds a secret. The link given to the assistant carries a hash of it, so whoever has
 * the link can send commands but cannot pose as the tab. Redis only sees a hash of that hash.
 *
 * Commands go in a stream, so a tab that is reconnecting misses none. Pub/sub says when to look,
 * which keeps an idle tab nearly free: Redis plans count commands.
 */
import { createHash, randomUUID } from 'node:crypto'
import { Redis } from 'ioredis'

const KEY = /^[\w-]{43}$/
const HEARTBEAT_MS = Number(process.env.RELAY_HEARTBEAT_MS) || 25_000
const PRESENCE_S = 70
/** The host stops a function at 300 s. Leave before that, on our own terms. */
const LISTEN_MS = Number(process.env.RELAY_LISTEN_MS) || 270_000
const ANSWER_MS = 240_000

export class RelayError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const hash = (text) => createHash('sha256').update(text).digest('base64url')
function check(key) {
  if (!KEY.test(key ?? '')) throw new RelayError(401, 'That link is not valid. Copy it again from Assistant in MyDAW.')
  return key
}
export const idFromLink = (key) => hash(check(key))
export const idFromSecret = (secret) => hash(hash(check(secret)))

const url = () => process.env.KV_URL || process.env.REDIS_URL
let clients = null
const rooms = new Map()
function redis() {
  if (!url()) throw new RelayError(503, 'Remote control is not set up on this server.')
  if (!clients) {
    const main = new Redis(url(), { maxRetriesPerRequest: 2 })
    const sub = new Redis(url(), { maxRetriesPerRequest: null })
    main.on('error', (e) => console.error('redis:', e.message))
    sub.on('error', (e) => console.error('redis:', e.message))
    sub.on('message', (channel, message) => rooms.get(channel)?.forEach((fn) => fn(message)))
    clients = { main, sub }
  }
  return clients
}

/** Hear a channel until the returned function is called. */
async function subscribe(channel, fn) {
  const { sub } = redis()
  const room = rooms.get(channel) ?? new Set()
  room.add(fn)
  rooms.set(channel, room)
  await sub.subscribe(channel)
  return () => {
    room.delete(fn)
    if (room.size || rooms.get(channel) !== room) return
    rooms.delete(channel)
    sub.unsubscribe(channel).catch(() => {})
  }
}

const inbox = (id) => `mydaw:in:${id}`
const presence = (id) => `mydaw:tab:${id}`
const answerTo = (id, call) => `mydaw:out:${id}:${call}`

async function post(id, message) {
  const [[error, at]] = await redis().main.multi()
    .xadd(inbox(id), 'MAXLEN', '~', 200, '*', 'm', JSON.stringify(message))
    .expire(inbox(id), 600)
    .publish(inbox(id), '')
    .exec()
  if (error) throw error
  return at
}

/** Send one command to the tab and wait for what it says. */
export async function sendToTab(id, name, args) {
  const { main } = redis()
  if (!(await main.exists(presence(id)))) {
    throw new Error('MyDAW isn\'t connected. Ask the user to open MyDAW, click "Assistant" and turn on "From anywhere". If it is already on, this link was replaced and they need to copy the new one.')
  }
  const call = randomUUID()
  let settle
  const answer = new Promise((resolve, reject) => (settle = { resolve, reject }))
  answer.catch(() => {})
  const stop = await subscribe(answerTo(id, call), (text) => {
    const { result, error } = JSON.parse(text)
    if (error !== undefined) settle.reject(new Error(String(error)))
    else settle.resolve(result)
  })
  const until = Date.now() + ANSWER_MS
  const watch = setInterval(async () => {
    if (Date.now() > until) settle.reject(new Error('MyDAW took too long to answer. If you were measuring or exporting, try fewer bars.'))
    else if ((await main.exists(presence(id)).catch(() => 1)) === 0) settle.reject(new Error('MyDAW was closed before it answered. Look at the project before trying again: the change may have been made.'))
  }, 10_000)
  try {
    await post(id, { call, name, args, until })
    return await answer
  } finally {
    clearInterval(watch)
    stop()
  }
}

export async function answerFromTab(id, { call, result, error }) {
  if (typeof call !== 'string' || !/^[\w-]{36}$/.test(call)) throw new RelayError(400, 'Which command is this for?')
  await redis().main.publish(answerTo(id, call), JSON.stringify(error === undefined ? { result: result ?? null } : { error }))
}

/** The tab is closing or was switched off. */
export async function leave(id, tab) {
  const { main } = redis()
  if ((await main.get(presence(id))) === tab) await main.del(presence(id))
  await post(id, { bye: tab })
}

/**
 * What the tab hears, one JSON object per line. `cursor` is the last line it had; without one this
 * is a new tab, which takes over from whichever was listening.
 */
export async function listen(id, tab, cursor) {
  const { main } = redis()
  let wake = () => {}
  let rung = false
  const ring = () => {
    rung = true
    wake()
  }
  const stop = await subscribe(inbox(id), ring)
  let from
  try {
    from = cursor ?? (await post(id, { take: tab }))
  } catch (e) {
    stop()
    throw e
  }
  let open = true
  const encoder = new TextEncoder()

  return new ReadableStream({
    async start(controller) {
      const say = (line) => controller.enqueue(encoder.encode(JSON.stringify(line) + '\n'))
      const until = Date.now() + LISTEN_MS
      let beat = 0
      try {
        while (open) {
          rung = false
          const news = await main.xrange(inbox(id), `(${from}`, '+')
          for (const [at, [, text]] of news) {
            from = at
            const m = JSON.parse(text)
            if (m.take && m.take !== tab) {
              say({ elsewhere: true })
              return
            }
            if (m.bye === tab) return
            // The assistant has given up on anything older.
            if (m.call && m.until > Date.now()) say({ call: m.call, name: m.name, args: m.args, cursor: at })
          }
          if (!open || Date.now() > until) return
          if (Date.now() - beat >= HEARTBEAT_MS - 1000) {
            await main.set(presence(id), tab, 'EX', PRESENCE_S)
            beat = Date.now()
            say({ cursor: from })
          }
          if (!rung) {
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, HEARTBEAT_MS)
              wake = () => {
                clearTimeout(timer)
                resolve()
              }
            })
          }
        }
      } catch (e) {
        if (open) console.error('relay:', e.message)
      } finally {
        stop()
        if (open) controller.close()
      }
    },
    cancel() {
      open = false
      wake()
    },
  })
}
