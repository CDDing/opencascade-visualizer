import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

// Import the type only — actual ShapeMeshes comes from mesh-builder.ts at runtime
export interface ShapeMeshes {
  faceMeshes: Map<number, THREE.Mesh>
  edgeLines: Map<number, THREE.LineSegments>
  vertexPoints: Map<number, THREE.Points>
  group: THREE.Group
}

export type SelectionCallback = (shapeIndex: number | null) => void

export class Viewer {
  private renderer: THREE.WebGLRenderer
  private scene: THREE.Scene
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private mouse = new THREE.Vector2()
  private container: HTMLElement
  private currentMeshes: ShapeMeshes | null = null
  private highlightedObjects: THREE.Object3D[] = []
  private onSelect: SelectionCallback | null = null

  private readonly HIGHLIGHT_COLOR = new THREE.Color(0x44aaff)
  private readonly HIGHLIGHT_EMISSIVE = new THREE.Color(0x112244)

  constructor(container: HTMLElement) {
    this.container = container

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x1a1a2e)

    this.camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      0.01,
      10000
    )
    this.camera.position.set(50, 50, 50)

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.setPixelRatio(window.devicePixelRatio)
    container.appendChild(this.renderer.domElement)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true

    // Lights
    this.scene.add(new THREE.AmbientLight(0x404040, 2))
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.5)
    dir1.position.set(50, 100, 50)
    this.scene.add(dir1)
    const dir2 = new THREE.DirectionalLight(0xffffff, 0.5)
    dir2.position.set(-50, -20, -50)
    this.scene.add(dir2)

    // Grid
    this.scene.add(new THREE.GridHelper(200, 40, 0x333355, 0x222244))

    // Events
    window.addEventListener('resize', () => this.onResize())
    container.addEventListener('click', (e) => this.onClick(e))

    this.animate()
  }

  setMeshes(meshes: ShapeMeshes): void {
    if (this.currentMeshes) {
      this.scene.remove(this.currentMeshes.group)
    }
    this.currentMeshes = meshes
    this.scene.add(meshes.group)
    this.fitToView(meshes.group)
  }

  setSelectionCallback(cb: SelectionCallback): void {
    this.onSelect = cb
  }

  highlightByShapeIndices(indices: number[]): void {
    this.clearHighlight()
    if (!this.currentMeshes) return
    const indexSet = new Set(indices)

    for (const [idx, mesh] of this.currentMeshes.faceMeshes) {
      if (indexSet.has(idx)) {
        const mat = mesh.material as THREE.MeshPhongMaterial
        mat.emissive.copy(this.HIGHLIGHT_EMISSIVE)
        mat.color.copy(this.HIGHLIGHT_COLOR)
        this.highlightedObjects.push(mesh)
      }
    }

    for (const [idx, line] of this.currentMeshes.edgeLines) {
      if (indexSet.has(idx)) {
        ;(line.material as THREE.LineBasicMaterial).color.set(0x44aaff)
        this.highlightedObjects.push(line)
      }
    }

    for (const [idx, pt] of this.currentMeshes.vertexPoints) {
      if (indexSet.has(idx)) {
        const mat = pt.material as THREE.PointsMaterial
        mat.color.set(0x44aaff)
        mat.size = 8
        this.highlightedObjects.push(pt)
      }
    }
  }

  clearHighlight(): void {
    for (const obj of this.highlightedObjects) {
      if (obj instanceof THREE.Mesh) {
        const m = obj.material as THREE.MeshPhongMaterial
        m.emissive.set(0x000000)
        m.color.set(0x8899aa)
      } else if (obj instanceof THREE.LineSegments) {
        ;(obj.material as THREE.LineBasicMaterial).color.set(0x333333)
      } else if (obj instanceof THREE.Points) {
        const m = obj.material as THREE.PointsMaterial
        m.color.set(0xff4444)
        m.size = 4
      }
    }
    this.highlightedObjects = []
  }

  private fitToView(object: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(object)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).length()
    this.controls.target.copy(center)
    this.camera.position.copy(center).add(
      new THREE.Vector3(size * 0.8, size * 0.6, size * 0.8)
    )
    this.camera.near = size * 0.001
    this.camera.far = size * 100
    this.camera.updateProjectionMatrix()
  }

  private onClick(event: MouseEvent): void {
    if (!this.currentMeshes) return
    const rect = this.container.getBoundingClientRect()
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.mouse, this.camera)
    const meshArray = Array.from(this.currentMeshes.faceMeshes.values())
    const intersects = this.raycaster.intersectObjects(meshArray)
    if (intersects.length > 0) {
      this.onSelect?.(intersects[0].object.userData.shapeIndex as number)
    } else {
      this.onSelect?.(null)
    }
  }

  private onResize(): void {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate())
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
