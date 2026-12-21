import './styles.css'
import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'

// Every point has mass: a spring pulls it to its spot in the current shape (text, knot, cube, sphere),
// and colliders shove it with their own speed, so a fast swipe throws points and a slow hand parts them.
// Colliders are the mouse, or the 21 joints of your real hand from the webcam (MediaPipe Hand Landmarker).
const N = 20000

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100)
camera.position.z = 9
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), tgt = new Float32Array(N * 3)
const speed = new Float32Array(N), rnd = new Float32Array(N), wake = new Float32Array(N)
for (let i = 0; i < N; i++) {
  rnd[i] = Math.random()
  for (let a = 0; a < 3; a++) pos[i * 3 + a] = (Math.random() - 0.5) * 16
}
const geo = new THREE.BufferGeometry()
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1).setUsage(THREE.DynamicDrawUsage))
geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1))

const uniforms = { uSize: { value: renderer.getPixelRatio() } }
const points = new THREE.Points(geo, new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    uniform float uSize;
    attribute float aSpeed, aRnd;
    varying float vHeat;
    void main() {
      vHeat = clamp(aSpeed * 0.12, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = uSize * (2.0 + aRnd * 2.0 + vHeat * 2.0) * (8.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    varying float vHeat;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      vec3 c = mix(vec3(0.35, 0.75, 1.0), vec3(1.0, 0.5, 0.25), vHeat);
      gl_FragColor = vec4(c, smoothstep(0.5, 0.1, d) * (0.75 + vHeat * 0.25));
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
function text(str) {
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
    out.set([(hits[j] + Math.random() * 2 - W / 2) * k, -(hits[j + 1] + Math.random() * 2 - H / 2) * k, (Math.random() - 0.5) * 0.3], i * 3)
  }
  return out
}
function morph(target) {
  tgt.set(target)
  for (let i = 0; i < N; i++) wake[i] = -rnd[i] * 0.8 // staggered take-off
}

const input = document.querySelector('#txt')
const shapes = {
  text: () => text(input.value || 'SHADER'), sphere,
  knot: () => fromMesh(new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.32, 200, 32)), 7),
  cube: () => fromMesh(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 6),
}
input.addEventListener('input', () => morph(shapes.text()))
document.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => morph(shapes[b.dataset.shape]())))
morph(shapes.text())

// World size of the z = 0 plane, to map screen and webcam coordinates onto it
const plane = () => { const h = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z; return [h * camera.aspect, h] }

// Colliders: { x, y, vx, vy, r }
const mouse = { x: 0, y: 0, vx: 0, vy: 0, r: 0.9, on: false }
addEventListener('pointermove', (e) => {
  const [w, h] = plane()
  const x = (e.clientX / innerWidth - 0.5) * w, y = -(e.clientY / innerHeight - 0.5) * h
  if (mouse.on) { mouse.vx = THREE.MathUtils.clamp((x - mouse.x) * 60, -25, 25); mouse.vy = THREE.MathUtils.clamp((y - mouse.y) * 60, -25, 25) } // capped so a flick throws, not explodes
  Object.assign(mouse, { x, y, on: true })
})
document.documentElement.addEventListener('pointerleave', () => (mouse.on = false))

// two hands x 21 joints; fingertips hit a little wider
const hand = [...Array(42)].map((_, i) => ({ x: 0, y: 0, vx: 0, vy: 0, r: [4, 8, 12, 16, 20].includes(i % 21) ? 0.45 : 0.32 }))
let live = []
let handSeen = false
const jointGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(42 * 3), 3))
const joints = new THREE.Points(jointGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.6 }))
joints.visible = false
scene.add(joints)

