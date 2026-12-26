import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { idFromLink, keepFile, RelayError, sendToTab } from '../_mcp/relay.js'
import { createServer } from '../_mcp/server.js'

const refuse = (status, message, headers) => Response.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } }, { status, headers })

const origin = (request) => {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? 'localhost'
  return `${/^(localhost|127\.)/.test(host) ? 'http' : 'https'}://${host}`
}

/** The address an assistant connects to. The key in it is the only credential. */
export async function POST(request) {
  let id
  try {
    id = idFromLink(new URL(request.url, 'http://localhost').pathname.split('/').pop())
  } catch (e) {
    // Not 401: assistants answer that by looking for a sign-in page, and there is none.
    return refuse(e instanceof RelayError ? 404 : 500, e.message)
  }
  // Files are on the user's computer, out of an online assistant's reach.
  const server = createServer((name, args) => sendToTab(id, name, args), {
    without: ['import_file'],
    publish: async (m) => new URL(`/api/files/${await keepFile(id, m)}`, origin(request)).href,
  })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}

/** No server-sent messages and no sessions, so there is nothing to GET or DELETE. */
const only = () => refuse(405, 'Use POST.', { Allow: 'POST' })
export { only as GET, only as DELETE }
