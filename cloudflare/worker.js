// Serves the Unity build files that are too big for one static asset
// (see split-large-assets.mjs): GET /game/Build/<file> streams <file>.part0..N
// back to back. Everything else is a plain static asset.
const TYPES = { '.wasm': 'application/wasm', '.data': 'application/octet-stream' }

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request)

    const manifestRes = await env.ASSETS.fetch(new URL(`${url.pathname}.parts.json`, url))
    // A missing manifest comes back as the SPA's index.html (200), so check the type too.
    const isManifest =
      manifestRes.ok && (manifestRes.headers.get('Content-Type') ?? '').includes('application/json')
    if (!isManifest) return env.ASSETS.fetch(request)
    const { parts, size, etag } = await manifestRes.json()

    const ext = url.pathname.slice(url.pathname.lastIndexOf('.'))
    const headers = new Headers({
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Content-Length': String(size),
      ETag: `"${etag}"`,
      'Cache-Control': 'public, max-age=0, must-revalidate',
    })
    // Cloudflare's compression turns the tag weak (W/"..."); compare weakly.
    const tags = (request.headers.get('If-None-Match') ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''))
    if (tags.includes(`"${etag}"`) || tags.includes('*')) {
      return new Response(null, { status: 304, headers })
    }
    if (request.method === 'HEAD') return new Response(null, { headers })

    const { readable, writable } = new FixedLengthStream(size)
    ctx.waitUntil(
      (async () => {
        try {
          for (let i = 0; i < parts; i++) {
            const part = await env.ASSETS.fetch(new URL(`${url.pathname}.part${i}`, url))
            if (!part.ok || !part.body) throw new Error(`missing part ${i} of ${url.pathname}`)
            await part.body.pipeTo(writable, { preventClose: true })
          }
          await writable.close()
        } catch (err) {
          await writable.abort(err)
        }
      })(),
    )
    return new Response(readable, { headers })
  },
}
