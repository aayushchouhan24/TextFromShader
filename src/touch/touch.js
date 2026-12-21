// Shared touch engine (identical copy in ParticleVideo and TextFromShader: src/touch).
// Mouse and webcam hands push a spring field simulated on the GPU; each particle reads the field
// (see displace.glsl), so both projects move the same way. Three styles, each with its own controls:
//   sand:  grains stay where thrown, then flow home on curved paths; only a moving hand digs
//   old:   the original bouncy scatter
//   silk:  the picture moves as one stretchy sheet
import * as THREE from 'three'
import fieldShader from './field.glsl'

export { default as displaceChunk } from './displace.glsl'

const MAX_COL = 60
const STYLES = {
  sand: { radius: 0.06, force: 1, heal: 2.5, friction: 9, swirl: 1 },
  old: { radius: 0.08, force: 1, spring: 26, damping: 4, scatter: 1 },
  silk: { radius: 0.12, force: 1, spring: 14, damping: 2.2, stretch: 1 },
}
// Hands: 21 joints each become finger bones and wide palm bones, so the whole hand is solid
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20]]
const PALM = [[0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17], [5, 17], [1, 5]]

/**
 * renderer: THREE.WebGLRenderer; folder: a Tweakpane folder for the controls
 * toUv(ndcX, ndcY): field uv [0..1] for a screen point, or null; aspect(): field width / height
 * onCamBg(on): called when the webcam background is turned on or off
 */
