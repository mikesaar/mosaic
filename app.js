const state = {
  catalog: [],
  mosaic: { games: {} },
  currentGameId: '',
  search: '',
  editor: null
}

const els = {
  projectPath: document.getElementById('projectPath'),
  status: document.getElementById('status'),
  reload: document.getElementById('reloadButton'),
  saveAll: document.getElementById('saveAllButton'),
  search: document.getElementById('searchInput'),
  gameList: document.getElementById('gameList'),
  emptyState: document.getElementById('emptyState'),
  gameView: document.getElementById('gameView'),
  gameId: document.getElementById('gameId'),
  gameTitle: document.getElementById('gameTitle'),
  gameOriginal: document.getElementById('gameOriginal'),
  gameStats: document.getElementById('gameStats'),
  imageGrid: document.getElementById('imageGrid'),
  modal: document.getElementById('editorModal'),
  editorKind: document.getElementById('editorKind'),
  editorTitle: document.getElementById('editorTitle'),
  closeEditor: document.getElementById('closeEditor'),
  stage: document.getElementById('stage'),
  stageImage: document.getElementById('stageImage'),
  canvas: document.getElementById('paintCanvas'),
  brushCursor: document.getElementById('brushCursor'),
  brushSize: document.getElementById('brushSize'),
  brushSizeValue: document.getElementById('brushSizeValue'),
  brushDensity: document.getElementById('brushDensity'),
  brushDensityValue: document.getElementById('brushDensityValue'),
  previewToggle: document.getElementById('previewToggle'),
  strokeCount: document.getElementById('strokeCount'),
  undo: document.getElementById('undoButton'),
  clear: document.getElementById('clearButton'),
  saveImage: document.getElementById('saveImageButton')
}

let drawing = null
let resizeObserver = null

function setStatus(text, kind = '') {
  els.status.textContent = text
  els.status.className = `status ${kind}`.trim()
}

