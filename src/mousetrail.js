import './styles.css'
import * as THREE from 'three'
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js"


let renderer, scene, camera
let spheresIndex = 0, sphereMesh
let clock, toggle = 0
let count = 10
const pointer = new THREE.Vector2()

new RGBELoader().load('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/st_peters_square_night_4k.hdr', (texture) => {
  texture.mapping = THREE.EquirectangularReflectionMapping
  scene.environment = texture
  scene.background = texture
  scene.visible = true
  clock.start()
})


init()
animate()

function init() {
  scene = new THREE.Scene()
  clock = new THREE.Clock()

  camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 1000)
  camera.position.z = 6

  const sphereGeometry = new THREE.BoxGeometry(.5, .5, .5)
  const sphereMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x00ff00,
    roughness: .7,
    ior: 1.2,
    transmission: 1,
    thickness:1

  })

  sphereMesh = new THREE.InstancedMesh(sphereGeometry, sphereMaterial, count)
  console.log(sphereMesh.material.transmission)
  console.log(sphereMesh.material)
  scene.add(sphereMesh)

  renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(window.devicePixelRatio)
  renderer.setSize(window.innerWidth, window.innerHeight)
  document.body.appendChild(renderer.domElement)

  window.addEventListener('resize', onWindowResize)
  document.addEventListener('mousemove', onPointerMove)
}

function onPointerMove(event) {
  var posX = (event.clientX / window.innerWidth) * 2 - 1
  var posY = -(event.clientY / window.innerHeight) * 2 + 1
  var vector = new THREE.Vector3(posX, posY, .5)
  vector.unproject(camera)
  var dir = vector.sub(camera.position).normalize()
  var distance = -camera.position.z / dir.z
  var pos = camera.position.clone().add(dir.multiplyScalar(distance))
  pointer.x = pos.x
  pointer.y = pos.y
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
}

function animate() {
  requestAnimationFrame(animate)
  render()
}

function render() {

  const matrix0 = new THREE.Matrix4()
  const matrix1 = new THREE.Matrix4()
  var position0 = new THREE.Vector3()
  var position1 = new THREE.Vector3()

  sphereMesh.getMatrixAt(0, matrix0)
  position0.setFromMatrixPosition(matrix0)
  sphereMesh.getMatrixAt(count - 1, matrix1)
  position1.setFromMatrixPosition(matrix1)

  if (toggle > 0.02) {
    const position = new THREE.Vector3(pointer.x, pointer.y)
    const scale = new THREE.Vector3(1, 1, 1)
    const matrix = new THREE.Matrix4()
    matrix.compose(position, new THREE.Quaternion(), scale)
    sphereMesh.setMatrixAt(spheresIndex, matrix)
    spheresIndex = (spheresIndex + 1) % count
    toggle = 0
  }

  // if (!position0.equals(position1))
    for (let i = 5; i < count; i++) {
      const matrix = new THREE.Matrix4()
      sphereMesh.getMatrixAt(i, matrix)
      const scale = new THREE.Vector3(1, 1, 1)
      scale.multiplyScalar(.98)
      scale.clampScalar(0.01, 1)
      matrix.scale(scale)
      sphereMesh.setMatrixAt(i, matrix)
    }
  console.log(sphereMesh.material.transmission)

  sphereMesh.instanceMatrix.needsUpdate = true
  toggle += clock.getDelta()
  renderer.render(scene, camera)
}
