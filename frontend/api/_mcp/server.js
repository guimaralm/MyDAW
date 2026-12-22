import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { TOOLS } from './tools.js'

const INSTRUCTIONS = `MyDAW is a music workstation open in the user's browser. They see and hear every change you make, and can undo it.

Working well:
- Call get_project first. Bars count from 1. Refer to tracks by name and clips by id.
- Write loops once with write_clip and let bars repeat them. Vary the parts between sections: a song needs an intro, things coming and going, and an end.
- Bass, chords and melody should agree on the harmony. Plan the progression before writing parts.
- You can't hear, so measure: analyze_mix on 4 to 8 bars of the fullest section, then set levels. As a start, let the kick lead, the bass sit 3 to 6 LUFS under it, and everything else lower.
- Duck bass and pads from the kick with a compressor and sidechain_track.
- Say briefly what you changed, and offer to play it with transport.
- Ask before replacing the open project or deleting work the user made.`

/**
 * The MCP server itself, shared by the local one (mcp/server.js) and the remote one (api/mcp).
 * They differ only in how `send` gets a command to the open tab.
 */
export function createServer(send, { without = [] } = {}) {
  const server = new McpServer({ name: 'mydaw', title: 'MyDAW', version: '0.2.0' }, { instructions: INSTRUCTIONS })
  for (const [name, tool] of Object.entries(TOOLS)) {
    if (without.includes(name)) continue
    server.registerTool(name, { title: tool.title, description: tool.description, inputSchema: tool.input, annotations: { title: tool.title, ...tool.annotations } }, async (args) => {
      try {
        const result = await send(name, args)
        return { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }] }
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] }
      }
    })
  }
  return server
}