async function api(path, options = {}) {
  const response = await fetch(path, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
  return data
}

function gameById(id) {
  return state.catalog.find((game) => game.id === id)
}

function strokesFor(gameId, kind, index) {
  const game = state.mosaic.games[gameId]
  if (!game) return []
  if (kind === 'cover') return Array.isArray(game.cover) ? game.cover : []
  const list = Array.isArray(game.gallery) ? game.gallery[index] : null
  return Array.isArray(list) ? list : []
}

function setStrokes(gameId, kind, index, strokes) {
  const games = state.mosaic.games
  const game = games[gameId] || (games[gameId] = {})
  const clean = strokes
    .filter((stroke) => stroke.points?.length)
    .map((stroke) => ({
      size: Number(stroke.size.toFixed(2)),
      density: Number(stroke.density.toFixed(2)),
      points: stroke.points.map(([x, y]) => [Number(x.toFixed(2)), Number(y.toFixed(2))])
    }))

  if (kind === 'cover') {
    if (clean.length) game.cover = clean
    else delete game.cover
  } else {
    const list = Array.isArray(game.gallery) ? game.gallery : []
    list[index] = clean
    while (list.length && !(list[list.length - 1] || []).length) list.pop()
    if (list.length) game.gallery = list
    else delete game.gallery
  }
  if (!Object.keys(game).length) delete games[gameId]
}

function pointCount(strokes) {
  return strokes.reduce((sum, stroke) => sum + (stroke.points?.length || 0), 0)
}

function gameStrokeCount(gameId) {
  const game = state.mosaic.games[gameId]
  if (!game) return 0
  const cover = game.cover?.length || 0
  const gallery = (game.gallery || []).reduce((sum, list) => sum + (list?.length || 0), 0)
  return cover + gallery
}

function totalStrokeCount() {
  return Object.values(state.mosaic.games)
    .reduce((sum, game) => sum + (game.cover?.length || 0)
      + (game.gallery || []).reduce((n, list) => n + (list?.length || 0), 0), 0)
}

function imageCount(game) {
  return (game.cover ? 1 : 0) + game.gallery.length
}

function renderSidebar() {
  const query = state.search.trim().toLowerCase()
  const games = state.catalog.filter((game) => {
    if (!query) return true
    return `${game.title} ${game.originalTitle} ${game.id}`.toLowerCase().includes(query)
  })

  els.gameList.replaceChildren()
  if (!games.length) {
    const empty = document.createElement('p')
    empty.className = 'sidebar-hint'
    empty.textContent = '没有匹配的游戏。'
    els.gameList.append(empty)
    return
  }

  for (const game of games) {
    const count = gameStrokeCount(game.id)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `game-row${game.id === state.currentGameId ? ' is-active' : ''}${count ? ' has-regions' : ''}`
    button.addEventListener('click', () => selectGame(game.id))

    const title = document.createElement('strong')
    title.textContent = game.title
    if (count) {
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.textContent = String(count)
      title.append(badge)
    }
    const meta = document.createElement('small')
    meta.textContent = `${game.id} · ${imageCount(game)} 张${count ? ` · 已标 ${count} 笔` : ' · 未标注'}`
    button.append(title, meta)
    els.gameList.append(button)
  }
}

function selectGame(id) {
  state.currentGameId = id
  renderSidebar()
  renderGame()
}

function renderGame() {
  const game = gameById(state.currentGameId)
  if (!game) {
    els.emptyState.hidden = false
    els.gameView.hidden = true
    return
  }
  els.emptyState.hidden = true
  els.gameView.hidden = false
  els.gameId.textContent = game.id
  els.gameTitle.textContent = game.title
  els.gameOriginal.textContent = game.originalTitle

  const coverStrokes = strokesFor(game.id, 'cover', 0)
  const galleryStrokes = game.gallery.reduce((sum, _, index) => sum + strokesFor(game.id, 'gallery', index).length, 0)
  els.gameStats.replaceChildren()
  for (const [label, value] of [
    ['封面笔画', coverStrokes.length],
    ['画廊笔画', galleryStrokes],
    ['图片数', imageCount(game)]
  ]) {
    const box = document.createElement('div')
    const small = document.createElement('small')
    small.textContent = label
    const strong = document.createElement('strong')
    strong.textContent = String(value)
    box.append(small, strong)
    els.gameStats.append(box)
  }

  els.imageGrid.replaceChildren()
  if (game.cover) els.imageGrid.append(imageCard(game, 'cover', 0, game.cover, '封面'))
  game.gallery.forEach((src, index) => {
    els.imageGrid.append(imageCard(game, 'gallery', index, src, `画廊 ${index + 1}`))
  })
}

function imageCard(game, kind, index, src, label) {
  const strokes = strokesFor(game.id, kind, index)
  const card = document.createElement('button')
  card.type = 'button'
  card.className = `image-card ${kind}`
  card.addEventListener('click', () => openEditor(kind, index))

  const thumb = document.createElement('div')
  thumb.className = 'thumb'
  const img = document.createElement('img')
  img.src = src
  img.alt = `${game.title} ${label}`
  img.loading = 'lazy'
  img.referrerPolicy = 'no-referrer'
  const count = document.createElement('span')
  count.className = `count${strokes.length ? ' has' : ''}`
  count.textContent = strokes.length ? `${strokes.length} 笔` : '未标注'
  thumb.append(img, count)

  const foot = document.createElement('div')
  foot.className = 'label'
  const strong = document.createElement('strong')
  strong.textContent = label
  const small = document.createElement('small')
  small.textContent = kind === 'cover' ? 'COVER' : `#${index + 1}`
  foot.append(strong, small)
  card.append(thumb, foot)
  return card
}

function editorDirty() {
  if (!state.editor) return false
  const original = strokesFor(state.editor.gameId, state.editor.kind, state.editor.index)
  return JSON.stringify(original) !== JSON.stringify(state.editor.strokes)
}

function brushSize() {
  return Number(els.brushSize.value)
}

function brushDensity() {
  return Number(els.brushDensity.value)
}

function updateBrushLabels() {
  els.brushSizeValue.textContent = `${brushSize()}%`
  els.brushDensityValue.textContent = `${brushDensity()}%`
  if (state.editor) updateCursorSize()
}

function updateCursorSize() {
  const width = els.stageImage.getBoundingClientRect().width
  const size = Math.max(4, brushSize() / 100 * width)
  els.brushCursor.style.width = `${size}px`
  els.brushCursor.style.height = `${size}px`
}

async function openEditor(kind, index) {
  const game = gameById(state.currentGameId)
  if (!game) return
  const src = kind === 'cover' ? game.cover : game.gallery[index]
  if (!src) return
  state.editor = {
    gameId: game.id,
    kind,
    index,
    src,
    strokes: strokesFor(game.id, kind, index).map((stroke) => ({
      size: stroke.size,
      density: stroke.density,
      points: stroke.points.map((point) => [...point])
    }))
  }
  els.editorKind.textContent = kind === 'cover' ? 'COVER' : `GALLERY #${index + 1}`
  els.editorTitle.textContent = game.title
  els.previewToggle.checked = false
  els.modal.hidden = false
  els.stageImage.src = src
  updateBrushLabels()
  await waitForImage()
  fitCanvas()
  render()
  els.stageImage.addEventListener('load', fitCanvas, { once: true })
}

function waitForImage() {
  return new Promise((resolve) => {
    if (els.stageImage.complete && els.stageImage.naturalWidth) {
      resolve()
      return
    }
    const done = () => {
      els.stageImage.removeEventListener('load', done)
      els.stageImage.removeEventListener('error', done)
      resolve()
    }
    els.stageImage.addEventListener('load', done)
    els.stageImage.addEventListener('error', done)
  })
}

function closeEditor(force = false) {
  if (!state.editor) return
  if (!force && editorDirty() && !window.confirm('放弃这张图未保存的涂抹？')) return
  state.editor = null
  drawing = null
  els.modal.hidden = true
  els.canvas.width = 0
  els.canvas.height = 0
}

function fitCanvas() {
  if (!state.editor) return
  const rect = els.stageImage.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const dpr = window.devicePixelRatio || 1
  els.canvas.width = Math.max(1, Math.round(rect.width * dpr))
  els.canvas.height = Math.max(1, Math.round(rect.height * dpr))
  els.canvas.style.width = `${rect.width}px`
  els.canvas.style.height = `${rect.height}px`
  updateCursorSize()
  render()
}

function canvasMetrics() {
  const rect = els.stageImage.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  return { width: rect.width, height: rect.height, dpr }
}

function render() {
  if (!state.editor) return
  const { width, height, dpr } = canvasMetrics()
  if (!width || !height) return
  const ctx = els.canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  if (els.previewToggle.checked && !drawing) drawMosaic(ctx, width, height)
  else drawOutlines(ctx, width, height)
  els.strokeCount.textContent = `${state.editor.strokes.length} 笔 / ${pointCount(state.editor.strokes)} 点`
}

function traceStroke(ctx, stroke, width, height) {
  const points = stroke.points
  if (!points.length) return
  ctx.beginPath()
  ctx.lineWidth = Math.max(2, stroke.size / 100 * width)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.moveTo(points[0][0] / 100 * width, points[0][1] / 100 * height)
  if (points.length === 1) {
    ctx.lineTo(points[0][0] / 100 * width + 0.01, points[0][1] / 100 * height)
  } else {
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i][0] / 100 * width, points[i][1] / 100 * height)
    }
  }
  ctx.stroke()
}

