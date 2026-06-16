import { useEffect, useRef, useState, useCallback } from 'react'
import { TOOLS, PALETTE, BRUSH_SIZES } from './constants'

const CANVAS_W = 640
const CANVAS_H = 460

export default function App() {
  const canvasRef = useRef(null)
  const ctxRef = useRef(null)
  const snapshotRef = useRef(null) // pixels at shape-drag start (for live preview)
  const drawing = useRef(false)
  const startPt = useRef({ x: 0, y: 0 })
  const lastPt = useRef({ x: 0, y: 0 })

  const [tool, setTool] = useState('pencil')
  const [primary, setPrimary] = useState('#000000')   // left mouse button color
  const [secondary, setSecondary] = useState('#ffffff') // right mouse button color
  const [size, setSize] = useState(2)
  const [coords, setCoords] = useState(null)
  const [status, setStatus] = useState('For Help, click Help Topics on the Help Menu.')

  // separate refs so canvas event handlers always read fresh values
  const toolRef = useRef(tool)
  const sizeRef = useRef(size)
  const primaryRef = useRef(primary)
  const secondaryRef = useRef(secondary)
  const activeColor = useRef(primary) // which color this stroke uses (depends on button)
  useEffect(() => { toolRef.current = tool }, [tool])
  useEffect(() => { sizeRef.current = size }, [size])
  useEffect(() => { primaryRef.current = primary }, [primary])
  useEffect(() => { secondaryRef.current = secondary }, [secondary])

  // ---- undo / redo ----
  const undoStack = useRef([])
  const redoStack = useRef([])
  const [, force] = useState(0)
  const rerender = () => force((n) => n + 1)

  const pushUndo = useCallback(() => {
    const ctx = ctxRef.current
    if (!ctx) return
    undoStack.current.push(ctx.getImageData(0, 0, CANVAS_W, CANVAS_H))
    if (undoStack.current.length > 40) undoStack.current.shift()
    redoStack.current = []
    rerender()
  }, [])

  const undo = useCallback(() => {
    const ctx = ctxRef.current
    if (!ctx || undoStack.current.length === 0) return
    redoStack.current.push(ctx.getImageData(0, 0, CANVAS_W, CANVAS_H))
    ctx.putImageData(undoStack.current.pop(), 0, 0)
    rerender()
  }, [])

  const redo = useCallback(() => {
    const ctx = ctxRef.current
    if (!ctx || redoStack.current.length === 0) return
    undoStack.current.push(ctx.getImageData(0, 0, CANVAS_W, CANVAS_H))
    ctx.putImageData(redoStack.current.pop(), 0, 0)
    rerender()
  }, [])

  // ---- setup ----
  useEffect(() => {
    const canvas = canvasRef.current
    canvas.width = CANVAS_W
    canvas.height = CANVAS_H
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#ffffff' // MS Paint default background (Color 2)
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#000000' // MS Paint default foreground (Color 1)
    ctxRef.current = ctx
  }, [])

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  const getPos = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    const x = Math.round((e.clientX - rect.left) * (CANVAS_W / rect.width))
    const y = Math.round((e.clientY - rect.top) * (CANVAS_H / rect.height))
    return { x, y }
  }

  // ---- flood fill ----
  const floodFill = (sx, sy, hex) => {
    const ctx = ctxRef.current
    const img = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)
    const data = img.data
    const target = (sy * CANVAS_W + sx) * 4
    const tr = data[target], tg = data[target + 1], tb = data[target + 2], ta = data[target + 3]
    const [fr, fg, fb] = hexToRgb(hex)
    if (tr === fr && tg === fg && tb === fb && ta === 255) return // already that color
    const match = (i) => data[i] === tr && data[i + 1] === tg && data[i + 2] === tb && data[i + 3] === ta
    const stack = [[sx, sy]]
    while (stack.length) {
      const [x, y] = stack.pop()
      if (x < 0 || y < 0 || x >= CANVAS_W || y >= CANVAS_H) continue
      const i = (y * CANVAS_W + x) * 4
      if (!match(i)) continue
      data[i] = fr; data[i + 1] = fg; data[i + 2] = fb; data[i + 3] = 255
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
    }
    ctx.putImageData(img, 0, 0)
  }

  const pickColor = (x, y, rightClick) => {
    const ctx = ctxRef.current
    const d = ctx.getImageData(x, y, 1, 1).data
    const hex = rgbToHex(d[0], d[1], d[2])
    rightClick ? setSecondary(hex) : setPrimary(hex)
  }

  const drawSpray = (x, y, color) => {
    const ctx = ctxRef.current
    const r = sizeRef.current * 4
    ctx.fillStyle = color
    for (let i = 0; i < r; i++) {
      const a = Math.random() * Math.PI * 2
      const rad = Math.random() * r
      ctx.fillRect(Math.round(x + Math.cos(a) * rad), Math.round(y + Math.sin(a) * rad), 1, 1)
    }
  }

  // ---- pointer handlers ----
  const onDown = (e) => {
    e.preventDefault()
    const ctx = ctxRef.current
    const { x, y } = getPos(e)
    const right = e.button === 2
    const color = right ? secondaryRef.current : primaryRef.current
    activeColor.current = color
    const t = toolRef.current

    if (t === 'picker') { pickColor(x, y, right); return }
    if (t === 'text') {
      const txt = window.prompt('Type your masterpiece:')
      if (txt) {
        pushUndo()
        ctx.fillStyle = color
        ctx.font = `${Math.max(12, sizeRef.current * 8)}px "Comic Sans MS", system-ui, sans-serif`
        ctx.textBaseline = 'top'
        ctx.fillText(txt, x, y)
      }
      return
    }

    pushUndo()
    drawing.current = true
    startPt.current = { x, y }
    lastPt.current = { x, y }

    if (t === 'fill') { floodFill(x, y, color); drawing.current = false; return }

    if (t === 'line' || t === 'rect' || t === 'ellipse') {
      snapshotRef.current = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)
      return
    }

    // freehand tools: dab once so a click leaves a dot
    ctx.strokeStyle = color
    ctx.fillStyle = color
    if (t === 'spray') { drawSpray(x, y, color); return }
    const w = t === 'eraser' ? sizeRef.current * 4 : (t === 'brush' ? sizeRef.current * 2 : sizeRef.current)
    if (t === 'eraser') ctx.strokeStyle = secondaryRef.current
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.arc(x, y, w / 2, 0, Math.PI * 2)
    ctx.fillStyle = t === 'eraser' ? secondaryRef.current : color
    ctx.fill()
  }

  const onMove = (e) => {
    const { x, y } = getPos(e)
    setCoords({ x, y })
    if (!drawing.current) return
    const ctx = ctxRef.current
    const t = toolRef.current
    const color = activeColor.current

    if (t === 'line' || t === 'rect' || t === 'ellipse') {
      ctx.putImageData(snapshotRef.current, 0, 0)
      ctx.strokeStyle = color
      ctx.lineWidth = sizeRef.current
      const s = startPt.current
      ctx.beginPath()
      if (t === 'line') {
        ctx.moveTo(s.x, s.y)
        ctx.lineTo(x, y)
      } else if (t === 'rect') {
        ctx.rect(Math.min(s.x, x), Math.min(s.y, y), Math.abs(x - s.x), Math.abs(y - s.y))
      } else {
        ctx.ellipse((s.x + x) / 2, (s.y + y) / 2, Math.abs(x - s.x) / 2, Math.abs(y - s.y) / 2, 0, 0, Math.PI * 2)
      }
      ctx.stroke()
      return
    }

    if (t === 'spray') { drawSpray(x, y, color); return }

    const w = t === 'eraser' ? sizeRef.current * 4 : (t === 'brush' ? sizeRef.current * 2 : sizeRef.current)
    ctx.strokeStyle = t === 'eraser' ? secondaryRef.current : color
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(lastPt.current.x, lastPt.current.y)
    ctx.lineTo(x, y)
    ctx.stroke()
    lastPt.current = { x, y }
  }

  const onUp = () => { drawing.current = false }

  // ---- toolbar actions ----
  const clearCanvas = () => {
    pushUndo()
    const ctx = ctxRef.current
    ctx.fillStyle = secondaryRef.current
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
  }

  const save = () => {
    const link = document.createElement('a')
    link.download = 'masterpiece.png'
    link.href = canvasRef.current.toDataURL('image/png')
    link.click()
    setStatus('Saved masterpiece.png to your Downloads. Frame it.')
  }

  const cursorFor = (t) => {
    if (t === 'picker') return 'copy'
    if (t === 'fill' || t === 'text') return 'cell'
    return 'crosshair'
  }

  return (
    <div className="app">
      <div className="window">
        <div className="titlebar">
          <span className="titlebar-text">🎨 untitled - Shitty Paint</span>
          <div className="titlebar-buttons">
            <button className="tb-btn">_</button>
            <button className="tb-btn">□</button>
            <button className="tb-btn">✕</button>
          </div>
        </div>

        <div className="menubar">
          {['File', 'Edit', 'View', 'Image', 'Colors', 'Help'].map((m) => (
            <span
              key={m}
              className="menu-item"
              onClick={() => setStatus(`The ${m} menu doesn't do anything. This is Shitty Paint.`)}
            >
              <u>{m[0]}</u>{m.slice(1)}
            </span>
          ))}
        </div>

        <div className="quickbar">
          <button onClick={undo} disabled={!undoStack.current.length}>↶ Undo</button>
          <button onClick={redo} disabled={!redoStack.current.length}>↷ Redo</button>
          <button onClick={clearCanvas}>🗑 Clear</button>
          <button onClick={save}>💾 Save</button>
        </div>

        <div className="workspace">
          <div className="toolbox">
            <div className="tool-grid">
              {TOOLS.map((t) => (
                <button
                  key={t.id}
                  title={t.label}
                  className={`tool ${tool === t.id ? 'active' : ''}`}
                  onClick={() => { setTool(t.id); setStatus(t.label) }}
                >
                  {t.icon}
                </button>
              ))}
            </div>

            <div className="size-box">
              <div className="size-label">Size</div>
              {BRUSH_SIZES.map((s) => (
                <div
                  key={s}
                  className={`size-opt ${size === s ? 'active' : ''}`}
                  onClick={() => setSize(s)}
                >
                  <div className="size-dot" style={{ width: s + 2, height: s + 2 }} />
                </div>
              ))}
            </div>
          </div>

          <div className="canvas-area">
            <canvas
              ref={canvasRef}
              className="canvas"
              style={{ cursor: cursorFor(tool) }}
              onMouseDown={onDown}
              onMouseMove={onMove}
              onMouseUp={onUp}
              onMouseLeave={() => { onUp(); setCoords(null) }}
              onContextMenu={(e) => e.preventDefault()}
            />
          </div>
        </div>

        <div className="palette-bar">
          <div className="current-colors" title="Left = primary, Right-click a swatch for secondary">
            <div className="swatch-back" style={{ background: secondary }} />
            <div className="swatch-front" style={{ background: primary }} />
          </div>
          <div className="palette">
            {PALETTE.map((c) => (
              <button
                key={c}
                className="palette-swatch"
                style={{ background: c }}
                onClick={() => setPrimary(c)}
                onContextMenu={(e) => { e.preventDefault(); setSecondary(c) }}
                title={c}
              />
            ))}
          </div>
        </div>

        <div className="statusbar">
          <span className="status-text">{status}</span>
          <span className="status-coords">{coords ? `${coords.x}, ${coords.y}` : ''}</span>
        </div>
      </div>
      <p className="footer-note">
        Left-click to draw with the front color · Right-click for the back color · Ctrl+Z / Ctrl+Shift+Z to undo/redo
      </p>
    </div>
  )
}

function hexToRgb(hex) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}
