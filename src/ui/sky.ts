/** A painted sky. Worked out once at startup, so each frame only pays for a texture lookup. */
import * as THREE from 'three'

const W = 2048
const H = W / 2
const ZENITH = [0x4f, 0x86, 0xb8]
const CLOUD = [0xf6, 0xf7, 0xf5]

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Smooth noise from 0 to 1, read from a small repeating grid. */
function makeNoise(): (x: number, y: number) => number {
  const N = 64
  let seed = 7
  const grid = Float32Array.from({ length: N * N }, () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  return (x, y) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const fx = x - ix
    const fy = y - iy
    const u = fx * fx * (3 - 2 * fx)
    const v = fy * fy * (3 - 2 * fy)
    const x0 = ix & (N - 1)
    const x1 = (ix + 1) & (N - 1)
    const y0 = (iy & (N - 1)) * N
    const y1 = ((iy + 1) & (N - 1)) * N
    const a = grid[y0 + x0] + (grid[y0 + x1] - grid[y0 + x0]) * u
    const b = grid[y1 + x0] + (grid[y1 + x1] - grid[y1 + x0]) * u
    return a + (b - a) * v
  }
}

/** The horizon and everything below it is exactly `horizon`, so fogged ground melts into it. */
export function makeSky(horizon: number): THREE.Texture {
  const haze = [(horizon >> 16) & 255, (horizon >> 8) & 255, horizon & 255]
  const noise = makeNoise()
  const data = new Uint8Array(W * H * 4)
  for (let row = 0; row < H; row++) {
    const angle = ((row + 0.5) / H - 0.5) * Math.PI
    const up = Math.sin(angle)
    const blue = up > 0 ? 1 - Math.exp(-up * 3.2) : 0
    const cover = 0.9 * smooth(0.03, 0.16, up)
    // Clouds lie on a flat layer overhead, so they bunch up towards the horizon.
    const reach = (2.2 * Math.cos(angle)) / (Math.max(0, up) + 0.16)
    for (let col = 0; col < W; col++) {
      let cloud = 0
      if (cover > 0) {
        const turn = (col / W) * Math.PI * 2
        let x = Math.cos(turn) * reach + 20
        let y = Math.sin(turn) * reach + 20
        let sum = 0
        for (let amp = 0.5; amp > 0.03; amp /= 2, x = x * 2 + 5.3, y = y * 2 + 1.7) sum += amp * noise(x, y)
        cloud = cover * smooth(0.48, 0.74, sum)
      }
      const o = 4 * (row * W + col)
      for (let k = 0; k < 3; k++) {
        const sky = haze[k] + (ZENITH[k] - haze[k]) * blue
        data[o + k] = Math.round(sky + (CLOUD[k] - sky) * cloud)
      }
      data[o + 3] = 255
    }
  }
  const t = new THREE.DataTexture(data, W, H)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}
