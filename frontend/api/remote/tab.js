import { answerFromTab, idFromSecret, leave, listen, RelayError } from '../_mcp/relay.js'

/** The MyDAW tab's side: listen for commands, answer them, leave. */
export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    const id = idFromSecret(body?.secret)
    if (body.do === 'answer') await answerFromTab(id, body)
    else if (typeof body.tab !== 'string' || !/^[\w-]{36}$/.test(body.tab)) throw new RelayError(400, 'Which tab is this?')
    else if (body.do === 'leave') await leave(id, body.tab)
    else if (body.do === 'listen') {
      const cursor = /^\d+-\d+$/.test(body.cursor ?? '') ? body.cursor : null
      return new Response(await listen(id, body.tab, cursor), { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } })
    } else throw new RelayError(400, 'Unknown request.')
    return Response.json({ ok: true })
  } catch (e) {
    if (!(e instanceof RelayError)) console.error('tab:', e.message)
    return Response.json({ error: e instanceof RelayError ? e.message : 'Something went wrong.' }, { status: e.status ?? 500 })
  }
}
