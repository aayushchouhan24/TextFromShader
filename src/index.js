import './styles.css'
import * as THREE from 'three'
import { Pane } from 'tweakpane'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js'
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js'
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json'

// Every point has mass: a spring pulls it to its spot in the current shape (text, knot, cube, sphere),
// and colliders shove it with their own speed, so a fast swipe throws points and a slow hand parts them.
// Colliders are the mouse, or the 21 joints of your real hand from the webcam (MediaPipe Hand Landmarker).
let N = 20000 // point count, changed live from the panel (Look > points)
// Live settings (Tweakpane, top right)
const P = { text: 'SHADER', shape: 'text', feel: 'sand', flow: 1, heal: 0.35, spring: 22, force: 40, radius: 0.9, damping: 3.2, handSize: 0.5, size: 1, count: 20000, camBright: 0.45, camSat: 0.8, camContrast: 1, camBlur: 0, depth: 1.2, autoRotate: false, cold: '#59bfff', hot: '#ff8040' }

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100)
camera.position.z = 9
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

let pos, vel, tgt, speed, rnd, wake, shade
let sand // 1 right after a grain is hit, fades to 0: while high, friction is strong and the pull home is weak
const geo = new THREE.BufferGeometry()
// (Re)allocate every per-point array for n points; points already on screen keep their place
function allocate(n) {
  const old = pos, oldN = N
  N = n
  pos = new Float32Array(N * 3); vel = new Float32Array(N * 3); tgt = new Float32Array(N * 3)
  speed = new Float32Array(N); rnd = new Float32Array(N); wake = new Float32Array(N); sand = new Float32Array(N); shade = new Float32Array(N).fill(1)
  for (let i = 0; i < N; i++) {
    rnd[i] = Math.random()
    if (old && i < oldN) pos.set(old.subarray(i * 3, i * 3 + 3), i * 3)
    else for (let a = 0; a < 3; a++) pos[i * 3 + a] = (Math.random() - 0.5) * 16
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1))
  geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1))
}
allocate(N)

