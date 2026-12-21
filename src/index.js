import './styles.css'
import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'

// Particles live on the GPU: each point carries a "from" and a "to" position and the
// vertex shader flies it between them. Shapes are a torus knot, a cube, a sphere, and any text you type.
const N = 24000

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100)
camera.position.z = 9
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

const geo = new THREE.BufferGeometry()
const from = new Float32Array(N * 3), to = new Float32Array(N * 3), rnd = new Float32Array(N)
for (let i = 0; i < N; i++) rnd[i] = Math.random()
geo.setAttribute('position', new THREE.BufferAttribute(to, 3))
geo.setAttribute('aFrom', new THREE.BufferAttribute(from, 3))
geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1))

const uniforms = { uP: { value: 1 }, uTime: { value: 0 }, uMouse: { value: new THREE.Vector3(99, 99, 0) }, uSize: { value: renderer.getPixelRatio() } }
const mat = new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    uniform float uP, uTime, uSize; uniform vec3 uMouse;
    attribute vec3 aFrom; attribute float aRnd;
    varying float vMix;
    void main() {
      float t = smoothstep(aRnd * 0.45, aRnd * 0.45 + 0.55, uP);
      vec3 p = mix(aFrom, position, t);
      // swirl out mid-flight
      float fly = sin(t * 3.14159);
      p += fly * vec3(sin(aRnd * 40.0 + uTime), cos(aRnd * 31.0 + uTime), sin(aRnd * 17.0)) * 1.6;
      p += 0.03 * vec3(sin(uTime * 2.0 + aRnd * 60.0), cos(uTime * 1.7 + aRnd * 50.0), 0.0);
      // push away from the cursor
      vec3 d = p - uMouse; float r = length(d.xy);
      p.xy += normalize(d.xy + 1e-4) * smoothstep(1.2, 0.0, r) * 0.6;
      vMix = fly;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = uSize * (2.0 + aRnd * 2.0) * (8.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    varying float vMix;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      vec3 c = mix(vec3(0.35, 0.75, 1.0), vec3(1.0, 0.45, 0.8), vMix);
      gl_FragColor = vec4(c, smoothstep(0.5, 0.1, d) * 0.85);
    }`,
})
const points = new THREE.Points(geo, mat)
scene.add(points)

// Shape samplers: each returns N positions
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
  const out = new Float32Array(N * 3), k = 9 / W
  if (!hits.length) return sphere()
  for (let i = 0; i < N; i++) {
    const j = (Math.random() * hits.length / 2 | 0) * 2
    out.set([(hits[j] + Math.random() * 2 - W / 2) * k, -(hits[j + 1] + Math.random() * 2 - H / 2) * k, (Math.random() - 0.5) * 0.3], i * 3)
  }
  return out
}

function morph(target) {
  // freeze where the points are now as the new start
  const p = uniforms.uP.value
  for (let i = 0; i < N; i++) {
    const t = THREE.MathUtils.smoothstep(p, rnd[i] * 0.45, rnd[i] * 0.45 + 0.55)
    for (let a = 0; a < 3; a++) from[i * 3 + a] += (to[i * 3 + a] - from[i * 3 + a]) * t
  }
  to.set(target)
  geo.attributes.position.needsUpdate = geo.attributes.aFrom.needsUpdate = true
  uniforms.uP.value = 0
}

// UI: type to spell, or pick a shape
const input = document.querySelector('#txt')
const shapes = {
  text: () => text(input.value || 'SHADER'), sphere,
  knot: () => fromMesh(new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.32, 200, 32)), 7),
  cube: () => fromMesh(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 6),
}
input.addEventListener('input', () => morph(shapes.text()))
document.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => morph(shapes[b.dataset.shape]())))


from.set(sphere())
morph(shapes.text())

addEventListener('pointermove', (e) => {
  const v = new THREE.Vector3(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize()
  uniforms.uMouse.value.copy(camera.position).addScaledVector(v, -camera.position.z / v.z)
})
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.position.z = innerWidth < innerHeight ? 14 : 9
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})
dispatchEvent(new Event('resize'))

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta()
  uniforms.uTime.value += dt
  uniforms.uP.value = Math.min(1, uniforms.uP.value + dt * 0.45)
  points.rotation.y = Math.sin(uniforms.uTime.value * 0.3) * 0.25
  renderer.render(scene, camera)
})
