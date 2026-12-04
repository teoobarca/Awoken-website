// Cloudflare Workers Static Assets refuse files over 25 MiB. After `vite build`
// this splits every larger file in dist/ into 20 MiB parts
// (<file>.part0, .part1, ...) plus <file>.parts.json, and removes the original.
// cloudflare/worker.js joins the parts back into one response at the original URL.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const LIMIT = 25 * 1024 * 1024
const PART = 20 * 1024 * 1024

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(full)
    else yield full
  }
}

for (const file of [...walk(dist)]) {
  const { size } = fs.statSync(file)
  if (size <= LIMIT) continue
  const bytes = fs.readFileSync(file)
  const parts = Math.ceil(size / PART)
  for (let i = 0; i < parts; i++) {
    fs.writeFileSync(`${file}.part${i}`, bytes.subarray(i * PART, (i + 1) * PART))
  }
  const etag = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32)
  fs.writeFileSync(`${file}.parts.json`, JSON.stringify({ parts, size, etag }))
  fs.rmSync(file)
  console.log(`split ${path.relative(dist, file)}: ${size} bytes -> ${parts} parts`)
}
