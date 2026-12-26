import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { TOOLS } from './tools.js'

const project_id = z.string().optional().describe('From get_project. The call is refused if another project is open')

const INSTRUCTIONS = `MyDAW is a music workstation open in the user's browser. They see and hear every change you make, and can undo it.

Working well:
- Call get_project first. Bars count from 1. Refer to tracks by name and clips by id.
- Write loops once with write_clip and let bars repeat them. Vary the parts between sections: a song needs an intro, things coming and going, and an end.
- Bass, chords and melody should agree on the harmony. Plan the progression before writing parts.
- Listen to your work: render_preview after shaping a sound, render_master after mixing. If you cannot hear audio, read the spectrogram and the measurements. Fix what is wrong and listen again.
- analyze_mix on 4 to 8 bars of the fullest section gives numbers for every track. As a start, let the kick lead, the bass sit 3 to 6 LUFS under it, and everything else lower.
- Sound design: the wave and kick instruments go far beyond presets; list_sounds with device shows every knob. search_samples has breaks, impacts, textures and kicks; source "online" finds real voices and field recordings.
- Crush or distort in parallel to keep the punch: a rack keeps the dry sound and mixes up to four chains of effects under it.
- Resample to make sounds nobody else has: write a part, resample_range, reverse_audio or stretch_audio or slice_audio, then load_sample as an instrument and play it.
- Loops feel alive with shape_notes: groove, chance, locks and small differences every time.
- For a whole arrangement use batch. To be sure you are still in the same song, pass project_id from get_project.
- Duck bass and pads from the kick with a compressor and sidechain_track.
- Say briefly what you changed, and offer to play it with transport.
- Ask before replacing the open project or deleting work the user made.`

/**
 * The MCP server itself, shared by the local one (mcp/server.js) and the remote one (api/mcp).
 * They differ only in how `send` gets a command to the open tab.
 */
export function createServer(send, { without = [], publish } = {}) {
  const server = new McpServer({ name: 'mydaw', title: 'MyDAW', version: '0.3.0' }, { instructions: INSTRUCTIONS })
  for (const [name, tool] of Object.entries(TOOLS)) {
    if (without.includes(name)) continue
    server.registerTool(name, { title: tool.title, description: tool.description, inputSchema: { ...tool.input, project_id }, annotations: { title: tool.title, ...tool.annotations } }, async (args) => {
      try {
        const result = await send(name, args)
        return { content: await toContent(result, args.as, publish) }
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] }
      }
    })
  }
  return server
}

/** Audio and pictures become content of their own; everything else is text. `publish` keeps a file and says where. */
async function toContent(result, as, publish) {
  if (!result?.media) return [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }]
  const { media, ...rest } = result
  const files = {}
  for (const m of media) {
    if (m.kind === 'audio') files[m.name] = await publish(m).catch((e) => `Not available: ${e.message}`)
  }
  return [
    { type: 'text', text: JSON.stringify({ ...rest, files }) },
    ...media.flatMap(({ kind, data, mime }) => (kind === 'image' ? [{ type: 'image', data, mimeType: mime }] : as === 'link' ? [] : [{ type: 'audio', data, mimeType: mime }])),
  ]
}
