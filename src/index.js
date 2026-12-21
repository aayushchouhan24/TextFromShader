import './styles.css'
import * as THREE from 'three'
import { Pane } from 'tweakpane'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'
import { createTouch, displaceChunk } from './touch/touch.js'

// Points morph between shapes (text, knot, cube, sphere) on a spring. Mouse and webcam hands push them through
// the shared touch engine (src/touch, same code as Particle Video), so both projects move the same way.
const N = 20000
const P = { text: 'SHADER', shape: 'text', size: 1, cold: '#59bfff', hot: '#ff8040' }

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100)
camera.position.z = 9
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), tgt = new Float32Array(N * 3)
const speed = new Float32Array(N), rnd = new Float32Array(N), wake = new Float32Array(N)
const random = new Float32Array(N * 3).map(() => Math.random() * 3)
for (let i = 0; i < N; i++) {
  rnd[i] = Math.random()
  for (let a = 0; a < 3; a++) pos[i * 3 + a] = (Math.random() - 0.5) * 16
}
const geo = new THREE.BufferGeometry()
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1).setUsage(THREE.DynamicDrawUsage))
geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1))
geo.setAttribute('random', new THREE.BufferAttribute(random, 3))

// World size of the z = 0 plane, which the touch field covers (the whole screen)
const plane = () => { const h = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z; return [h * camera.aspect, h] }

const uniforms = {
  uSize: { value: renderer.getPixelRatio() }, uCold: { value: new THREE.Color(P.cold) }, uHot: { value: new THREE.Color(P.hot) },
  uPlane: { value: new THREE.Vector2(1, 1) },
}
const points = new THREE.Points(geo, new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: displaceChunk + /* glsl */ `
    uniform float uSize;
    uniform vec2 uPlane;
    attribute float aSpeed, aRnd;
    attribute vec3 random;
    varying float vHeat;
    void main() {
      vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vec3 o = touchOffset(c.xy / c.w * 0.5 + 0.5, uPlane, random); // where this point sits on screen = its spot on the field
      vHeat = clamp(aSpeed * 0.12 + length(o) * 0.8, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(position + o, 1.0);
      gl_PointSize = uSize * (2.0 + aRnd * 2.0 + vHeat * 2.0) * (8.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uCold, uHot;
    varying float vHeat;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      vec3 c = mix(uCold, uHot, vHeat);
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

const input = document.querySelector('#txt'), msg = document.querySelector('#msg')
const shapes = {
  text: () => text(input.value || 'SHADER'), sphere,
  knot: () => fromMesh(new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.32, 200, 32)), 7),
  cube: () => fromMesh(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 6),
}

// Controls
const pane = new Pane({ title: 'Text From Shader' })
const setShape = (name) => { P.shape = name; pane.refresh(); morph(shapes[name]()) }
pane.addBinding(P, 'text').on('change', ({ value }) => { input.value = value; setShape('text') })
pane.addBinding(P, 'shape', { options: { text: 'text', knot: 'knot', cube: 'cube', sphere: 'sphere' } }).on('change', ({ value }) => morph(shapes[value]()))
const touchFolder = pane.addFolder({ title: 'Mouse & hands' })
const look = pane.addFolder({ title: 'Look', expanded: false })
look.addBinding(P, 'size', { label: 'point size', min: 0.3, max: 3 }).on('change', ({ value }) => (uniforms.uSize.value = renderer.getPixelRatio() * value))
look.addBinding(P, 'cold', { label: 'colour' }).on('change', ({ value }) => uniforms.uCold.value.set(value))
look.addBinding(P, 'hot', { label: 'fast colour' }).on('change', ({ value }) => uniforms.uHot.value.set(value))

const touch = createTouch({ renderer, folder: touchFolder, toUv: (x, y) => [x * 0.5 + 0.5, y * 0.5 + 0.5], aspect: () => innerWidth / innerHeight })
Object.assign(uniforms, touch.uniforms)

input.addEventListener('input', () => { P.text = input.value; setShape('text') })
document.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => setShape(b.dataset.shape)))
const handBtn = document.querySelector('#hand')
handBtn.onclick = async () => {
  handBtn.disabled = true
  msg.textContent = 'Loading hand tracker…'
  await touch.startHands()
  handBtn.disabled = touch.state.hands
  msg.textContent = touch.state.hands ? 'Use one or both hands: the whole hand pushes, move it closer or further to push in depth' : 'Camera unavailable, use the mouse'
}
document.querySelector('#bg').onclick = () => touch.toggleCamBg()
morph(shapes.text())

// Morph spring: each point flies to its spot in the current shape
function step(dt) {
  const damp = Math.exp(-3.2 * dt)
  for (let i = 0; i < N; i++) {
    const j = i * 3
    wake[i] = Math.min(1, wake[i] + dt * 0.9)
    const k = wake[i] > 0 ? 6 + wake[i] * 22 : 0 // spring strength ramps up after take-off
    let vx = vel[j] + (tgt[j] - pos[j]) * k * dt
    let vy = vel[j + 1] + (tgt[j + 1] - pos[j + 1]) * k * dt
    let vz = vel[j + 2] + (tgt[j + 2] - pos[j + 2]) * k * dt
    if (wake[i] > 0 && wake[i] < 0.4) { vx += Math.sin(rnd[i] * 40) * dt * 6; vy += Math.cos(rnd[i] * 31) * dt * 6 } // swirl out
    vx *= damp; vy *= damp; vz *= damp
    vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz
    pos[j] += vx * dt; pos[j + 1] += vy * dt; pos[j + 2] += vz * dt
    speed[i] = Math.sqrt(vx * vx + vy * vy + vz * vz)
  }
  geo.attributes.position.needsUpdate = geo.attributes.aSpeed.needsUpdate = true
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.position.z = innerWidth < innerHeight ? 14 : 9
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  uniforms.uPlane.value.set(...plane())
})
dispatchEvent(new Event('resize'))

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 1 / 30)
  step(dt)
  touch.step(dt)
  renderer.render(scene, camera)
})
