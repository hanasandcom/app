// Build with bun scripts/build-studio.mjs
import { Scene, PerspectiveCamera, WebGLRenderer, DirectionalLight, HemisphereLight, Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

async function preview() {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    document.body.appendChild(renderer.domElement)
    const scene = new Scene()
    const camera = new PerspectiveCamera(38, 1, 0.01, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    const light = new DirectionalLight(0xffffff, 2)
    light.position.set(3, 5, 4)
    scene.add(light, new HemisphereLight(0xffffff, 0xd8d5df, 2))
    const model = (await new GLTFLoader().loadAsync(document.body.dataset.model)).scene
    const bounds = new Box3().setFromObject(model)
    const scale = 2 / bounds.getSize(new Vector3()).length()
    model.position.sub(bounds.getCenter(new Vector3())).multiplyScalar(scale)
    model.scale.multiplyScalar(scale)
    scene.add(model)
    camera.position.set(1.8, 1.3, 2.6)
    controls.enablePan = false
    controls.minDistance = 0.5
    controls.maxDistance = 9
    controls.update()
    const draw = () => renderer.render(scene, camera)
    controls.addEventListener('change', draw)
    window.onresize = () => {
        camera.aspect = innerWidth / innerHeight
        camera.updateProjectionMatrix()
        renderer.setSize(innerWidth, innerHeight)
        draw()
    }
    window.onresize()
    window.ReactNativeWebView.postMessage('ready')
}
preview().catch(() => window.ReactNativeWebView.postMessage('failed'))
