'use client'

/**
 * Makes product photos look the same size in the store.
 *
 * Product photos usually have a plain light background (white / very light).
 * When that is the case we:
 *   1. find where the product really is (trim the empty border),
 *   2. put it centered on a SQUARE canvas of that background color,
 *      with the same margin on every photo (8% per side).
 * Photos with a busy background (lifestyle, model, etc.) are left untouched.
 * Runs in the browser before the normal WebP optimization; on any error the
 * original file is used, so an upload never fails because of this step.
 */

const MARGIN = 0.08 // per side, relative to the product's largest side
const MAX_EDGE = 1600
const ANALYSIS_EDGE = 360 // small copy used only to measure (fast)
const BG_TOLERANCE = 38 // how different a pixel must be from the background to be "product"
const MIN_BG_LUMA = 200 // only light backgrounds are treated as plain

type Rgb = [number, number, number]

function luma([r, g, b]: Rgb) {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

/**
 * Background color from the 4 corners (a 6% square each). A product that
 * touches one edge doesn't spoil it: at least 3 corners must agree.
 */
function cornerBackground(data: Uint8ClampedArray, w: number, h: number): Rgb | null {
  const size = Math.max(3, Math.round(Math.min(w, h) * 0.06))
  const corners: { mean: Rgb; std: number }[] = []
  for (const [cx, cy] of [[0, 0], [w - size, 0], [0, h - size], [w - size, h - size]]) {
    let n = 0
    const sum = [0, 0, 0]
    const sq = [0, 0, 0]
    for (let y = cy; y < cy + size; y++) {
      for (let x = cx; x < cx + size; x++) {
        const i = (y * w + x) * 4
        for (let c = 0; c < 3; c++) {
          sum[c] += data[i + c]
          sq[c] += data[i + c] * data[i + c]
        }
        n++
      }
    }
    const mean = sum.map(v => v / n) as Rgb
    const std = Math.max(...sq.map((v, c) => Math.sqrt(Math.max(0, v / n - mean[c] * mean[c]))))
    corners.push({ mean, std })
  }
  const plain = corners.filter(c => c.std <= 10 && luma(c.mean) >= MIN_BG_LUMA)
  if (plain.length < 3) return null
  // Corners must be the same color (within tolerance) to be a real background.
  const ref = plain[0].mean
  const agree = plain.filter(c => Math.abs(c.mean[0] - ref[0]) + Math.abs(c.mean[1] - ref[1]) + Math.abs(c.mean[2] - ref[2]) <= 24)
  if (agree.length < 3) return null
  return [0, 1, 2].map(i => agree.reduce((a, c) => a + c.mean[i], 0) / agree.length) as Rgb
}

export async function normalizeProductPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return file
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file)
    const { width: W, height: H } = bitmap

    // 1) Measure on a small copy.
    const s = Math.min(1, ANALYSIS_EDGE / Math.max(W, H))
    const aw = Math.max(1, Math.round(W * s))
    const ah = Math.max(1, Math.round(H * s))
    const probe = document.createElement('canvas')
    probe.width = aw
    probe.height = ah
    const pctx = probe.getContext('2d', { willReadFrequently: true })
    if (!pctx) return file
    pctx.drawImage(bitmap, 0, 0, aw, ah)
    const { data } = pctx.getImageData(0, 0, aw, ah)

    const bg = cornerBackground(data, aw, ah)
    // Busy or dark background → leave the photo exactly as it is.
    if (!bg) return file

    let minX = aw, minY = ah, maxX = -1, maxY = -1
    for (let y = 0; y < ah; y++) {
      for (let x = 0; x < aw; x++) {
        const i = (y * aw + x) * 4
        if (data[i + 3] < 16) continue // transparent pixel = background
        const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2])
        if (d > BG_TOLERANCE) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < 0) return file // nothing found
    const boxW = maxX - minX + 1
    const boxH = maxY - minY + 1
    // Product too small to trust the detection (noise, a logo in a corner…).
    if (boxW * boxH < aw * ah * 0.04) return file

    // 2) Crop box in original pixels (+1 analysis px of safety on each side).
    const pad = 1 / s
    const sx = Math.max(0, Math.floor(minX / s - pad))
    const sy = Math.max(0, Math.floor(minY / s - pad))
    const sw = Math.min(W - sx, Math.ceil(boxW / s + 2 * pad))
    const sh = Math.min(H - sy, Math.ceil(boxH / s + 2 * pad))

    // 3) Square canvas with the same margin for every photo.
    const side = Math.max(sw, sh) * (1 + 2 * MARGIN)
    const out = Math.min(MAX_EDGE, Math.round(side))
    const k = out / side
    const canvas = document.createElement('canvas')
    canvas.width = out
    canvas.height = out
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    // Near-white backgrounds become pure white so every photo matches.
    const fill = luma(bg) > 235 ? 'rgb(255,255,255)' : `rgb(${bg.map(Math.round).join(',')})`
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, out, out)
    ctx.imageSmoothingQuality = 'high'
    const dw = sw * k
    const dh = sh * k
    ctx.drawImage(bitmap, sx, sy, sw, sh, (out - dw) / 2, (out - dh) / 2, dw, dh)

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.95))
    if (!blob) return file
    const base = file.name.replace(/\.[^.]+$/, '') || 'producto'
    return new File([blob], `${base}.webp`, { type: 'image/webp' })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}