const uniforms = { uSize: { value: renderer.getPixelRatio() * P.size }, uCold: { value: new THREE.Color(P.cold) }, uHot: { value: new THREE.Color(P.hot) } }
const points = new THREE.Points(geo, new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    uniform float uSize;
    attribute float aSpeed, aRnd, aShade;
    varying float vHeat, vPx, vShade;
    void main() {
      vShade = aShade;
      vHeat = clamp(aSpeed * 0.12, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = uSize * (2.0 + aRnd * 2.0 + vHeat * 2.0) * (8.0 / -mv.z);
      vPx = gl_PointSize;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uCold, uHot;
    varying float vHeat, vPx, vShade;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      vec3 c = mix(uCold, uHot, vHeat) * mix(vShade, 1.0, vHeat); // 3D text: lit by surface facing; fast points glow fully
      // small points keep the old soft glow; big ones become crisp discs with a 1-pixel antialiased edge
      float aa = max(1.0 / max(vPx, 1.0), 0.02);
      float edge = 1.0 - smoothstep(0.5 - aa, 0.5, d);
      float soft = smoothstep(0.5, 0.1, d);
      float a = mix(soft, edge * (0.85 + 0.15 * soft), smoothstep(4.0, 12.0, vPx));
      gl_FragColor = vec4(c, a * (0.75 + vHeat * 0.25));
    }`,
}))
scene.add(points)

// Shapes: each returns N target positions
const fromMesh = (mesh, size) => {
  mesh.geometry.computeBoundingBox()
  const b = mesh.geometry.boundingBox, c = b.getCenter(new THREE.Vector3()), s = size / b.getSize(new THREE.Vector3()).length()
  const sampler = new MeshSurfaceSampler(mesh).build(), v = new THREE.Vector3(), out = new Float32Array(N * 3)
  for (let i = 0; i < N; i++) { sampler.sample(v); v.sub(c).multiplyScalar(s).toArray(out, i * 3) }
  return out
}
const sphere = () => fromMesh(new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32)), 6)
function text(str, depth = 0) {
  const cv = document.createElement('canvas'), W = 1024, H = 256
  cv.width = W; cv.height = H
  const ctx = cv.getContext('2d')
  let fs = 200
  ctx.font = `900 ${fs}px system-ui, sans-serif`
  fs = Math.min(fs, fs * (W * 0.92) / Math.max(1, ctx.measureText(str).width))
  ctx.font = `900 ${fs}px system-ui, sans-serif`
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'
  ctx.fillText(str, W / 2, H / 2)
  const px = ctx.getImageData(0, 0, W, H).data, hits = []
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (px[(y * W + x) * 4 + 3] > 128) hits.push(x, y)
  if (!hits.length) return sphere()
  const out = new Float32Array(N * 3), k = 9 / W
  for (let i = 0; i < N; i++) {
    const j = (Math.random() * hits.length / 2 | 0) * 2
    // 3D: most points on the front and back faces, the rest through the thickness so the sides read as solid
    const z = depth ? (Math.random() < 0.6 ? Math.sign(Math.random() - 0.5) * 0.5 : Math.random() - 0.5) * depth : (Math.random() - 0.5) * 0.3
    out.set([(hits[j] + Math.random() * 2 - W / 2) * k, -(hits[j + 1] + Math.random() * 2 - H / 2) * k, z], i * 3)
  }
  return out
}
// 3D text: real extruded letters (bevelled), points sampled on the surface and lit by which way it faces
const font = new FontLoader().parse(fontJson)
const LIGHT = new THREE.Vector3(-0.35, 0.5, 0.8).normalize()
function text3d(str, depth) {
  const g = new TextGeometry(str, { font, size: 1, height: 1, curveSegments: 8, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.035, bevelSegments: 3 })
  g.computeBoundingBox()
  const b = g.boundingBox, sz = b.getSize(new THREE.Vector3())
  if (!sz.x) return sphere()
  const s = Math.min(8.3 / sz.x, 2.6 / sz.y)
  g.translate(...b.getCenter(new THREE.Vector3()).negate().toArray())
  g.scale(s, s, depth / sz.z)
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(g)).build(), v = new THREE.Vector3(), n = new THREE.Vector3()
  const out = new Float32Array(N * 3), sh = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    sampler.sample(v, n)
    v.toArray(out, i * 3)
    sh[i] = 0.28 + 0.72 * Math.max(0, n.normalize().dot(LIGHT)) // sides and back fall into shadow
  }
  g.dispose()
  out.shade = sh
  return out
}
function morph(target) {
  tgt.set(target)
  if (target.shade) shade.set(target.shade); else shade.fill(1)
  geo.attributes.aShade.needsUpdate = true
  for (let i = 0; i < N; i++) wake[i] = -rnd[i] * 0.8 // staggered take-off
}

const input = document.querySelector('#txt')
const shapes = {
  text: () => text(input.value || 'SHADER'), text3d: () => text3d(input.value || 'SHADER', P.depth), sphere,
  knot: () => fromMesh(new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.32, 200, 32)), 7),
  cube: () => fromMesh(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 6),
}
const pane = new Pane({ title: 'Text From Shader' })
const setShape = (name) => { P.shape = name; pane.refresh(); morph(shapes[name]()) }
const textShape = () => (P.shape === 'text3d' ? 'text3d' : 'text') // typing keeps flat or 3D text
input.addEventListener('input', () => { P.text = input.value; setShape(textShape()) })
document.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => setShape(b.dataset.shape)))
pane.addBinding(P, 'text').on('change', ({ value }) => { input.value = value; setShape(textShape()) })
pane.addBinding(P, 'depth', { label: '3D depth', min: 0.2, max: 5 }).on('change', ({ last }) => last && P.shape === 'text3d' && morph(shapes.text3d()))
pane.addBinding(P, 'shape', { options: { text: 'text', 'text 3D': 'text3d', knot: 'knot', cube: 'cube', sphere: 'sphere' } }).on('change', ({ value, last }) => last !== false && morph(shapes[value]()))
const phys = pane.addFolder({ title: 'Physics' })
// sand: grains stay where thrown, then flow home on curving paths; old (bouncy): the original points; silk: points move together like cloth
phys.addBinding(P, 'feel', { options: { sand: 'sand', 'old (bouncy)': 'spring', silk: 'silk' } }).on('change', ({ value }) => {
  sand.fill(0)
  pane.refresh()
})
phys.addBinding(P, 'flow', { label: 'heal swirl', min: 0, max: 3 })
phys.addBinding(P, 'spring', { label: 'pull to shape', min: 4, max: 60 })
phys.addBinding(P, 'heal', { label: 'heal speed', min: 0.05, max: 2 })
phys.addBinding(P, 'damping', { min: 0.5, max: 10 })
phys.addBinding(P, 'force', { label: 'push force', min: 5, max: 120 })
phys.addBinding(P, 'radius', { label: 'mouse radius', min: 0.2, max: 3 })
phys.addBinding(P, 'handSize', { label: 'hand thickness', min: 0.3, max: 3 })
const look = pane.addFolder({ title: 'Look' })
look.addBinding(P, 'count', { label: 'points', min: 2000, max: 100000, step: 1000 }).on('change', ({ value, last }) => {
  if (!last) return // reallocate once the slider is released
  allocate(value)
  morph(shapes[P.shape]())
})
look.addBinding(P, 'size', { label: 'point size', min: 0.1, max: 3 }).on('change', ({ value }) => (uniforms.uSize.value = renderer.getPixelRatio() * value))
look.addBinding(P, 'cold', { label: 'colour' }).on('change', ({ value }) => uniforms.uCold.value.set(value))
look.addBinding(P, 'hot', { label: 'fast colour' }).on('change', ({ value }) => uniforms.uHot.value.set(value))
const cam = pane.addFolder({ title: 'Webcam' })
cam.addButton({ title: 'Use my hands' }).on('click', () => document.querySelector('#hand').click())
cam.addButton({ title: 'Webcam background on/off' }).on('click', () => document.querySelector('#bg').click())
// background look: CSS filters on the webcam video
const camFilter = () => (document.querySelector('#cam').style.filter = `brightness(${P.camBright}) saturate(${P.camSat}) contrast(${P.camContrast}) blur(${P.camBlur}px)`)
cam.addBinding(P, 'camBright', { label: 'brightness', min: 0, max: 1.5 }).on('change', camFilter)
cam.addBinding(P, 'camSat', { label: 'saturation', min: 0, max: 2 }).on('change', camFilter)
cam.addBinding(P, 'camContrast', { label: 'contrast', min: 0.3, max: 2 }).on('change', camFilter)
cam.addBinding(P, 'camBlur', { label: 'blur', min: 0, max: 20 }).on('change', camFilter)
camFilter()
morph(shapes.text())

// Orbit: drag to rotate, scroll to zoom. Screen and webcam points are cast through the camera onto the z = 0 plane,
// so the mouse and hands hit the points where you see them from any angle.
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.enablePan = false
let orbiting = false
controls.addEventListener('start', () => { orbiting = true; mouse.on = false })
controls.addEventListener('end', () => (orbiting = false))
const ray = new THREE.Raycaster(), hitP = new THREE.Vector3(), plane0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
function screenToWorld(sx, sy) {
  ray.setFromCamera({ x: (sx / innerWidth) * 2 - 1, y: -(sy / innerHeight) * 2 + 1 }, camera)
  return ray.ray.intersectPlane(plane0, hitP) ? [hitP.x, hitP.y] : null
}
const camFolder = pane.addFolder({ title: 'Camera', expanded: false })
camFolder.addBinding(P, 'autoRotate', { label: 'auto rotate' }).on('change', ({ value }) => (controls.autoRotate = value))
camFolder.addButton({ title: 'Reset view' }).on('click', () => { camera.position.set(0, 0, camDist()); controls.target.set(0, 0, 0) })
const camDist = () => (innerWidth < innerHeight ? 14 : 9)

// Colliders are capsules { ax, ay, bx, by, r, vx, vy, vz, z }: hit-tested in x/y, and a hit also drags the
// point towards the collider's depth z, so moving a hand towards or away from the screen moves the points with it.
const mouse = { x: 0, y: 0, vx: 0, vy: 0, on: false }
addEventListener('pointermove', (e) => {
  const q = orbiting ? null : screenToWorld(e.clientX, e.clientY)
  if (!q) { mouse.on = false; return }
  const [x, y] = q
  if (mouse.on) { mouse.vx = THREE.MathUtils.clamp((x - mouse.x) * 60, -25, 25); mouse.vy = THREE.MathUtils.clamp((y - mouse.y) * 60, -25, 25) } // capped so a flick throws, not explodes
  Object.assign(mouse, { x, y, on: true })
})
document.documentElement.addEventListener('pointerleave', () => (mouse.on = false))

// Webcam: one stream for hand tracking and the optional background, drawn behind the transparent canvas
let camPromise = null
const camVideo = document.querySelector('#cam')
const getCam = () => (camPromise ||= navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } }).then(async (stream) => {
  camVideo.srcObject = stream
  await camVideo.play()
  return camVideo
}))
// Camera pixel (normalised) -> world point on z = 0, matching the mirrored object-fit: cover background
function camToWorld(px, py) {
  const vw = camVideo.videoWidth || 16, vh = camVideo.videoHeight || 9
  const sc = Math.max(innerWidth / vw, innerHeight / vh)
  const sx = innerWidth / 2 + (0.5 - px) * vw * sc, sy = innerHeight / 2 + (py - 0.5) * vh * sc
  return screenToWorld(sx, sy)
}

// Hands: 21 joints each, turned into bones (fingers) and wide palm bones, so the whole hand is solid
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20]]
const PALM = [[0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17], [5, 17], [1, 5]]
const joints2 = [[], []] // per hand: [{ x, y, z, vx, vy, vz }]
const handState = [{ ref: 0 }, { ref: 0 }]
let handCaps = [] // capsules built from the latest landmarks
const jointGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(42 * 3).fill(999), 3))
const joints = new THREE.Points(jointGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.1, transparent: true, opacity: 0.55 }))
scene.add(joints)

const btn = document.querySelector('#hand'), bgBtn = document.querySelector('#bg'), msg = document.querySelector('#msg')
bgBtn.onclick = async () => {
  try {
    await getCam()
    document.body.classList.toggle('bg-on')
    bgBtn.textContent = document.body.classList.contains('bg-on') ? 'Hide webcam' : 'Webcam background'
  } catch { msg.textContent = 'Camera unavailable' }
}
btn.onclick = async () => {
  btn.disabled = true
  msg.textContent = 'Loading hand tracker…'
  try {
    const cdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
    const { FilesetResolver, HandLandmarker } = await import(/* webpackIgnore: true */ cdn + '/vision_bundle.mjs')
    const files = await FilesetResolver.forVisionTasks(cdn + '/wasm')
    const tracker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate: 'GPU' },
      runningMode: 'VIDEO', numHands: 2,
    })
    const cam = await getCam()
    btn.hidden = true
    msg.textContent = 'Use one or both hands: the whole hand pushes, move it closer or further to push in depth'
    let last = performance.now()
    const loop = () => {
      const now = performance.now(), dt = Math.max(8, now - last) / 1000
      last = now
      const hands = (tracker.detectForVideo(cam, now).landmarks || []).slice(0, 2)
      const arr = jointGeo.attributes.position.array
      arr.fill(999)
      const caps = []
      for (let hi = 0; hi < 2; hi++) {
        const lm = hands[hi], st = handState[hi], prev = joints2[hi]
        if (!lm) { joints2[hi] = []; st.ref = 0; continue }
        const pts = lm.map((p) => camToWorld(p.x, p.y))
        if (pts.some((q) => !q)) { joints2[hi] = []; continue } // camera edge-on to the plane
        const size = Math.hypot(pts[0][0] - pts[9][0], pts[0][1] - pts[9][1]) // wrist to middle knuckle, bigger = closer
        st.ref = st.ref ? st.ref + (size - st.ref) * 0.01 : size // slowly follows, so depth is relative to where you usually hold it
        const depth = THREE.MathUtils.clamp((size / st.ref - 1) * 6, -3, 3)
        const cur = pts.map(([x, y], i) => {
          const z = depth - lm[i].z * 10 // per-joint depth from MediaPipe (negative = towards the camera)
          const o = prev[i]
          const v = o ? [(x - o.x) / dt, (y - o.y) / dt, (z - o.z) / dt].map((q) => THREE.MathUtils.clamp(q, -40, 40)) : [0, 0, 0]
          arr.set([x, y, z], (hi * 21 + i) * 3)
          return { x, y, z, vx: v[0], vy: v[1], vz: v[2] }
        })
        joints2[hi] = cur
        const finger = size * 0.22 * (size / st.ref) * P.handSize, palm = size * 0.42 * (size / st.ref) * P.handSize // closer hand = thicker
        for (const [list, r] of [[BONES, finger], [PALM, palm]]) for (const [i, k] of list) {
          const A = cur[i], B = cur[k]
          caps.push({ ax: A.x, ay: A.y, bx: B.x, by: B.y, r, z: (A.z + B.z) / 2, vx: (A.vx + B.vx) / 2, vy: (A.vy + B.vy) / 2, vz: (A.vz + B.vz) / 2 })
        }
      }
      handCaps = caps
      jointGeo.attributes.position.needsUpdate = true
      requestAnimationFrame(loop)
    }
    loop()
  } catch (err) {
    console.error(err)
    btn.disabled = false
    msg.textContent = 'Camera unavailable, use the mouse'
  }
}

let mousePrev = null
let T = 0
function step(dt) {
  T += dt
  const isSand = P.feel === 'sand', isSilk = P.feel === 'silk'
  let cols = handCaps
  if (!cols.length && mouse.on) {
    const a = mousePrev || [mouse.x, mouse.y] // sweep from last step, so fast strokes stay continuous
    cols = [{ ax: a[0], ay: a[1], bx: mouse.x, by: mouse.y, r: P.radius * (P.feel === 'silk' ? 1.8 : 1), z: 0, vx: mouse.vx, vy: mouse.vy, vz: 0, flat: true }]
  }
  mousePrev = mouse.on && !handCaps.length ? [mouse.x, mouse.y] : null
  // per capsule: segment vector and a bounding box to skip far points quickly
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const c of cols) {
    c.dx = c.bx - c.ax; c.dy = c.by - c.ay; c.bb = c.dx * c.dx + c.dy * c.dy
    minX = Math.min(minX, c.ax - c.r, c.bx - c.r); maxX = Math.max(maxX, c.ax + c.r, c.bx + c.r)
    minY = Math.min(minY, c.ay - c.r, c.by - c.r); maxY = Math.max(maxY, c.ay + c.r, c.by + c.r)
  }
  const damp = Math.exp(-P.damping * dt)
  for (let i = 0; i < N; i++) {
    const j = i * 3
    wake[i] = Math.min(1, wake[i] + dt * 0.9)
    sand[i] = Math.max(0, sand[i] - dt * P.heal)
    const sp = speed[i], g = sand[i]
    // sand: a hit grain slides to a stop on friction, rests, then flows home slowly (pull grows as g fades), no bounce
    const k = (wake[i] > 0 ? 6 + wake[i] * P.spring : 0) * (1 - g * (0.85 + 0.15 * Math.min(1, sp)))
    const hx = tgt[j] - pos[j], hy = tgt[j + 1] - pos[j + 1]
    let vx = vel[j] + hx * k * dt
    let vy = vel[j + 1] + hy * k * dt
    let vz = vel[j + 2] + (tgt[j + 2] - pos[j + 2]) * k * dt
    if (g > 0 && g < 0.85 && P.flow) {
      // healing: a slow flow field bends each grain's way home, so it streams back like a scatter played in reverse
      const a = Math.sin(pos[j] * 0.8 + T * 0.6) * 2.2 + Math.cos(pos[j + 1] * 1.1 - T * 0.4) * 2.2 + rnd[i]
      const pull = Math.min(1.5, Math.hypot(hx, hy)) * P.flow * g * 5 * dt
      vx += Math.cos(a) * pull; vy += Math.sin(a) * pull
    }
    if (wake[i] > 0 && wake[i] < 0.4) { vx += Math.sin(rnd[i] * 40) * dt * 6; vy += Math.cos(rnd[i] * 31) * dt * 6 } // swirl out
    const px = pos[j], py = pos[j + 1]
    if (px > minX && px < maxX && py > minY && py < maxY) for (const c of cols) {
      const pax = px - c.ax, pay = py - c.ay
      const h = c.bb > 1e-8 ? Math.min(1, Math.max(0, (pax * c.dx + pay * c.dy) / c.bb)) : 0
      const dx = pax - c.dx * h, dy = pay - c.dy * h, d2 = dx * dx + dy * dy
      if (d2 < c.r * c.r) {
        const d = Math.sqrt(d2) + 1e-4
        let push = 1 - d / c.r, shove = 1
        if (isSilk) {
          // silk: points take on the cursor's motion smoothly (soft wide falloff), so the shape stretches and folds like cloth
          const w = push * push * (3 - 2 * push)
          vx += (c.vx - vx) * w * 0.35 + (dx / d) * w * 6 * dt
          vy += (c.vy - vy) * w * 0.35 + (dy / d) * w * 6 * dt
          vz += (c.flat ? Math.hypot(c.vx, c.vy) * 0.05 : (c.z - pos[j + 2]) * 4 * dt) * w
          continue
        }
        if (isSand) {
          push *= 0.4 + 1.2 * rnd[i] // each grain takes its own share
          shove = Math.min(1, Math.hypot(c.vx, c.vy) / 3) // only a moving hand or cursor digs, a resting one leaves no hole
          if (shove > 0.05) sand[i] = 1
        }
        vx += (dx / d) * push * P.force * shove * dt + c.vx * push * 0.25
        vy += (dy / d) * push * P.force * shove * dt + c.vy * push * 0.25
        vz += c.flat ? (rnd[i] - 0.5) * push * 30 * dt : ((c.z - pos[j + 2]) * 6 * dt + c.vz * 0.25) * push
      }
    }
    const f = g > 0 ? damp * Math.exp(-g * 7 * dt) : damp
    vx *= f; vy *= f; vz *= f
    vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz
    pos[j] += vx * dt; pos[j + 1] += vy * dt; pos[j + 2] += vz * dt
    speed[i] = Math.sqrt(vx * vx + vy * vy + vz * vz)
  }
  mouse.vx *= 0.8; mouse.vy *= 0.8
  geo.attributes.position.needsUpdate = geo.attributes.aSpeed.needsUpdate = true
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.position.setLength(camDist()) // keeps the orbit angle
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})
dispatchEvent(new Event('resize'))

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  step(Math.min(clock.getDelta(), 1 / 30))
  controls.update()
  renderer.render(scene, camera)
})
