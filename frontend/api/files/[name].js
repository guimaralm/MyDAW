import { readFile } from '../_mcp/relay.js'

/** A sound an assistant rendered, for an hour. */
export async function GET(request) {
  const name = new URL(request.url, 'http://localhost').pathname.split('/').pop()
  const data = await readFile(name).catch((e) => console.error('file:', e.message))
  if (!data) return new Response('This file is gone. Renders are kept for an hour.', { status: 404 })
  return new Response(data, { headers: { 'Content-Type': name.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg', 'Cache-Control': 'private, max-age=3600', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' } })
}
