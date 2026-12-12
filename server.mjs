import http from 'node:http'
import { exec } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PROJECT = process.env.FOX_PROJECT
  ? path.resolve(process.env.FOX_PROJECT)
  : path.resolve(ROOT, '..', 'fox-public-gitlab')
const PORT = Number(process.env.PORT) || 47821
const HOST = '127.0.0.1'
const MOSAIC_FILE = path.join(PROJECT, 'data', 'mosaic.json')
const BACKUP_FILE = path.join(PROJECT, 'data', 'mosaic.backup.json')

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml']
}

function sendJson(res, status, body) {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  res.end(data)
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

function sanitizePoint(raw, where) {
  if (!Array.isArray(raw) || raw.length !== 2) throw new Error(`${where} 必须是 [x, y]`)
  const x = Number(raw[0])
  const y = Number(raw[1])
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`${where} 坐标必须是数字`)
  if (x < 0 || x > 100 || y < 0 || y > 100) throw new Error(`${where} 坐标必须在 0-100`)
  return [Math.round(x * 100) / 100, Math.round(y * 100) / 100]
}

function sanitizeStroke(raw, where) {
  if (!raw || typeof raw !== 'object') throw new Error(`${where} 不是对象`)
  const size = Number(raw.size)
  const density = Number(raw.density)
  if (!Number.isFinite(size) || size <= 0 || size > 40) throw new Error(`${where}.size 必须在 0-40`)
  if (!Number.isFinite(density) || density <= 0 || density > 40) throw new Error(`${where}.density 必须在 0-40`)
  if (!Array.isArray(raw.points) || !raw.points.length) throw new Error(`${where}.points 不能为空`)
  if (raw.points.length > 6000) throw new Error(`${where}.points 过多`)
  return {
    size: Math.round(size * 100) / 100,
    density: Math.round(density * 100) / 100,
    points: raw.points.map((point, index) => sanitizePoint(point, `${where}.points[${index}]`))
  }
}

function sanitizeMosaic(input) {
  if (!input || typeof input !== 'object' || !input.games || typeof input.games !== 'object') {
    throw new Error('mosaic 必须是 { games: {...} }')
  }
  const games = {}
  for (const [id, game] of Object.entries(input.games)) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`非法游戏 id：${id}`)
    if (!game || typeof game !== 'object') continue
    const out = {}
    if (Array.isArray(game.cover) && game.cover.length) {
      if (game.cover.length > 500) throw new Error(`${id}.cover 笔画过多`)
      out.cover = game.cover.map((stroke, index) => sanitizeStroke(stroke, `${id}.cover[${index}]`))
    }
    if (Array.isArray(game.gallery)) {
      const gallery = game.gallery.map((list, index) => {
        if (!Array.isArray(list) || !list.length) return []
        if (list.length > 500) throw new Error(`${id}.gallery[${index}] 笔画过多`)
        return list.map((stroke, i) => sanitizeStroke(stroke, `${id}.gallery[${index}][${i}]`))
      })
      while (gallery.length && !gallery[gallery.length - 1].length) gallery.pop()
      if (gallery.length) out.gallery = gallery
    }
    if (Object.keys(out).length) games[id] = out
  }
  return { games }
}

async function handleCatalog(res) {
  const data = await readJson(path.join(PROJECT, 'data', 'catalog.json'), null)
  if (!data) return sendJson(res, 500, { error: '读取 catalog.json 失败' })
  const resources = (data.resources || []).map((game) => ({
    id: game.id,
    title: game.title,
    originalTitle: game.originalTitle || '',
    cover: game.cover || '',
    gallery: Array.isArray(game.gallery) ? game.gallery : []
  }))
  sendJson(res, 200, { project: PROJECT, resources })
}

async function handleMosaicGet(res) {
  const data = await readJson(MOSAIC_FILE, { games: {} })
  sendJson(res, 200, data && data.games ? data : { games: {} })
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 4 * 1024 * 1024) {
        reject(new Error('请求体过大'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}

async function handleMosaicPost(req, res) {
  try {
    const body = await readBody(req)
    const parsed = JSON.parse(body)
    const mosaic = sanitizeMosaic(parsed)
    await mkdir(path.dirname(MOSAIC_FILE), { recursive: true })
    try {
      await access(MOSAIC_FILE)
      await copyFile(MOSAIC_FILE, BACKUP_FILE)
    } catch {
      // First save has no previous file to back up.
    }
    await writeFile(MOSAIC_FILE, `${JSON.stringify(mosaic, null, 2)}\n`, 'utf8')
    let strokes = 0
    let points = 0
    for (const game of Object.values(mosaic.games)) {
      const lists = [game.cover || [], ...(game.gallery || [])]
      for (const list of lists) {
        strokes += list.length
        points += list.reduce((sum, stroke) => sum + stroke.points.length, 0)
      }
    }
    sendJson(res, 200, {
      ok: true,
      path: MOSAIC_FILE,
      games: Object.keys(mosaic.games).length,
      strokes,
      points
    })
  } catch (error) {
    sendJson(res, 400, { error: error.message })
  }
}

function serveStatic(req, res, pathname) {
  const entry = STATIC[pathname]
  if (!entry) return sendJson(res, 404, { error: 'not found' })
  const [file, type] = entry
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' })
  createReadStream(path.join(ROOT, file)).pipe(res)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  try {
    if (url.pathname === '/api/catalog' && req.method === 'GET') return await handleCatalog(res)
    if (url.pathname === '/api/mosaic' && req.method === 'GET') return await handleMosaicGet(res)
    if (url.pathname === '/api/mosaic' && req.method === 'POST') return await handleMosaicPost(req, res)
    if (req.method === 'GET') return serveStatic(req, res, url.pathname)
    sendJson(res, 405, { error: 'method not allowed' })
  } catch (error) {
    sendJson(res, 500, { error: error.message })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`Mosaic editor: http://${HOST}:${PORT}/`)
  console.log(`Project: ${PROJECT}`)
  console.log(`Writes:  ${MOSAIC_FILE}`)
  if (process.platform === 'win32' && process.env.FOX_NO_OPEN !== '1') {
    exec(`start "" "http://${HOST}:${PORT}/"`)
  }
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。可以运行：set PORT=47822 && node server.mjs`)
  } else {
    console.error(error)
  }
  process.exitCode = 1
})
