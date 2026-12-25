/**
 * Passes commands from an assistant on the internet to an open MyDAW tab, and answers back.
 * The two may land on different server instances, so they meet in Redis.
 *
 * The tab holds a secret. The link given to the assistant carries a hash of it, so whoever has
 * the link can send commands but cannot pose as the tab. Redis only sees a hash of that hash.
 *
 * Commands go in a stream, so a tab that is reconnecting misses none. Pub/sub says when to look,
 * which keeps an idle tab nearly free: Redis plans count commands. Answers are kept for a minute
 * too, because a message published while nobody is connected is gone for good.
 */
import { createHash, randomUUID } from 'node:crypto'
import { Redis } from 'ioredis'

const KEY = /^[\w-]{43}$/
const HEARTBEAT_MS = Number(process.env.RELAY_HEARTBEAT_MS) || 25_000
const PRESENCE_S = 70
/** The host stops a function at 300 s. Leave before that, on our own terms. */
const LISTEN_MS = Number(process.env.RELAY_LISTEN_MS) || 270_000
const ANSWER_MS = 240_000
const KEEP_ANSWER_S = 60
/** When to go and look for an answer nobody announced. The last one repeats. */
const LOOK_AFTER_MS = [1000, 2000, 5000, 10_000]
/** The host pauses idle instances, and their connections can die meanwhile without a word. */
const DOZED_MS = 10_000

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
let usedAt = 0
let checking = null

const within = (ms, promise) => {
  let timer
  return Promise.race([promise, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('Redis did not answer in time.')), ms)))]).finally(() => clearTimeout(timer))
}

/** After a pause, make sure the connections are really there, and replace them if not. */
async function wakeRedis() {
  const { main, sub } = redis()
  const dozed = Date.now() - usedAt > DOZED_MS
  usedAt = Date.now()
  if (dozed && main.status === 'ready') {
    checking ??= Promise.all([main, sub].map((c) => within(1500, c.ping()).catch(() => c.disconnect(true)))).finally(() => (checking = null))
  }
  await checking
}

function redis() {
  if (!url()) throw new RelayError(503, 'Remote control is not set up on this server.')
  if (!clients) {
    const main = new Redis(url(), { maxRetriesPerRequest: 2, commandTimeout: 10_000, disconnectTimeout: 200 })
    const sub = new Redis(url(), { maxRetriesPerRequest: null, commandTimeout: 10_000, disconnectTimeout: 200 })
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
  const stop = () => {
    room.delete(fn)
    if (room.size || rooms.get(channel) !== room) return
    rooms.delete(channel)
    sub.unsubscribe(channel).catch(() => {})
  }
  try {
    await sub.subscribe(channel)
  } catch (e) {
    stop()
    throw e
  }
  return stop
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
  await wakeRedis()
  const { main } = redis()
  if (!(await main.exists(presence(id)))) {
    throw new Error('MyDAW isn\'t connected. Ask the user to open MyDAW, click "Assistant" and turn on "From anywhere". If it is already on, this link was replaced and they need to copy the new one.')
  }
  const call = randomUUID()
  let settle
  const answer = new Promise((resolve, reject) => (settle = { resolve, reject }))
  answer.catch(() => {})
  const take = (text) => {
    const { result, error } = JSON.parse(text)
    if (error !== undefined) settle.reject(new Error(String(error)))
    else settle.resolve(result)
  }
  const stop = await subscribe(answerTo(id, call), take)
  const until = Date.now() + ANSWER_MS
  let timer
  const look = async (turn) => {
    try {
      const text = await main.get(answerTo(id, call))
      if (text) return take(text)
      if (Date.now() > until) return settle.reject(new Error('MyDAW took too long to answer. If you were measuring or exporting, try fewer bars.'))
      if ((await main.exists(presence(id))) === 0) return settle.reject(new Error('MyDAW was closed before it answered. Look at the project before trying again: the change may have been made.'))
    } catch {
      // Redis is away for a moment. Look again.
      if (Date.now() > until) return settle.reject(new Error('Lost the connection to MyDAW. Look at the project before trying again: the change may have been made.'))
    }
    if (timer) timer = setTimeout(look, LOOK_AFTER_MS[Math.min(turn, LOOK_AFTER_MS.length - 1)], turn + 1)
  }
  try {
    await post(id, { call, name, args, until })
    timer = setTimeout(look, LOOK_AFTER_MS[0], 1)
    return await answer
  } finally {
    clearTimeout(timer)
    timer = null
    stop()
  }
}

export async function answerFromTab(id, { call, result, error }) {
  if (typeof call !== 'string' || !/^[\w-]{36}$/.test(call)) throw new RelayError(400, 'Which command is this for?')
  await wakeRedis()
  const text = JSON.stringify(error === undefined ? { result: result ?? null } : { error })
  await redis().main.multi().set(answerTo(id, call), text, 'EX', KEEP_ANSWER_S).publish(answerTo(id, call), text).exec()
}

/** The tab is closing or was switched off. */
export async function leave(id, tab) {
  await wakeRedis()
  const { main } = redis()
  if ((await main.get(presence(id))) === tab) await main.del(presence(id))
  await post(id, { bye: tab })
}

/**
 * What the tab hears, one JSON object per line. `cursor` is the last line it had; without one this
 * is a new tab, which takes over from whichever was listening.
 */
export async function listen(id, tab, cursor) {
  await wakeRedis()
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

const FILE_S = 3600
const FILES_AN_HOUR = 120
const file = (name) => `mydaw:file:${name}`

/** Keep a rendered file for an hour under a name nobody can guess. */
export async function keepFile(id, { data, name }) {
  await wakeRedis()
  const { main } = redis()
  const count = `mydaw:files:${id}`
  const [[, n]] = await main.multi().incr(count).expire(count, FILE_S, 'NX').exec()
  if (n > FILES_AN_HOUR) throw new RelayError(429, 'too many files this hour')
  const key = `${randomUUID()}.${name.split('.').pop().replace(/[^a-z0-9]/gi, '')}`
  await main.set(file(key), Buffer.from(data, 'base64'), 'EX', FILE_S)
  return key
}
export async function readFile(name) {
  if (!/^[\w-]{36}\.(mp3|wav)$/.test(name)) return null
  await wakeRedis()
  return redis().main.getBuffer(file(name))
}
