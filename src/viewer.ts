import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { ShapeMeshes } from './mesh-builder'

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
  private readonly DEFAULT_VERTEX_COLOR = new THREE.Color(0x8899aa)
  private highlightedVertexRanges: [number, number][] = []
  private outlineObjects: THREE.LineSegments[] = []
  private readonly OUTLINE_MATERIAL = new THREE.LineBasicMaterial({
    color: 0x44aaff, depthTest: false, transparent: true, opacity: 0.8, linewidth: 1,
  })

  // WASD camera movement
  private keysPressed = new Set<string>()
  private moveSpeed = 1

  // Smooth camera animation
  private animating = false
  private animStart = new THREE.Vector3()
  private animEnd = new THREE.Vector3()
  private animTargetStart = new THREE.Vector3()
  private animTargetEnd = new THREE.Vector3()
  private animProgress = 0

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
    container.addEventListener('contextmenu', (e) => e.preventDefault())
    container.addEventListener('click', (e) => this.onClick(e))
    window.addEventListener('keydown', (e) => this.keysPressed.add(e.key.toLowerCase()))
    window.addEventListener('keyup', (e) => this.keysPressed.delete(e.key.toLowerCase()))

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

    // Merged mesh: vertex colors + outline
    if (this.currentMeshes.mergedMesh && this.currentMeshes.shapeVertexRanges) {
      const colorAttr = this.currentMeshes.mergedMesh.geometry.getAttribute('color') as THREE.BufferAttribute
      const ranges = this.currentMeshes.shapeVertexRanges
      for (const shapeIdx of indexSet) {
        const range = ranges.get(shapeIdx)
        if (!range) continue
        const [start, count] = range
        for (let v = 0; v < count; v++) {
          colorAttr.setXYZ(start + v, this.HIGHLIGHT_COLOR.r, this.HIGHLIGHT_COLOR.g, this.HIGHLIGHT_COLOR.b)
        }
        this.highlightedVertexRanges.push(range)
      }
      colorAttr.needsUpdate = true

      // Build outline for selected shapes
      this.buildOutlineForShapes(indexSet)
      return
    }

    // Per-face mode
    for (const [idx, mesh] of this.currentMeshes.faceMeshes) {
      if (indexSet.has(idx)) {
        const mat = mesh.material as THREE.MeshPhongMaterial
        mat.emissive.copy(this.HIGHLIGHT_EMISSIVE)
        mat.color.copy(this.HIGHLIGHT_COLOR)
        this.highlightedObjects.push(mesh)

        // Outline for per-face mode
        const edges = new THREE.EdgesGeometry(mesh.geometry, 30)
        const outline = new THREE.LineSegments(edges, this.OUTLINE_MATERIAL)
        outline.renderOrder = 999
        this.scene.add(outline)
        this.outlineObjects.push(outline)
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

  private buildOutlineForShapes(shapeIndices: Set<number>): void {
    if (!this.currentMeshes?.mergedMesh || !this.currentMeshes.triToShape) return
    if (!this.currentMeshes.shapeVertexRanges) return

    const mergedGeom = this.currentMeshes.mergedMesh.geometry
    const posAttr = mergedGeom.getAttribute('position') as THREE.BufferAttribute
    const indexAttr = mergedGeom.getIndex()
    if (!indexAttr) return

    const triToShape = this.currentMeshes.triToShape
    const ranges = this.currentMeshes.shapeVertexRanges

    // Collect triangles for selected shapes, grouped by shapeIndex
    for (const shapeIdx of shapeIndices) {
      const range = ranges.get(shapeIdx)
      if (!range) continue
      const [vertStart, vertCount] = range

      // Extract positions for this shape
      const positions = new Float32Array(vertCount * 3)
      for (let v = 0; v < vertCount; v++) {
        positions[v * 3] = posAttr.getX(vertStart + v)
        positions[v * 3 + 1] = posAttr.getY(vertStart + v)
        positions[v * 3 + 2] = posAttr.getZ(vertStart + v)
      }

      // Find triangles belonging to this shape and remap indices
      const localIndices: number[] = []
      for (let t = 0; t < triToShape.length; t++) {
        if (triToShape[t] === shapeIdx) {
          const i0 = indexAttr.getX(t * 3) - vertStart
          const i1 = indexAttr.getX(t * 3 + 1) - vertStart
          const i2 = indexAttr.getX(t * 3 + 2) - vertStart
          localIndices.push(i0, i1, i2)
        }
      }

      if (localIndices.length === 0) continue

      const subGeom = new THREE.BufferGeometry()
      subGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      subGeom.setIndex(localIndices)

      const edges = new THREE.EdgesGeometry(subGeom, 30)
      subGeom.dispose()

      const outline = new THREE.LineSegments(edges, this.OUTLINE_MATERIAL)
      outline.renderOrder = 999
      this.scene.add(outline)
      this.outlineObjects.push(outline)
    }
  }

  clearHighlight(): void {
    // Remove outline objects
    for (const outline of this.outlineObjects) {
      this.scene.remove(outline)
      outline.geometry.dispose()
    }
    this.outlineObjects = []

    // Merged mesh: reset vertex colors
    if (this.highlightedVertexRanges.length > 0 && this.currentMeshes?.mergedMesh) {
      const colorAttr = this.currentMeshes.mergedMesh.geometry.getAttribute('color') as THREE.BufferAttribute
      for (const [start, count] of this.highlightedVertexRanges) {
        for (let v = 0; v < count; v++) {
          colorAttr.setXYZ(start + v, this.DEFAULT_VERTEX_COLOR.r, this.DEFAULT_VERTEX_COLOR.g, this.DEFAULT_VERTEX_COLOR.b)
        }
      }
      colorAttr.needsUpdate = true
      this.highlightedVertexRanges = []
      return
    }

    // Per-face mode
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
    if (box.isEmpty()) {
      console.warn('[Viewer] fitToView: empty bounding box, skipping')
      return
    }
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).length()
    if (size === 0 || !isFinite(size)) {
      console.warn('[Viewer] fitToView: invalid size', size)
      return
    }
    this.controls.target.copy(center)
    this.camera.position.copy(center).add(
      new THREE.Vector3(size * 0.8, size * 0.6, size * 0.8)
    )
    this.camera.near = size * 0.001
    this.camera.far = size * 100
    this.camera.updateProjectionMatrix()
    // Scale WASD speed to model size
    this.moveSpeed = size * 0.01
  }

  private onClick(event: MouseEvent): void {
    if (!this.currentMeshes) return
    const rect = this.container.getBoundingClientRect()
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.mouse, this.camera)

    // Merged mesh: use triangle index → shapeIndex lookup
    if (this.currentMeshes.mergedMesh && this.currentMeshes.triToShape) {
      const intersects = this.raycaster.intersectObject(this.currentMeshes.mergedMesh)
      if (intersects.length > 0 && intersects[0].faceIndex != null) {
        const shapeIndex = this.currentMeshes.triToShape[intersects[0].faceIndex]
        this.onSelect?.(shapeIndex)
      } else {
        this.onSelect?.(null)
      }
      return
    }

    // Per-face meshes: original approach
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

  /** Smoothly fly camera to look at a bounding box */
  focusOnObject(object: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(object)
    if (box.isEmpty()) return
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).length()
    if (size === 0 || !isFinite(size)) return

    const dist = Math.max(size * 2, 1)
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()

    this.animStart.copy(this.camera.position)
    this.animEnd.copy(center).addScaledVector(dir, dist)
    this.animTargetStart.copy(this.controls.target)
    this.animTargetEnd.copy(center)
    this.animProgress = 0
    this.animating = true

    // Update near/far for new scale
    this.camera.near = Math.max(dist * 0.001, 0.001)
    this.camera.far = dist * 200
    this.camera.updateProjectionMatrix()
  }

  /** Focus on a shape by its index in the shapes array */
  focusOnShapeIndex(shapeIndex: number): void {
    if (!this.currentMeshes) return

    // Per-face mode: find the face mesh
    const faceMesh = this.currentMeshes.faceMeshes.get(shapeIndex)
    if (faceMesh) { this.focusOnObject(faceMesh); return }

    const edgeLine = this.currentMeshes.edgeLines.get(shapeIndex)
    if (edgeLine) { this.focusOnObject(edgeLine); return }

    const vtx = this.currentMeshes.vertexPoints.get(shapeIndex)
    if (vtx) { this.focusOnObject(vtx); return }

    // Merged mode: compute bounding box from vertex range
    if (this.currentMeshes.mergedMesh && this.currentMeshes.shapeVertexRanges) {
      const range = this.currentMeshes.shapeVertexRanges.get(shapeIndex)
      if (!range) return
      const [start, count] = range
      const posAttr = this.currentMeshes.mergedMesh.geometry.getAttribute('position') as THREE.BufferAttribute
      const box = new THREE.Box3()
      const v = new THREE.Vector3()
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(posAttr, start + i)
        box.expandByPoint(v)
      }
      if (box.isEmpty()) return
      const center = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3()).length()
      const dist = Math.max(size * 2, 1)
      const dir = this.camera.position.clone().sub(this.controls.target).normalize()

      this.animStart.copy(this.camera.position)
      this.animEnd.copy(center).addScaledVector(dir, dist)
      this.animTargetStart.copy(this.controls.target)
      this.animTargetEnd.copy(center)
      this.animProgress = 0
      this.animating = true

      this.camera.near = Math.max(dist * 0.001, 0.001)
      this.camera.far = dist * 200
      this.camera.updateProjectionMatrix()
    }
  }

  private processKeyboard(): void {
    if (this.keysPressed.size === 0) return

    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, this.camera.up).normalize()

    const delta = new THREE.Vector3()

    if (this.keysPressed.has('w')) delta.add(forward)
    if (this.keysPressed.has('s')) delta.sub(forward)
    if (this.keysPressed.has('a')) delta.sub(right)
    if (this.keysPressed.has('d')) delta.add(right)
    if (this.keysPressed.has('q') || this.keysPressed.has(' ')) delta.y += 1
    if (this.keysPressed.has('e') || this.keysPressed.has('shift')) delta.y -= 1

    if (delta.lengthSq() > 0) {
      delta.normalize().multiplyScalar(this.moveSpeed)
      this.camera.position.add(delta)
      this.controls.target.add(delta)
    }
  }

  private processAnimation(): void {
    if (!this.animating) return
    this.animProgress = Math.min(this.animProgress + 0.04, 1)
    const t = 1 - Math.pow(1 - this.animProgress, 3) // ease-out cubic

    this.camera.position.lerpVectors(this.animStart, this.animEnd, t)
    this.controls.target.lerpVectors(this.animTargetStart, this.animTargetEnd, t)

    if (this.animProgress >= 1) this.animating = false
  }

  private animate(): void {
    requestAnimationFrame(() => this.animate())
    this.processKeyboard()
    this.processAnimation()
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