function drawOutlines(ctx, width, height) {
  ctx.save()
  ctx.strokeStyle = 'rgba(229, 72, 63, .65)'
  ctx.fillStyle = 'rgba(229, 72, 63, .16)'
  for (const stroke of state.editor.strokes) traceStroke(ctx, stroke, width, height)
  ctx.restore()
}

function drawMosaic(ctx, width, height) {
  if (!els.stageImage.complete || !els.stageImage.naturalWidth) return
  const groups = new Map()
  for (const stroke of state.editor.strokes) {
    const key = stroke.density
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(stroke)
  }

  for (const [density, strokes] of groups) {
    const block = Math.max(2, density / 100 * width)
    const smallW = Math.max(1, Math.round(width / block))
    const smallH = Math.max(1, Math.round(height / block))

    const small = document.createElement('canvas')
    small.width = smallW
    small.height = smallH
    const smallCtx = small.getContext('2d')
    smallCtx.imageSmoothingEnabled = true
    smallCtx.drawImage(els.stageImage, 0, 0, smallW, smallH)

    const mask = document.createElement('canvas')
    mask.width = Math.round(width)
    mask.height = Math.round(height)
    const maskCtx = mask.getContext('2d')
    maskCtx.strokeStyle = '#fff'
    maskCtx.fillStyle = '#fff'
    maskCtx.lineCap = 'round'
    maskCtx.lineJoin = 'round'
    for (const stroke of strokes) traceStroke(maskCtx, stroke, width, height)

    const layer = document.createElement('canvas')
    layer.width = Math.round(width)
    layer.height = Math.round(height)
    const layerCtx = layer.getContext('2d')
    layerCtx.imageSmoothingEnabled = false
    layerCtx.drawImage(small, 0, 0, width, height)
    layerCtx.globalCompositeOperation = 'destination-in'
    layerCtx.drawImage(mask, 0, 0, width, height)

    ctx.imageSmoothingEnabled = false
    ctx.drawImage(layer, 0, 0, width, height)
    ctx.imageSmoothingEnabled = true
  }
}

function localPoint(event) {
  const rect = els.stageImage.getBoundingClientRect()
  return {
    x: clamp(event.clientX - rect.left, 0, rect.width),
    y: clamp(event.clientY - rect.top, 0, rect.height),
    width: rect.width,
    height: rect.height
  }
}

