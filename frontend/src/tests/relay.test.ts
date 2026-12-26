import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { POST } from '../../api/mcp/[key].js'
import { idFromLink, idFromSecret } from '../../api/_mcp/relay.js'

const secret = 'a'.repeat(43)
const link = createHash('sha256').update(secret).digest('base64url')

it('leads the link and the tab to the same place', () => expect(idFromLink(link)).toBe(idFromSecret(secret)))

it('does not accept the link as the tab\'s secret', () => expect(idFromSecret(link)).not.toBe(idFromSecret(secret)))

it('turns away anything that is not a key', async () => {
  expect(() => idFromLink('nope')).toThrow('not valid')
  expect((await POST(new Request('http://localhost/api/mcp/nope', { method: 'POST', body: '{}' }))).status).toBe(404)
})