export function createTouch({ renderer, folder, toUv, aspect, onCamBg = () => {} }) {
  const s = { style: 'sand', mouse: true, hands: false, camBg: false, ...structuredClone(STYLES) }
  const u = (value) => ({ value })
  const uniforms = { uField: u(null), uFieldZ: u(null), uSilk: u(0), uGrain: u(1), uScatter: u(1) }

  // Field: 256² ping-pong targets, xy pass and depth pass
  const rt = () => new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  let fA = rt(), fB = rt(), zA = rt(), zB = rt()
  const vecs = (V) => [...Array(MAX_COL)].map(() => new V())
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPrev: u(null), uMax: u(0.3), uDt: u(0), uAspect: u(1), uPush: u(0), uDrag: u(0), uSpring: u(0), uDamp: u(0),
      uHold: u(0.04), uEdge: u(0.75), uDig: u(1), uFlow: u(0), uTime: u(0),
      uCount: u(0), uZ: u(0), uFrom: u(vecs(THREE.Vector2)), uCol: u(vecs(THREE.Vector4)), uExt: u(vecs(THREE.Vector4)),
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: fieldShader,
  })
  const fScene = new THREE.Scene(), fCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  fScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat))
  const prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha()
  renderer.setClearColor(0, 0)
  for (const t of [fA, fB, zA, zB]) { renderer.setRenderTarget(t); renderer.clear() }
  renderer.setRenderTarget(null)
  renderer.setClearColor(prevColor, prevAlpha)

  // Mouse
  let pointer = null, lastMove = 0
  const mouse = { on: false, x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0 }
  const el = renderer.domElement
  el.addEventListener('pointermove', (e) => { pointer = [(e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1]; lastMove = performance.now() })
  el.addEventListener('pointerleave', () => (pointer = null))

  // Webcam: one stream for hands and the optional background (mirrored, cover, between page and canvas)
  const cam = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
  cam.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1);filter:brightness(.45) saturate(.8);z-index:0;display:none'
  document.body.prepend(cam)
  el.style.position = 'relative'; el.style.zIndex = 1
  document.head.append(Object.assign(document.createElement('style'), { textContent: '.tp-dfwv{z-index:3}' }))
  let camP = null
  const getCam = () => (camP ||= navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } }).then(async (st) => { cam.srcObject = st; await cam.play(); return cam }))
  async function toggleCamBg() {
    try { await getCam() } catch { alert('Camera unavailable.'); return }
    s.camBg = !s.camBg
    cam.style.display = s.camBg ? 'block' : 'none'
    onCamBg(s.camBg)
  }
  const camToNdc = (px, py) => {
    const vw = cam.videoWidth || 16, vh = cam.videoHeight || 9, sc = Math.max(innerWidth / vw, innerHeight / vh)
    const sx = innerWidth / 2 + (0.5 - px) * vw * sc, sy = innerHeight / 2 + (py - 0.5) * vh * sc
    return [(sx / innerWidth) * 2 - 1, -(sy / innerHeight) * 2 + 1]
  }

  // Hands: depth from MediaPipe's per-joint z plus apparent size (closer = bigger, hits harder and wider)
  const hs = [{ ref: 0, prev: null, t: 0 }, { ref: 0, prev: null, t: 0 }]
  let handCaps = []
  async function startHands() {
    if (s.hands) return
    s.hands = true
    try {
      const cdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
      const { FilesetResolver, HandLandmarker } = await import(/* webpackIgnore: true */ cdn + '/vision_bundle.mjs')
      const files = await FilesetResolver.forVisionTasks(cdn + '/wasm')
      const tracker = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO', numHands: 2,
      })
      await getCam()
      const loop = () => {
        const now = performance.now(), res = (tracker.detectForVideo(cam, now).landmarks || []).slice(0, 2), asp = aspect(), caps = []
        for (let hi = 0; hi < 2; hi++) {
          const lm = res[hi], st = hs[hi]
          if (!lm) { st.prev = null; st.ref = 0; continue }
          const uvs = lm.map((p) => toUv(...camToNdc(p.x, p.y)))
          if (uvs.some((q) => !q)) continue
          const size = Math.hypot((uvs[0][0] - uvs[9][0]) * asp, uvs[0][1] - uvs[9][1]) // wrist to middle knuckle
          st.ref = st.ref ? st.ref + (size - st.ref) * 0.01 : size // follows slowly: depth is relative to your usual distance
          const near = THREE.MathUtils.clamp(size / st.ref, 0.6, 1.8), depth = (near - 1) * 0.25
          const dt = st.prev ? Math.max(0.008, (now - st.t) / 1000) : 1
          const cl = (q, m) => THREE.MathUtils.clamp(q, -m, m)
          const cur = uvs.map(([x, y], i) => {
            const z = depth - lm[i].z * size * 1.5, o = st.prev?.[i]
            return { x, y, z, vx: o ? cl((x - o.x) / dt, 6) : 0, vy: o ? cl((y - o.y) / dt, 6) : 0, vz: o ? cl((z - o.z) / dt, 3) : 0 }
          })
          st.prev = cur; st.t = now
          for (const [list, k] of [[BONES, 0.22], [PALM, 0.42]]) for (const [i, j] of list) {
            const A = cur[i], B = cur[j]
            caps.push({ ax: A.x, ay: A.y, bx: B.x, by: B.y, vx: (A.vx + B.vx) / 2, vy: (A.vy + B.vy) / 2, r: size * k * near, z: (A.z + B.z) / 2, vz: (A.vz + B.vz) / 2 })
          }
        }
        handCaps = caps
        requestAnimationFrame(loop)
      }
      loop()
    } catch (err) {
      console.error(err)
      s.hands = false
      alert('Camera unavailable: use the mouse.')
    }
  }

  // Controls: shared buttons, the style picker, then only the active style's own sliders
  if (folder) {
    folder.addButton({ title: 'Use my hands (webcam)' }).on('click', startHands)
    folder.addButton({ title: 'Webcam background on/off' }).on('click', toggleCamBg)
    folder.addBinding(s, 'mouse', { label: 'mouse pushes' })
    const sub = {}
    folder.addBinding(s, 'style', { options: { sand: 'sand', old: 'old', silk: 'silk' } }).on('change', ({ value }) => {
      for (const k in sub) sub[k].hidden = k !== value
    })
    const add = (f, o, k, opts) => f.addBinding(o, k, opts)
    sub.sand = folder.addFolder({ title: 'sand' })
    add(sub.sand, s.sand, 'radius', { min: 0.02, max: 0.3 }); add(sub.sand, s.sand, 'force', { min: 0, max: 3 })
    add(sub.sand, s.sand, 'heal', { label: 'heal speed', min: 0.3, max: 12 }); add(sub.sand, s.sand, 'friction', { min: 2, max: 16 })
    add(sub.sand, s.sand, 'swirl', { label: 'heal swirl', min: 0, max: 3 })
    sub.old = folder.addFolder({ title: 'old', hidden: true })
    add(sub.old, s.old, 'radius', { min: 0.02, max: 0.3 }); add(sub.old, s.old, 'force', { min: 0, max: 3 })
    add(sub.old, s.old, 'spring', { label: 'spring back', min: 4, max: 60 }); add(sub.old, s.old, 'damping', { min: 0.5, max: 10 })
    add(sub.old, s.old, 'scatter', { min: 0, max: 3 })
    sub.silk = folder.addFolder({ title: 'silk', hidden: true })
    add(sub.silk, s.silk, 'radius', { min: 0.02, max: 0.4 }); add(sub.silk, s.silk, 'force', { min: 0, max: 3 })
    add(sub.silk, s.silk, 'spring', { label: 'spring back', min: 2, max: 40 }); add(sub.silk, s.silk, 'damping', { min: 0.5, max: 8 })
    add(sub.silk, s.silk, 'stretch', { min: 0.2, max: 3 })
  }

  function step(dt, active = true) {
    const U = mat.uniforms, st = s[s.style], sand = s.style === 'sand', silk = s.style === 'silk'
    const caps = handCaps.slice(0, MAX_COL)
    if (!caps.length && s.mouse && pointer && active) {
      const uv = toUv(pointer[0], pointer[1])
      if (uv) {
        // sweep from last frame's position, so fast strokes stay one smooth line
        if (mouse.on) { mouse.vx = THREE.MathUtils.clamp((uv[0] - mouse.x) / dt, -6, 6); mouse.vy = THREE.MathUtils.clamp((uv[1] - mouse.y) / dt, -6, 6) } else mouse.vx = mouse.vy = 0
        mouse.px = mouse.on ? mouse.x : uv[0]; mouse.py = mouse.on ? mouse.y : uv[1]
        mouse.x = uv[0]; mouse.y = uv[1]; mouse.on = true
        if (performance.now() - lastMove > 60) mouse.vx = mouse.vy = 0 // resting cursor
        caps.push({ ax: mouse.px, ay: mouse.py, bx: mouse.x, by: mouse.y, vx: mouse.vx, vy: mouse.vy, r: st.radius, z: 0, vz: 0 })
      } else mouse.on = false
    } else mouse.on = false
    caps.forEach((c, i) => {
      const r = handCaps.length ? c.r * st.radius / 0.08 : c.r // hand thickness follows the style's radius
      U.uFrom.value[i].set(c.ax, c.ay); U.uCol.value[i].set(c.bx, c.by, c.vx, c.vy); U.uExt.value[i].set(r, c.z, c.vz, 0)
    })
    U.uCount.value = caps.length
    U.uDt.value = dt
    U.uTime.value += dt
    U.uAspect.value = aspect()
    U.uPush.value = st.force * (silk ? 1.2 : 2.2)
    U.uDrag.value = st.force * (silk ? 14 : 5)
    U.uMax.value = silk ? 0.6 * st.stretch : sand ? 0.3 : 0.22
    U.uSpring.value = sand ? st.heal : st.spring
    U.uDamp.value = sand ? st.friction : st.damping
    U.uHold.value = sand ? 0.04 : 1e3
    U.uEdge.value = sand ? 0.75 : 0
    U.uDig.value = sand ? 1 : 0
    U.uFlow.value = sand ? st.swirl * 6 : 0
    uniforms.uSilk.value = silk ? 1 : 0
    uniforms.uGrain.value = sand ? 1 : 0
    uniforms.uScatter.value = s.style === 'old' ? st.scatter : 1
    const pc = renderer.getClearColor(new THREE.Color()), pa = renderer.getClearAlpha()
    renderer.setClearColor(0, 0)
    U.uZ.value = 0; U.uPrev.value = fA.texture
    renderer.setRenderTarget(fB); renderer.render(fScene, fCam);
    [fA, fB] = [fB, fA]
    U.uZ.value = 1; U.uPrev.value = zA.texture
    renderer.setRenderTarget(zB); renderer.render(fScene, fCam);
    [zA, zB] = [zB, zA]
    renderer.setRenderTarget(null)
    renderer.setClearColor(pc, pa)
    uniforms.uField.value = fA.texture
    uniforms.uFieldZ.value = zA.texture
  }

  return { uniforms, step, startHands, toggleCamBg, state: s }
}
