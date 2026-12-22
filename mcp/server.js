#!/usr/bin/env node
/**
 * MCP server for MyDAW. The project lives in a browser tab, so this only passes messages: tools
 * arrive over stdio from the assistant and go to the tab over a WebSocket on this computer.
 * stdout belongs to MCP; anything for a person goes to stderr.
 */
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { WebSocketServer } from 'ws'
import { TOOLS } from './tools.js'

const PORT = 7420
const SITE = 'https://mydaw-eta.vercel.app'
const TIMEOUT_MS = 180_000
const MAX_FILE = 150 * 1024 * 1024
const MEDIA = /\.(midi?|wav|mp3|flac|ogg|m4a|aiff?|zip)$/i

const extraOrigins = (process.env.MYDAW_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean)
/** Any web page can try to reach a port on this computer. Only MyDAW may pose as MyDAW. */
export const isAllowedOrigin = (origin) =>
  origin === SITE || extraOrigins.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')

let tab = null
let nextId = 1
let portTaken = false
const waiting = new Map()

function listen() {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: PORT, maxPayload: 64 * 1024 * 1024, verifyClient: ({ origin }) => isAllowedOrigin(origin) })
  wss.on('listening', () => {
    portTaken = false
    console.error(`MyDAW MCP: waiting for the app on port ${PORT}`)
  })
  wss.on('error', (e) => {
    // Another assistant is running its own copy of this server; take over when it leaves.
    portTaken = e.code === 'EADDRINUSE'
    if (!portTaken) console.error('MyDAW MCP:', e.message)
    setTimeout(listen, 3000).unref()
  })
  wss.on('connection', (socket) => {
    const previous = tab
    tab = socket
    previous?.close(4000, 'Another MyDAW tab connected')
    socket.on('message', (data) => {
      let reply
      try {
        reply = JSON.parse(data.toString())
      } catch {
        return
      }
      const request = waiting.get(reply.id)
      if (request?.socket !== socket) return
      if (reply.error !== undefined) request.reject(new Error(String(reply.error)))
      else request.resolve(reply.result)
    })
    socket.on('close', () => {
      if (tab === socket) tab = null
      for (const r of waiting.values()) if (r.socket === socket) r.reject(new Error('MyDAW was closed or reloaded before it answered. Look at the project before trying again: the change may have been made.'))
    })
    socket.on('error', () => socket.terminate())
  })
}

async function send(name, args) {
  // The page looks for the server every few seconds, so give a fresh start a moment.
  for (let i = 0; i < 25 && !tab && !portTaken; i++) await new Promise((r) => setTimeout(r, 200))
  if (portTaken) throw new Error('Another assistant is already connected to MyDAW through its own copy of this server. Close that one first.')
  if (!tab) throw new Error(`MyDAW isn't connected. Ask the user to open ${SITE} (or their local copy) on this computer, click "Assistant" and then "Allow control".`)
  const socket = tab
  const id = nextId++
  let timer
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('MyDAW took too long to answer. If you were measuring or exporting, try fewer bars.')), TIMEOUT_MS)
      waiting.set(id, { socket, resolve, reject })
      socket.send(JSON.stringify({ id, name, args }))
    })
  } finally {
    clearTimeout(timer)
    waiting.delete(id)
  }
}

async function readMedia({ path: file, ...rest }) {
  if (!path.isAbsolute(file)) throw new Error('Give the full path to the file.')
  if (!MEDIA.test(file)) throw new Error('Only audio, .mid and .zip files can be imported.')
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) throw new Error(`There is no file at ${file}.`)
  if (info.size > MAX_FILE) throw new Error('That file is over 150 MB, which is too big to pass to the browser.')
  return { ...rest, name: path.basename(file), data: (await readFile(file)).toString('base64') }
}

const INSTRUCTIONS = `MyDAW is a music workstation open in the user's browser. They see and hear every change you make, and can undo it.

Working well:
- Call get_project first. Bars count from 1. Refer to tracks by name and clips by id.
- Write loops once with write_clip and let bars repeat them. Vary the parts between sections: a song needs an intro, things coming and going, and an end.
- Bass, chords and melody should agree on the harmony. Plan the progression before writing parts.
- You can't hear, so measure: analyze_mix on 4 to 8 bars of the fullest section, then set levels. As a start, let the kick lead, the bass sit 3 to 6 LUFS under it, and everything else lower.
- Duck bass and pads from the kick with a compressor and sidechain_track.
- Say briefly what you changed, and offer to play it with transport.
- Ask before replacing the open project or deleting work the user made.`

const server = new McpServer({ name: 'mydaw', version: '0.1.0' }, { instructions: INSTRUCTIONS })
for (const [name, tool] of Object.entries(TOOLS)) {
  server.registerTool(name, { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: { title: tool.title, ...tool.annotations } }, async (args) => {
    try {
      const result = await send(name, name === 'import_file' ? await readMedia(args) : args)
      return { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }] }
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] }
    }
  })
}

listen()
await server.connect(new StdioServerTransport())
// The assistant closing stdin is the only goodbye; without this the port would stay taken.
process.stdin.on('close', () => process.exit(0))
process.stdin.on('end', () => process.exit(0))