function startPaint(event) {
  if (!state.editor || event.button !== 0) return
  const point = localPoint(event)
  const stroke = {
    size: brushSize(),
    density: brushDensity(),
    points: [[round(point.x / point.width * 100), round(point.y / point.height * 100)]]
  }
  state.editor.strokes.push(stroke)
  drawing = { stroke, last: point, width: point.width, height: point.height }
  els.canvas.setPointerCapture(event.pointerId)
  render()
}

function continuePaint(event) {
  moveCursor(event)
  if (!drawing) return
  const point = localPoint(event)
  const dx = point.x - drawing.last.x
  const dy = point.y - drawing.last.y
  if (Math.hypot(dx, dy) < 2) return
  drawing.stroke.points.push([
    round(point.x / point.width * 100),
    round(point.y / point.height * 100)
  ])
  drawing.last = point
  render()
}

function stopPaint() {
  if (!drawing) return
  drawing = null
  render()
}

function moveCursor(event) {
  if (els.modal.hidden) return
  const point = localPoint(event)
  els.brushCursor.hidden = false
  els.brushCursor.style.left = `${point.x}px`
  els.brushCursor.style.top = `${point.y}px`
}

function hideCursor() {
  els.brushCursor.hidden = true
}

function round(value) {
  return Math.round(value * 100) / 100
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

async function persist() {
  els.saveAll.disabled = true
  setStatus('同步中…')
  try {
    const result = await api('/api/mosaic', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ games: state.mosaic.games })
    })
    setStatus(`已同步 · ${result.games} 款 / ${result.strokes} 笔、${result.points} 点 · ${new Date().toLocaleTimeString()}`, 'ok')
    return result
  } catch (error) {
    setStatus(`同步失败：${error.message}`, 'error')
    throw error
  } finally {
    els.saveAll.disabled = false
  }
}

async function saveCurrentImage() {
  if (!state.editor) return
  const { gameId, kind, index, strokes } = state.editor
  const snapshot = JSON.parse(JSON.stringify(state.mosaic.games))
  setStrokes(gameId, kind, index, strokes)
  try {
    await persist()
    state.editor = null
    els.modal.hidden = true
    renderSidebar()
    renderGame()
  } catch {
    state.mosaic.games = snapshot
  }
}

async function load() {
  setStatus('读取项目…')
  try {
    const [catalog, mosaic] = await Promise.all([api('/api/catalog'), api('/api/mosaic')])
    state.catalog = catalog.resources
    state.mosaic = mosaic && mosaic.games ? mosaic : { games: {} }
    els.projectPath.textContent = catalog.project
    setStatus(`就绪 · ${state.catalog.length} 款游戏 · ${totalStrokeCount()} 笔`, 'ok')
    renderSidebar()
    if (state.currentGameId && gameById(state.currentGameId)) renderGame()
    else {
      const first = state.catalog[0]
      if (first) selectGame(first.id)
    }
  } catch (error) {
    setStatus(`读取失败：${error.message}`, 'error')
  }
}

els.search.addEventListener('input', () => {
  state.search = els.search.value
  renderSidebar()
})
els.reload.addEventListener('click', load)
els.saveAll.addEventListener('click', () => persist().catch(() => {}))
els.closeEditor.addEventListener('click', () => closeEditor())
els.modal.addEventListener('click', (event) => {
  if (event.target === els.modal) closeEditor()
})
els.previewToggle.addEventListener('change', render)
els.brushSize.addEventListener('input', updateBrushLabels)
els.brushDensity.addEventListener('input', updateBrushLabels)
els.undo.addEventListener('click', () => {
  if (!state.editor) return
  state.editor.strokes.pop()
  render()
})
els.clear.addEventListener('click', () => {
  if (!state.editor) return
  state.editor.strokes = []
  render()
})
els.saveImage.addEventListener('click', saveCurrentImage)
els.canvas.addEventListener('pointerdown', startPaint)
els.canvas.addEventListener('pointermove', continuePaint)
els.canvas.addEventListener('pointerup', stopPaint)
els.canvas.addEventListener('pointercancel', stopPaint)
els.canvas.addEventListener('pointerleave', hideCursor)
els.canvas.addEventListener('contextmenu', (event) => event.preventDefault())
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.editor) closeEditor()
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && state.editor) {
    event.preventDefault()
    state.editor.strokes.pop()
    render()
  }
})
window.addEventListener('resize', () => {
  if (state.editor) fitCanvas()
})

load()