const btn = document.querySelector('#hand'), msg = document.querySelector('#msg')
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
    const cam = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
    cam.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } })
    await cam.play()
    btn.hidden = true
    msg.textContent = 'Show one or both hands to the camera and push the points'
    let last = performance.now()
    const loop = () => {
      const now = performance.now(), dt = Math.max(1, now - last) / 1000
      last = now
      const hands = tracker.detectForVideo(cam, now).landmarks || []
      handSeen = hands.length > 0
      joints.visible = handSeen
      live = []
      if (handSeen) {
        const [w, h] = plane(), arr = jointGeo.attributes.position.array
        arr.fill(999) // hide joints of a hand that is gone
        hands.slice(0, 2).forEach((lm, hi) => lm.forEach((p, i) => {
          const x = (0.5 - p.x) * w * 1.15, y = (0.5 - p.y) * h * 1.15 // mirrored, slightly past the edges
          const c = hand[hi * 21 + i]
          // a hand that just appeared has no speed yet
          if (c.fresh === false) { c.vx = THREE.MathUtils.clamp((x - c.x) / dt, -40, 40); c.vy = THREE.MathUtils.clamp((y - c.y) / dt, -40, 40) } else { c.vx = c.vy = 0 }
          c.x = x; c.y = y; c.fresh = false
          arr.set([x, y, 0], (hi * 21 + i) * 3)
          live.push(c)
        }))
        for (let hi = hands.length; hi < 2; hi++) for (let i = 0; i < 21; i++) hand[hi * 21 + i].fresh = true
        jointGeo.attributes.position.needsUpdate = true
      } else hand.forEach((c) => (c.fresh = true))
      requestAnimationFrame(loop)
    }
    loop()
  } catch (err) {
    console.error(err)
    btn.disabled = false
    msg.textContent = 'Camera unavailable, use the mouse'
  }
}

function step(dt) {
  const cols = handSeen ? live : mouse.on ? [mouse] : []
  const damp = Math.exp(-3.2 * dt)
  for (const c of cols) {
    c.ax = c.fx ?? c.x; c.ay = c.fy ?? c.y
    c.bx = c.x - c.ax; c.by = c.y - c.ay; c.bb = c.bx * c.bx + c.by * c.by
  }
  for (let i = 0; i < N; i++) {
    const j = i * 3
    wake[i] = Math.min(1, wake[i] + dt * 0.9)
    const k = wake[i] > 0 ? 6 + wake[i] * 22 : 0 // spring strength ramps up after take-off
    let vx = vel[j] + (tgt[j] - pos[j]) * k * dt
    let vy = vel[j + 1] + (tgt[j + 1] - pos[j + 1]) * k * dt
    let vz = vel[j + 2] + (tgt[j + 2] - pos[j + 2]) * k * dt
    if (wake[i] > 0 && wake[i] < 0.4) { vx += Math.sin(rnd[i] * 40) * dt * 6; vy += Math.cos(rnd[i] * 31) * dt * 6 } // swirl out
    for (const c of cols) {
      // distance to the segment the collider swept since last step, so fast strokes stay continuous
      const pax = pos[j] - c.ax, pay = pos[j + 1] - c.ay
      const h = c.bb > 1e-8 ? Math.min(1, Math.max(0, (pax * c.bx + pay * c.by) / c.bb)) : 0
      const dx = pax - c.bx * h, dy = pay - c.by * h, d2 = dx * dx + dy * dy
      if (d2 < c.r * c.r) {
        const d = Math.sqrt(d2) + 1e-4, push = 1 - d / c.r
        vx += (dx / d) * push * 40 * dt + c.vx * push * 0.25
        vy += (dy / d) * push * 40 * dt + c.vy * push * 0.25
        vz += (rnd[i] - 0.5) * push * 30 * dt
      }
    }
    vx *= damp; vy *= damp; vz *= damp
    vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz
    pos[j] += vx * dt; pos[j + 1] += vy * dt; pos[j + 2] += vz * dt
    speed[i] = Math.sqrt(vx * vx + vy * vy + vz * vz)
  }
  for (const c of [mouse, ...hand]) if (cols.includes(c)) { c.fx = c.x; c.fy = c.y } else c.fx = c.fy = undefined
  mouse.vx *= 0.8; mouse.vy *= 0.8
  geo.attributes.position.needsUpdate = geo.attributes.aSpeed.needsUpdate = true
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.position.z = innerWidth < innerHeight ? 14 : 9
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})
dispatchEvent(new Event('resize'))

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  step(Math.min(clock.getDelta(), 1 / 30))
  renderer.render(scene, camera)
})
