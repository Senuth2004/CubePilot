import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { FACE_FRAMES, FACES, permute, STICKERS, type Face, type Move } from '../cube/model'

const HOME_VIEW = new THREE.Vector3(5.4, 4.4, 6.8)
const ACCENT = '#38bdf8'

function roundedSquare(size: number, r: number) {
  const s = size / 2
  const shape = new THREE.Shape()
  shape.moveTo(-s + r, -s)
  shape.lineTo(s - r, -s); shape.quadraticCurveTo(s, -s, s, -s + r)
  shape.lineTo(s, s - r); shape.quadraticCurveTo(s, s, s - r, s)
  shape.lineTo(-s + r, s); shape.quadraticCurveTo(-s, s, -s, s - r)
  shape.lineTo(-s, -s + r); shape.quadraticCurveTo(-s, -s, -s + r, -s)
  return new THREE.ShapeGeometry(shape, 3)
}

function labelSprite(text: string) {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')!
  ctx.font = 'bold 40px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffffff'
  ctx.fillText(text, 32, 34)
  const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: '#a1a1aa' })
  const sprite = new THREE.Sprite(mat)
  sprite.scale.setScalar(0.55)
  return sprite
}

/** Throws if WebGL is unavailable; the caller falls back to the 2D view. */
export function createCubeEngine(container: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5)) // modest DPR for integrated GPUs
  renderer.domElement.setAttribute('aria-hidden', 'true')
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100)
  camera.position.copy(HOME_VIEW)
  scene.add(new THREE.AmbientLight(0xffffff, 1.7))
  const light = new THREE.DirectionalLight(0xffffff, 1.5)
  light.position.set(4, 7, 5)
  scene.add(light)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enablePan = false
  controls.minDistance = 6
  controls.maxDistance = 16
  const render = () => renderer.render(scene, camera)
  controls.addEventListener('change', render)

  const root = new THREE.Group()
  scene.add(root)
  const bodyGeo = new THREE.BoxGeometry(0.97, 0.97, 0.97)
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 })
  const stickerGeo = roundedSquare(0.84, 0.1)
  const cubies = new Map<string, THREE.Mesh>()
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue // hidden core
    const m = new THREE.Mesh(bodyGeo, bodyMat)
    m.position.set(x, y, z)
    m.userData.home = [x, y, z]
    root.add(m)
    cubies.set(`${x},${y},${z}`, m)
  }
  const zAxis = new THREE.Vector3(0, 0, 1)
  const stickerMats = STICKERS.map((s) => {
    const mat = new THREE.MeshStandardMaterial({ color: '#3f3f46', roughness: 0.45 })
    const mesh = new THREE.Mesh(stickerGeo, mat)
    const n = new THREE.Vector3(...s.normal)
    mesh.position.copy(n).multiplyScalar(0.487)
    mesh.quaternion.setFromUnitVectors(zAxis, n)
    cubies.get(s.pos.join(','))!.add(mesh)
    return mat
  })
  const labels = Object.fromEntries(FACES.map((f) => {
    const sprite = labelSprite(f)
    sprite.position.set(...FACE_FRAMES[f].normal).multiplyScalar(2.15)
    scene.add(sprite)
    return [f, sprite]
  })) as Record<Face, THREE.Sprite>

  // Direction ring around the layer to turn. In local XY around +Z, arrowheads point towards +angle
  // (counter-clockwise about the normal); mirrored for clockwise turns.
  const ringGeo = new THREE.TorusGeometry(2.35, 0.04, 6, 72) // radius clears the layer's corners (√2·1.5 ≈ 2.12)
  const headGeo = new THREE.ConeGeometry(0.14, 0.34, 12)
  const arrowMat = new THREE.MeshBasicMaterial({ color: ACCENT })
  let arrow: THREE.Group | null = null

  let colors: string[] = Array(54).fill('#3f3f46')
  const paint = () => stickerMats.forEach((m, i) => m.color.set(colors[i]))

  let anim: { pivot: THREE.Group; members: THREE.Mesh[]; raf: number } | null = null
  const settle = () => {
    if (!anim) return
    cancelAnimationFrame(anim.raf)
    for (const m of anim.members) {
      root.add(m) // re-parent, then snap to the exact integer home with no rotation
      m.position.set(...(m.userData.home as [number, number, number]))
      m.rotation.set(0, 0, 0)
    }
    root.remove(anim.pivot)
    anim = null
  }

  const resize = () => {
    const w = container.clientWidth || 300
    const h = container.clientHeight || 300
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    render()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(container)
  resize()

  return {
    setColors(next: readonly string[]) {
      colors = [...next]
      paint()
      render()
    },
    /** Show which layer the move turns and which way (null hides it). */
    setArrow(move: Move | null) {
      if (arrow) scene.remove(arrow)
      arrow = null
      if (move) {
        const g = new THREE.Group()
        g.add(new THREE.Mesh(ringGeo, arrowMat))
        for (let k = 0; k < 6; k++) {
          const t = (k * Math.PI) / 3
          const head = new THREE.Mesh(headGeo, arrowMat)
          head.position.set(2.35 * Math.cos(t), 2.35 * Math.sin(t), 0)
          head.rotation.z = t // cone points +Y; rotated by t it follows the tangent (-sin t, cos t)
          g.add(head)
        }
        const n = new THREE.Vector3(...FACE_FRAMES[move[0] as Face].normal)
        g.quaternion.setFromUnitVectors(zAxis, n)
        g.position.copy(n) // middle plane of the outer layer
        if (!move.endsWith("'")) g.scale.set(1, -1, 1) // clockwise (and half turns) = negative angle about the normal
        scene.add(g)
        arrow = g
      }
      render()
    },
    setHighlight(face: Face | null) {
      for (const f of FACES) labels[f].material.color.set(f === face ? ACCENT : '#a1a1aa')
      render()
    },
    /** Animate a turn, then commit it by permuting colours exactly like the logical model. */
    turn(move: Move, durationMs: number, done: () => void) {
      settle()
      const face = move[0] as Face
      const normal = FACE_FRAMES[face].normal
      const axis = new THREE.Vector3(...normal)
      // clockwise = -90° about the outward normal (right-hand rule); prime = +90°
      const angle = move.endsWith('2') ? -Math.PI : move.endsWith("'") ? Math.PI / 2 : -Math.PI / 2
      const members = [...cubies.values()].filter((m) => {
        const h = m.userData.home as number[]
        return h[0] * normal[0] + h[1] * normal[1] + h[2] * normal[2] === 1
      })
      const pivot = new THREE.Group()
      root.add(pivot)
      members.forEach((m) => pivot.add(m))
      anim = { pivot, members, raf: 0 }
      const commit = () => {
        settle()
        colors = permute(colors, move)
        paint()
        render()
        done()
      }
      if (durationMs <= 0) { commit(); return }
      const t0 = performance.now()
      const step = (now: number) => {
        if (!anim) return
        const t = Math.min(1, (now - t0) / durationMs)
        const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
        pivot.setRotationFromAxisAngle(axis, angle * eased)
        render()
        if (t < 1) anim.raf = requestAnimationFrame(step)
        else commit()
      }
      anim.raf = requestAnimationFrame(step)
    },
    /** Cancel a running turn without committing it. */
    abort() {
      settle()
      paint()
      render()
    },
    resetView() {
      camera.position.copy(HOME_VIEW)
      controls.target.set(0, 0, 0)
      controls.update()
      render()
    },
    dispose() {
      settle()
      ro.disconnect()
      controls.dispose()
      bodyGeo.dispose(); bodyMat.dispose(); stickerGeo.dispose()
      ringGeo.dispose(); headGeo.dispose(); arrowMat.dispose()
      stickerMats.forEach((m) => m.dispose())
      Object.values(labels).forEach((s) => { s.material.map?.dispose(); s.material.dispose() })
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

export type CubeEngine = ReturnType<typeof createCubeEngine>
