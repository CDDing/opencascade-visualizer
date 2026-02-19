# OCCT Web Shape Viewer Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** STEP/BREP 파일을 브라우저에서 3D 시각화하고 TopoDS_Shape 토폴로지 트리를 탐색하는 웹 앱 구축.

**Architecture:** opencascade.js (WASM)로 클라이언트에서 STEP 파싱 + 토폴로지 추출, Three.js로 Face 단위 메시 렌더링, Vanilla TS + Vite로 경량 빌드. 3-패널 UI (트리 | 3D 뷰포트 | 속성).

**Tech Stack:** opencascade.js 2.0, Three.js, Vite, TypeScript

**Design Doc:** `docs/plans/2026-02-19-occt-web-viewer-design.md`

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `src/main.ts`
- Create: `src/style.css`

**Step 1: Initialize project**

```bash
cd C:/Users/jangm/computer/opencascade
npm init -y
```

**Step 2: Install dependencies**

```bash
npm install three opencascade.js
npm install -D typescript vite @types/three
```

**Step 3: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "rootDir": "src",
    "lib": ["ES2020", "DOM", "DOM.Iterable"]
  },
  "include": ["src"]
}
```

**Step 4: Create vite.config.ts**

```typescript
import { defineConfig } from 'vite'

export default defineConfig({
  assetsInclude: ['**/*.wasm'],
  optimizeDeps: {
    exclude: ['opencascade.js']
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp'
    }
  }
})
```

**Step 5: Create index.html**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>OCCT Shape Viewer</title>
  <link rel="stylesheet" href="/src/style.css" />
</head>
<body>
  <div id="app">
    <header id="toolbar">
      <h1>OCCT Shape Viewer</h1>
      <label id="upload-btn">
        Upload .step/.brep
        <input type="file" id="file-input" accept=".step,.stp,.brep,.brp" hidden />
      </label>
    </header>
    <div id="main">
      <aside id="topo-tree"><div class="panel-title">Topology</div><div id="tree-content"></div></aside>
      <div id="viewport"></div>
      <aside id="properties"><div class="panel-title">Properties</div><div id="props-content"></div></aside>
    </div>
    <footer id="status-bar">Drop a STEP or BREP file to begin</footer>
  </div>
  <div id="loading-overlay" class="hidden">
    <div class="loader">
      <div>Loading OpenCascade WASM...</div>
      <progress id="load-progress" max="100" value="0"></progress>
    </div>
  </div>
  <script type="module" src="/src/main.ts"></script>
</body>
</html>
```

**Step 6: Create src/style.css**

```css
* { margin: 0; padding: 0; box-sizing: border-box; }

body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #1e1e1e; color: #ccc; overflow: hidden; height: 100vh; }

#app { display: flex; flex-direction: column; height: 100vh; }

#toolbar { display: flex; align-items: center; justify-content: space-between; padding: 0 16px; height: 40px; background: #2d2d2d; border-bottom: 1px solid #404040; }
#toolbar h1 { font-size: 14px; font-weight: 600; color: #e0e0e0; }

#upload-btn { padding: 4px 12px; background: #0078d4; color: #fff; border-radius: 4px; cursor: pointer; font-size: 12px; }
#upload-btn:hover { background: #1a8adf; }

#main { display: flex; flex: 1; overflow: hidden; }

#topo-tree, #properties { width: 250px; min-width: 200px; background: #252526; border-right: 1px solid #404040; overflow-y: auto; font-size: 12px; }
#properties { border-right: none; border-left: 1px solid #404040; }
.panel-title { padding: 8px 12px; font-weight: 600; font-size: 11px; text-transform: uppercase; color: #888; border-bottom: 1px solid #333; }

#viewport { flex: 1; position: relative; background: #1a1a2e; }

#status-bar { height: 24px; line-height: 24px; padding: 0 12px; background: #007acc; color: #fff; font-size: 12px; }

#loading-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.8); display: flex; align-items: center; justify-content: center; z-index: 100; }
#loading-overlay.hidden { display: none; }
.loader { text-align: center; color: #fff; }
.loader progress { width: 300px; margin-top: 12px; }

/* Tree styles */
.tree-node { padding: 2px 0 2px 12px; cursor: pointer; user-select: none; white-space: nowrap; }
.tree-node:hover { background: #2a2d2e; }
.tree-node.selected { background: #094771; color: #fff; }
.tree-toggle { display: inline-block; width: 16px; text-align: center; color: #888; }
.tree-icon { margin-right: 4px; }
.tree-children { padding-left: 8px; }
.tree-children.collapsed { display: none; }

/* Properties */
.prop-row { display: flex; padding: 4px 12px; border-bottom: 1px solid #333; }
.prop-key { flex: 0 0 100px; color: #888; font-size: 11px; }
.prop-val { flex: 1; color: #ddd; font-size: 11px; }

/* Drag and drop */
#viewport.drag-over::after { content: 'Drop STEP/BREP file here'; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,120,212,0.3); border: 2px dashed #0078d4; font-size: 18px; color: #fff; pointer-events: none; }
```

**Step 7: Create src/main.ts (minimal stub)**

```typescript
console.log('OCCT Shape Viewer initializing...')
```

**Step 8: Verify dev server starts**

Run: `npx vite`
Expected: Dev server at localhost:5173, page shows header + 3-panel layout.

**Step 9: Commit**

```bash
git init
git add -A
git commit -m "chore: scaffold project with Vite + Three.js + opencascade.js"
```

---

## Task 2: WASM Loader (occ-loader.ts)

**Files:**
- Create: `src/occ-loader.ts`

**Step 1: Create WASM loader with progress callback**

```typescript
// src/occ-loader.ts
import opencascade, { OpenCascadeInstance } from 'opencascade.js'

let _oc: OpenCascadeInstance | null = null

export async function initOC(
  onProgress?: (pct: number) => void
): Promise<OpenCascadeInstance> {
  if (_oc) return _oc

  _oc = await opencascade({
    locateFile: (path: string) => {
      // Use CDN for WASM file
      if (path.endsWith('.wasm')) {
        return `https://cdn.jsdelivr.net/npm/opencascade.js@2.0.0-beta.b5ff984/dist/${path}`
      }
      return path
    },
  })

  onProgress?.(100)
  return _oc
}

export function getOC(): OpenCascadeInstance {
  if (!_oc) throw new Error('OpenCascade not initialized. Call initOC() first.')
  return _oc
}
```

**Step 2: Wire up loader to main.ts with loading overlay**

```typescript
// src/main.ts
import { initOC } from './occ-loader'

const overlay = document.getElementById('loading-overlay')!
const progress = document.getElementById('load-progress') as HTMLProgressElement
const statusBar = document.getElementById('status-bar')!

async function init() {
  overlay.classList.remove('hidden')
  try {
    await initOC((pct) => { progress.value = pct })
    overlay.classList.add('hidden')
    statusBar.textContent = 'OpenCascade ready. Drop a STEP or BREP file to begin.'
  } catch (e) {
    statusBar.textContent = `Failed to load OpenCascade: ${e}`
    overlay.classList.add('hidden')
  }
}

init()
```

**Step 3: Verify WASM loads**

Run: `npx vite`
Expected: Loading overlay appears, then disappears. Status bar reads "OpenCascade ready."

**Step 4: Commit**

```bash
git add src/occ-loader.ts src/main.ts
git commit -m "feat: add opencascade.js WASM loader with CDN fallback"
```

---

## Task 3: ShapeRegistry (WASM memory management)

**Files:**
- Create: `src/shape-registry.ts`

**Step 1: Implement ShapeRegistry**

```typescript
// src/shape-registry.ts
interface Deletable {
  delete(): void
}

export class ShapeRegistry {
  private objects: Set<Deletable> = new Set()

  track<T extends Deletable>(obj: T): T {
    this.objects.add(obj)
    return obj
  }

  untrack(obj: Deletable): void {
    this.objects.delete(obj)
  }

  disposeAll(): void {
    for (const obj of this.objects) {
      try { obj.delete() } catch { /* already deleted */ }
    }
    this.objects.clear()
  }

  get size(): number {
    return this.objects.size
  }
}

export const registry = new ShapeRegistry()
```

**Step 2: Commit**

```bash
git add src/shape-registry.ts
git commit -m "feat: add ShapeRegistry for WASM object lifecycle management"
```

---

## Task 4: STEP/BREP File Reader (step-reader.ts)

**Files:**
- Create: `src/step-reader.ts`
- Modify: `src/main.ts`

**Step 1: Create file reader module**

```typescript
// src/step-reader.ts
import { getOC } from './occ-loader'
import { registry } from './shape-registry'

export interface ReadResult {
  shape: any  // TopoDS_Shape
  fileName: string
}

export function readSTEP(fileName: string, fileContent: Uint8Array): ReadResult {
  const oc = getOC()

  // Write file to virtual filesystem
  oc.FS.writeFile(`/${fileName}`, fileContent)

  const reader = registry.track(new oc.STEPControl_Reader_1())
  const status = reader.ReadFile(`/${fileName}`)

  if (status !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
    reader.delete()
    registry.untrack(reader)
    throw new Error(`STEP read failed with status: ${status}`)
  }

  reader.TransferRoots(new oc.Handle_Message_ProgressIndicator_1())
  const shape = registry.track(reader.OneShape())

  if (shape.IsNull()) {
    throw new Error('STEP file produced a null shape')
  }

  // Cleanup reader (shape is tracked separately)
  reader.delete()
  registry.untrack(reader)

  // Cleanup virtual file
  oc.FS.unlink(`/${fileName}`)

  return { shape, fileName }
}

export function readBREP(fileName: string, fileContent: Uint8Array): ReadResult {
  const oc = getOC()

  oc.FS.writeFile(`/${fileName}`, fileContent)

  const shape = registry.track(new oc.TopoDS_Shape())
  const builder = registry.track(new oc.BRep_Builder())
  const success = oc.BRepTools.Read_2(shape, `/${fileName}`, builder, new oc.Handle_Message_ProgressIndicator_1())

  if (!success) {
    throw new Error('BREP read failed')
  }

  oc.FS.unlink(`/${fileName}`)
  return { shape, fileName }
}

export function readFile(file: File): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const content = new Uint8Array(reader.result as ArrayBuffer)
        const ext = file.name.toLowerCase()
        if (ext.endsWith('.step') || ext.endsWith('.stp')) {
          resolve(readSTEP(file.name, content))
        } else if (ext.endsWith('.brep') || ext.endsWith('.brp')) {
          resolve(readBREP(file.name, content))
        } else {
          reject(new Error(`Unsupported file format: ${file.name}`))
        }
      } catch (e) {
        reject(e)
      }
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}
```

**Step 2: Add file input + drag/drop to main.ts**

```typescript
// src/main.ts
import { initOC } from './occ-loader'
import { readFile, ReadResult } from './step-reader'

const overlay = document.getElementById('loading-overlay')!
const progress = document.getElementById('load-progress') as HTMLProgressElement
const statusBar = document.getElementById('status-bar')!
const viewport = document.getElementById('viewport')!
const fileInput = document.getElementById('file-input') as HTMLInputElement

async function init() {
  overlay.classList.remove('hidden')
  try {
    await initOC((pct) => { progress.value = pct })
    overlay.classList.add('hidden')
    statusBar.textContent = 'OpenCascade ready. Drop a STEP or BREP file to begin.'
    setupFileHandlers()
  } catch (e) {
    statusBar.textContent = `Failed to load OpenCascade: ${e}`
    overlay.classList.add('hidden')
  }
}

function setupFileHandlers() {
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    if (file) await handleFile(file)
  })

  viewport.addEventListener('dragover', (e) => {
    e.preventDefault()
    viewport.classList.add('drag-over')
  })
  viewport.addEventListener('dragleave', () => {
    viewport.classList.remove('drag-over')
  })
  viewport.addEventListener('drop', async (e) => {
    e.preventDefault()
    viewport.classList.remove('drag-over')
    const file = e.dataTransfer?.files[0]
    if (file) await handleFile(file)
  })
}

async function handleFile(file: File) {
  statusBar.textContent = `Loading ${file.name}...`
  try {
    const result = await readFile(file)
    statusBar.textContent = `Loaded ${file.name}`
    onShapeLoaded(result)
  } catch (e) {
    statusBar.textContent = `Error: ${e}`
  }
}

function onShapeLoaded(result: ReadResult) {
  // Will be filled in subsequent tasks
  console.log('Shape loaded:', result.shape.ShapeType())
}

init()
```

**Step 3: Verify with a STEP file**

Run: `npx vite`, drop a .step file.
Expected: Status bar shows "Loaded filename.step", console logs shape type.

**Step 4: Commit**

```bash
git add src/step-reader.ts src/main.ts
git commit -m "feat: add STEP/BREP file reader with drag-and-drop"
```

---

## Task 5: Topology Tree Extraction (topo-explorer.ts)

**Files:**
- Create: `src/topo-explorer.ts`

**Step 1: Create topology tree builder**

```typescript
// src/topo-explorer.ts
import { getOC } from './occ-loader'
import { registry } from './shape-registry'

export interface TopoNode {
  type: string
  id: number
  children: TopoNode[]
  shapeIndex: number
}

const SHAPE_TYPE_NAMES: Record<number, string> = {
  0: 'Compound',
  1: 'CompSolid',
  2: 'Solid',
  3: 'Shell',
  4: 'Face',
  5: 'Wire',
  6: 'Edge',
  7: 'Vertex',
  8: 'Shape',
}

export class TopoExplorer {
  private oc = getOC()
  private shapeMap: any[] = []  // indexed shape references
  private nextId = 0

  buildTree(rootShape: any): { tree: TopoNode; shapes: any[] } {
    this.shapeMap = []
    this.nextId = 0
    const tree = this.exploreShape(rootShape)
    return { tree, shapes: this.shapeMap }
  }

  private exploreShape(shape: any): TopoNode {
    const typeVal = shape.ShapeType()
    const typeName = SHAPE_TYPE_NAMES[typeVal] ?? `Unknown(${typeVal})`
    const id = this.nextId++
    const shapeIndex = this.shapeMap.length
    this.shapeMap.push(shape)

    const children: TopoNode[] = []

    // Use TopoDS_Iterator for direct children
    const iter = new this.oc.TopoDS_Iterator_2(shape, true, true)
    while (iter.More()) {
      const child = registry.track(iter.Value())
      children.push(this.exploreShape(child))
      iter.Next()
    }
    iter.delete()

    return { type: typeName, id, children, shapeIndex }
  }

  getShape(index: number): any {
    return this.shapeMap[index]
  }

  /** Collect all Face-type descendants from a node */
  collectFaceIndices(node: TopoNode): number[] {
    if (node.type === 'Face') return [node.shapeIndex]
    const result: number[] = []
    for (const child of node.children) {
      result.push(...this.collectFaceIndices(child))
    }
    return result
  }

  /** Collect all Edge-type descendants from a node */
  collectEdgeIndices(node: TopoNode): number[] {
    if (node.type === 'Edge') return [node.shapeIndex]
    const result: number[] = []
    for (const child of node.children) {
      result.push(...this.collectEdgeIndices(child))
    }
    return result
  }
}
```

**Step 2: Commit**

```bash
git add src/topo-explorer.ts
git commit -m "feat: add TopoDS_Iterator-based topology tree builder"
```

---

## Task 6: Mesh Builder (mesh-builder.ts)

**Files:**
- Create: `src/mesh-builder.ts`

**Step 1: Create mesh builder that generates per-Face Three.js meshes**

```typescript
// src/mesh-builder.ts
import * as THREE from 'three'
import { getOC } from './occ-loader'
import { registry } from './shape-registry'

export interface ShapeMeshes {
  faceMeshes: Map<number, THREE.Mesh>       // shapeIndex → mesh
  edgeLines: Map<number, THREE.LineSegments> // shapeIndex → line
  vertexPoints: Map<number, THREE.Points>    // shapeIndex → point
  group: THREE.Group
}

const DEFAULT_MATERIAL = new THREE.MeshPhongMaterial({
  color: 0x8899aa,
  specular: 0x222222,
  shininess: 40,
  side: THREE.DoubleSide,
})

const EDGE_MATERIAL = new THREE.LineBasicMaterial({ color: 0x333333 })

const VERTEX_MATERIAL = new THREE.PointsMaterial({ color: 0xff4444, size: 4, sizeAttenuation: false })

export function buildMeshes(rootShape: any, shapes: any[]): ShapeMeshes {
  const oc = getOC()
  const group = new THREE.Group()
  const faceMeshes = new Map<number, THREE.Mesh>()
  const edgeLines = new Map<number, THREE.LineSegments>()
  const vertexPoints = new Map<number, THREE.Points>()

  // Compute adaptive deflection from bounding box
  const box = registry.track(new oc.Bnd_Box_1())
  oc.BRepBndLib.Add(rootShape, box, false)
  const xMin = { current: 0 }, yMin = { current: 0 }, zMin = { current: 0 }
  const xMax = { current: 0 }, yMax = { current: 0 }, zMax = { current: 0 }
  box.Get(xMin, yMin, zMin, xMax, yMax, zMax)
  const diagonal = Math.sqrt(
    (xMax.current - xMin.current) ** 2 +
    (yMax.current - yMin.current) ** 2 +
    (zMax.current - zMin.current) ** 2
  )
  const deflection = diagonal * 0.001
  box.delete()
  registry.untrack(box)

  // Mesh the whole shape at once
  const mesher = registry.track(
    new oc.BRepMesh_IncrementalMesh_2(rootShape, deflection, false, deflection * 5, true)
  )
  mesher.delete()
  registry.untrack(mesher)

  // Extract per-face meshes
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i]
    const typeVal = shape.ShapeType()

    if (typeVal === 4) { // Face
      const mesh = buildFaceMesh(oc, shape, i)
      if (mesh) {
        faceMeshes.set(i, mesh)
        group.add(mesh)
      }
    } else if (typeVal === 6) { // Edge
      const line = buildEdgeLine(oc, shape, i)
      if (line) {
        edgeLines.set(i, line)
        group.add(line)
      }
    } else if (typeVal === 7) { // Vertex
      const pt = buildVertexPoint(oc, shape, i)
      if (pt) {
        vertexPoints.set(i, pt)
        group.add(pt)
      }
    }
  }

  return { faceMeshes, edgeLines, vertexPoints, group }
}

function buildFaceMesh(oc: any, face: any, shapeIndex: number): THREE.Mesh | null {
  const location = registry.track(new oc.TopLoc_Location_1())
  const triangulation = oc.BRep_Tool.Triangulation(face, location, 0)

  if (triangulation.IsNull()) return null

  const tri = triangulation.get()
  const nbNodes = tri.NbNodes()
  const nbTriangles = tri.NbTriangles()

  const positions = new Float32Array(nbNodes * 3)
  const normals = new Float32Array(nbNodes * 3)
  const indices: number[] = []

  // Get transformation
  const trsf = location.Transformation()

  for (let i = 1; i <= nbNodes; i++) {
    const pnt = tri.Node(i).Transformed(trsf)
    positions[(i - 1) * 3] = pnt.X()
    positions[(i - 1) * 3 + 1] = pnt.Y()
    positions[(i - 1) * 3 + 2] = pnt.Z()
  }

  // Check orientation
  const isReversed = face.Orientation_1() === 1 // TopAbs_REVERSED

  for (let i = 1; i <= nbTriangles; i++) {
    const triangle = tri.Triangle(i)
    const i1 = triangle.Value(1) - 1
    const i2 = triangle.Value(2) - 1
    const i3 = triangle.Value(3) - 1
    if (isReversed) {
      indices.push(i1, i3, i2)
    } else {
      indices.push(i1, i2, i3)
    }
  }

  location.delete()
  registry.untrack(location)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const mesh = new THREE.Mesh(geometry, DEFAULT_MATERIAL.clone())
  mesh.userData.shapeIndex = shapeIndex
  return mesh
}

function buildEdgeLine(oc: any, edge: any, shapeIndex: number): THREE.LineSegments | null {
  const location = registry.track(new oc.TopLoc_Location_1())
  const poly = oc.BRep_Tool.Polygon3D(edge, location)

  if (poly.IsNull()) {
    location.delete()
    registry.untrack(location)
    return null
  }

  const p = poly.get()
  const nbNodes = p.NbNodes()
  if (nbNodes < 2) {
    location.delete()
    registry.untrack(location)
    return null
  }

  const trsf = location.Transformation()
  const positions = new Float32Array((nbNodes - 1) * 6)

  for (let i = 1; i < nbNodes; i++) {
    const p1 = p.Nodes().Value(i).Transformed(trsf)
    const p2 = p.Nodes().Value(i + 1).Transformed(trsf)
    const idx = (i - 1) * 6
    positions[idx] = p1.X(); positions[idx + 1] = p1.Y(); positions[idx + 2] = p1.Z()
    positions[idx + 3] = p2.X(); positions[idx + 4] = p2.Y(); positions[idx + 5] = p2.Z()
  }

  location.delete()
  registry.untrack(location)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const line = new THREE.LineSegments(geometry, EDGE_MATERIAL.clone())
  line.userData.shapeIndex = shapeIndex
  return line
}

function buildVertexPoint(oc: any, vertex: any, shapeIndex: number): THREE.Points | null {
  const pnt = oc.BRep_Tool.Pnt(vertex)
  const positions = new Float32Array([pnt.X(), pnt.Y(), pnt.Z()])

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const points = new THREE.Points(geometry, VERTEX_MATERIAL.clone())
  points.userData.shapeIndex = shapeIndex
  return points
}

export { DEFAULT_MATERIAL, EDGE_MATERIAL, VERTEX_MATERIAL }
```

**Step 2: Commit**

```bash
git add src/mesh-builder.ts
git commit -m "feat: add per-Face mesh builder with adaptive deflection"
```

---

## Task 7: Three.js Viewer (viewer.ts)

**Files:**
- Create: `src/viewer.ts`

**Step 1: Create 3D viewer with OrbitControls and raycasting**

```typescript
// src/viewer.ts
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

  constructor(container: HTMLElement) {
    this.container = container

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x1a1a2e)

    this.camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.01, 10000)
    this.camera.position.set(50, 50, 50)

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.setPixelRatio(window.devicePixelRatio)
    container.appendChild(this.renderer.domElement)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true

    // Lights
    const ambient = new THREE.AmbientLight(0x404040, 2)
    const directional = new THREE.DirectionalLight(0xffffff, 1.5)
    directional.position.set(50, 100, 50)
    const directional2 = new THREE.DirectionalLight(0xffffff, 0.5)
    directional2.position.set(-50, -20, -50)
    this.scene.add(ambient, directional, directional2)

    // Grid
    const grid = new THREE.GridHelper(200, 40, 0x333355, 0x222244)
    this.scene.add(grid)

    // Events
    window.addEventListener('resize', () => this.onResize())
    container.addEventListener('click', (e) => this.onClick(e))

    this.animate()
  }

  setMeshes(meshes: ShapeMeshes) {
    if (this.currentMeshes) {
      this.scene.remove(this.currentMeshes.group)
    }
    this.currentMeshes = meshes
    this.scene.add(meshes.group)
    this.fitToView(meshes.group)
  }

  setSelectionCallback(cb: SelectionCallback) {
    this.onSelect = cb
  }

  highlightByShapeIndices(indices: number[]) {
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
        const mat = line.material as THREE.LineBasicMaterial
        mat.color.set(0x44aaff)
        mat.linewidth = 2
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

  clearHighlight() {
    for (const obj of this.highlightedObjects) {
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material as THREE.MeshPhongMaterial
        mat.emissive.set(0x000000)
        mat.color.set(0x8899aa)
      } else if (obj instanceof THREE.LineSegments) {
        const mat = obj.material as THREE.LineBasicMaterial
        mat.color.set(0x333333)
      } else if (obj instanceof THREE.Points) {
        const mat = obj.material as THREE.PointsMaterial
        mat.color.set(0xff4444)
        mat.size = 4
      }
    }
    this.highlightedObjects = []
  }

  private fitToView(object: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(object)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3()).length()

    this.controls.target.copy(center)
    this.camera.position.copy(center).add(new THREE.Vector3(size * 0.8, size * 0.6, size * 0.8))
    this.camera.near = size * 0.001
    this.camera.far = size * 100
    this.camera.updateProjectionMatrix()
  }

  private onClick(event: MouseEvent) {
    if (!this.currentMeshes) return

    const rect = this.container.getBoundingClientRect()
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1

    this.raycaster.setFromCamera(this.mouse, this.camera)
    const meshArray = Array.from(this.currentMeshes.faceMeshes.values())
    const intersects = this.raycaster.intersectObjects(meshArray)

    if (intersects.length > 0) {
      const shapeIndex = intersects[0].object.userData.shapeIndex as number
      this.onSelect?.(shapeIndex)
    } else {
      this.onSelect?.(null)
    }
  }

  private onResize() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
  }

  private animate() {
    requestAnimationFrame(() => this.animate())
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }
}
```

**Step 2: Commit**

```bash
git add src/viewer.ts
git commit -m "feat: add Three.js viewer with orbit controls and raycasting"
```

---

## Task 8: Topology Tree UI (topo-tree.ts)

**Files:**
- Create: `src/topo-tree.ts`

**Step 1: Create tree panel renderer**

```typescript
// src/topo-tree.ts
import type { TopoNode } from './topo-explorer'

const TYPE_ICONS: Record<string, string> = {
  Compound: '📦',
  CompSolid: '🧊',
  Solid: '🧊',
  Shell: '🐚',
  Face: '◻',
  Wire: '🔗',
  Edge: '─',
  Vertex: '•',
}

export type TreeSelectCallback = (node: TopoNode) => void

export class TopoTree {
  private container: HTMLElement
  private selectedEl: HTMLElement | null = null
  private onSelect: TreeSelectCallback | null = null
  private nodeElements = new Map<number, HTMLElement>()

  constructor(container: HTMLElement) {
    this.container = container
  }

  setSelectCallback(cb: TreeSelectCallback) {
    this.onSelect = cb
  }

  render(tree: TopoNode) {
    this.container.innerHTML = ''
    this.nodeElements.clear()
    this.container.appendChild(this.createNodeEl(tree))
  }

  selectByShapeIndex(shapeIndex: number) {
    if (this.selectedEl) this.selectedEl.classList.remove('selected')
    const el = this.nodeElements.get(shapeIndex)
    if (el) {
      el.classList.add('selected')
      el.scrollIntoView({ block: 'nearest' })
      this.selectedEl = el
    }
  }

  clearSelection() {
    if (this.selectedEl) {
      this.selectedEl.classList.remove('selected')
      this.selectedEl = null
    }
  }

  private createNodeEl(node: TopoNode): HTMLElement {
    const wrapper = document.createElement('div')
    const hasChildren = node.children.length > 0

    const label = document.createElement('div')
    label.className = 'tree-node'
    this.nodeElements.set(node.shapeIndex, label)

    const toggle = document.createElement('span')
    toggle.className = 'tree-toggle'
    toggle.textContent = hasChildren ? '▼' : ' '
    label.appendChild(toggle)

    const icon = document.createElement('span')
    icon.className = 'tree-icon'
    icon.textContent = TYPE_ICONS[node.type] || '?'
    label.appendChild(icon)

    const text = document.createElement('span')
    // Count children by type for compound/solid labels
    text.textContent = `${node.type}_${node.id}`
    label.appendChild(text)

    label.addEventListener('click', (e) => {
      e.stopPropagation()
      this.onSelect?.(node)

      if (this.selectedEl) this.selectedEl.classList.remove('selected')
      label.classList.add('selected')
      this.selectedEl = label
    })

    wrapper.appendChild(label)

    if (hasChildren) {
      const childContainer = document.createElement('div')
      childContainer.className = 'tree-children'

      for (const child of node.children) {
        childContainer.appendChild(this.createNodeEl(child))
      }
      wrapper.appendChild(childContainer)

      toggle.addEventListener('click', (e) => {
        e.stopPropagation()
        const collapsed = childContainer.classList.toggle('collapsed')
        toggle.textContent = collapsed ? '▶' : '▼'
      })
    }

    return wrapper
  }
}
```

**Step 2: Commit**

```bash
git add src/topo-tree.ts
git commit -m "feat: add topology tree panel with expand/collapse"
```

---

## Task 9: Properties Panel (properties-panel.ts)

**Files:**
- Create: `src/properties-panel.ts`

**Step 1: Create properties panel**

```typescript
// src/properties-panel.ts
import { getOC } from './occ-loader'
import type { TopoNode } from './topo-explorer'

export class PropertiesPanel {
  private container: HTMLElement

  constructor(container: HTMLElement) {
    this.container = container
  }

  show(node: TopoNode, shapes: any[]) {
    this.container.innerHTML = ''
    const shape = shapes[node.shapeIndex]
    if (!shape) return

    const oc = getOC()
    const props: [string, string][] = [
      ['Type', node.type],
      ['ID', String(node.id)],
      ['Children', String(node.children.length)],
      ['Orientation', this.orientationName(shape.Orientation_1())],
    ]

    try {
      switch (node.type) {
        case 'Face':
          this.addFaceProps(oc, shape, props)
          break
        case 'Edge':
          this.addEdgeProps(oc, shape, props)
          break
        case 'Vertex':
          this.addVertexProps(oc, shape, props)
          break
        case 'Solid':
          this.addSolidProps(oc, shape, props)
          break
      }
    } catch {
      // Property extraction may fail for some shapes
    }

    for (const [key, val] of props) {
      const row = document.createElement('div')
      row.className = 'prop-row'
      row.innerHTML = `<span class="prop-key">${key}</span><span class="prop-val">${val}</span>`
      this.container.appendChild(row)
    }
  }

  clear() {
    this.container.innerHTML = '<div class="prop-row"><span class="prop-key">Select a shape</span></div>'
  }

  private addFaceProps(oc: any, face: any, props: [string, string][]) {
    const surfaceType = oc.BRep_Tool.Surface_2(face)
    if (!surfaceType.IsNull()) {
      props.push(['Surface', 'Geometry'])
    }

    // Area
    try {
      const gprops = new oc.GProp_GProps_1()
      oc.BRepGProp.SurfaceProperties_1(face, gprops, 1e-6, false)
      props.push(['Area', gprops.Mass().toFixed(4)])
      gprops.delete()
    } catch { /* skip */ }
  }

  private addEdgeProps(oc: any, edge: any, props: [string, string][]) {
    try {
      const gprops = new oc.GProp_GProps_1()
      oc.BRepGProp.LinearProperties(edge, gprops, false)
      props.push(['Length', gprops.Mass().toFixed(4)])
      gprops.delete()
    } catch { /* skip */ }
  }

  private addVertexProps(oc: any, vertex: any, props: [string, string][]) {
    const pnt = oc.BRep_Tool.Pnt(vertex)
    props.push(['X', pnt.X().toFixed(4)])
    props.push(['Y', pnt.Y().toFixed(4)])
    props.push(['Z', pnt.Z().toFixed(4)])
  }

  private addSolidProps(oc: any, solid: any, props: [string, string][]) {
    try {
      const gprops = new oc.GProp_GProps_1()
      oc.BRepGProp.VolumeProperties_1(solid, gprops, 1e-6, false, false)
      props.push(['Volume', gprops.Mass().toFixed(4)])
      gprops.delete()
    } catch { /* skip */ }
  }

  private orientationName(val: number): string {
    return ['FORWARD', 'REVERSED', 'INTERNAL', 'EXTERNAL'][val] ?? `Unknown(${val})`
  }
}
```

**Step 2: Commit**

```bash
git add src/properties-panel.ts
git commit -m "feat: add properties panel with shape-type-specific info"
```

---

## Task 10: Wire Everything Together (main.ts)

**Files:**
- Modify: `src/main.ts`

**Step 1: Integrate all modules in main.ts**

```typescript
// src/main.ts
import { initOC } from './occ-loader'
import { readFile, ReadResult } from './step-reader'
import { TopoExplorer, TopoNode } from './topo-explorer'
import { buildMeshes, ShapeMeshes } from './mesh-builder'
import { Viewer } from './viewer'
import { TopoTree } from './topo-tree'
import { PropertiesPanel } from './properties-panel'
import { registry } from './shape-registry'

const overlay = document.getElementById('loading-overlay')!
const progress = document.getElementById('load-progress') as HTMLProgressElement
const statusBar = document.getElementById('status-bar')!
const viewportEl = document.getElementById('viewport')!
const treeEl = document.getElementById('tree-content')!
const propsEl = document.getElementById('props-content')!
const fileInput = document.getElementById('file-input') as HTMLInputElement

let viewer: Viewer
let topoTree: TopoTree
let propsPanel: PropertiesPanel
let explorer: TopoExplorer
let currentShapes: any[] = []
let currentTree: TopoNode | null = null

async function init() {
  overlay.classList.remove('hidden')
  try {
    await initOC((pct) => { progress.value = pct })
    overlay.classList.add('hidden')
    statusBar.textContent = 'OpenCascade ready. Drop a STEP or BREP file to begin.'

    viewer = new Viewer(viewportEl)
    topoTree = new TopoTree(treeEl)
    propsPanel = new PropertiesPanel(propsEl)
    propsPanel.clear()

    setupInteraction()
    setupFileHandlers()
  } catch (e) {
    statusBar.textContent = `Failed to load OpenCascade: ${e}`
    overlay.classList.add('hidden')
  }
}

function setupInteraction() {
  // 3D click → tree select + properties
  viewer.setSelectionCallback((shapeIndex) => {
    if (shapeIndex === null) {
      viewer.clearHighlight()
      topoTree.clearSelection()
      propsPanel.clear()
      return
    }
    viewer.highlightByShapeIndices([shapeIndex])
    topoTree.selectByShapeIndex(shapeIndex)
    const node = findNodeByShapeIndex(currentTree!, shapeIndex)
    if (node) propsPanel.show(node, currentShapes)
  })

  // Tree click → 3D highlight + properties
  topoTree.setSelectCallback((node) => {
    const faceIndices = explorer.collectFaceIndices(node)
    const edgeIndices = explorer.collectEdgeIndices(node)
    viewer.highlightByShapeIndices([...faceIndices, ...edgeIndices, node.shapeIndex])
    propsPanel.show(node, currentShapes)
  })
}

function setupFileHandlers() {
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    if (file) await handleFile(file)
  })

  viewportEl.addEventListener('dragover', (e) => {
    e.preventDefault()
    viewportEl.classList.add('drag-over')
  })
  viewportEl.addEventListener('dragleave', () => {
    viewportEl.classList.remove('drag-over')
  })
  viewportEl.addEventListener('drop', async (e) => {
    e.preventDefault()
    viewportEl.classList.remove('drag-over')
    const file = e.dataTransfer?.files[0]
    if (file) await handleFile(file)
  })
}

async function handleFile(file: File) {
  statusBar.textContent = `Loading ${file.name}...`
  try {
    // Dispose previous
    registry.disposeAll()
    viewer.clearHighlight()

    const result = await readFile(file)
    onShapeLoaded(result)
  } catch (e) {
    statusBar.textContent = `Error: ${e}`
    console.error(e)
  }
}

function onShapeLoaded(result: ReadResult) {
  statusBar.textContent = `Building topology for ${result.fileName}...`

  explorer = new TopoExplorer()
  const { tree, shapes } = explorer.buildTree(result.shape)
  currentTree = tree
  currentShapes = shapes

  // Count faces and edges
  const faceCount = countType(tree, 'Face')
  const edgeCount = countType(tree, 'Edge')

  statusBar.textContent = `Generating mesh for ${result.fileName}...`
  const meshes = buildMeshes(result.shape, shapes)

  viewer.setMeshes(meshes)
  topoTree.render(tree)
  propsPanel.clear()

  statusBar.textContent = `Loaded ${result.fileName} (${faceCount} Faces, ${edgeCount} Edges)`
}

function findNodeByShapeIndex(node: TopoNode, index: number): TopoNode | null {
  if (node.shapeIndex === index) return node
  for (const child of node.children) {
    const found = findNodeByShapeIndex(child, index)
    if (found) return found
  }
  return null
}

function countType(node: TopoNode, type: string): number {
  let count = node.type === type ? 1 : 0
  for (const child of node.children) count += countType(child, type)
  return count
}

init()
```

**Step 2: Verify full workflow**

Run: `npx vite`, drop a .step file.
Expected: 3D model rendered, topology tree populated, clicking Face highlights and shows properties.

**Step 3: Commit**

```bash
git add src/main.ts
git commit -m "feat: wire all modules together - complete shape viewer"
```

---

## Task 11: Polish and Edge Cases

**Files:**
- Modify: `src/style.css` (minor tweaks if needed)
- Modify: `src/main.ts` (edge cases)

**Step 1: Test with various STEP files**

- Simple box / cylinder
- Multi-solid assembly
- Empty / malformed file (verify error message in status bar)

**Step 2: Fix any issues found during testing**

**Step 3: Final commit**

```bash
git add -A
git commit -m "chore: polish UI and handle edge cases"
```

---

## Summary

| Task | Description | Key Files |
|------|------------|-----------|
| 1 | Project scaffolding | package.json, index.html, vite.config.ts, style.css |
| 2 | WASM loader | occ-loader.ts |
| 3 | Memory management | shape-registry.ts |
| 4 | STEP/BREP reader | step-reader.ts |
| 5 | Topology tree extraction | topo-explorer.ts |
| 6 | Mesh builder | mesh-builder.ts |
| 7 | Three.js viewer | viewer.ts |
| 8 | Topology tree UI | topo-tree.ts |
| 9 | Properties panel | properties-panel.ts |
| 10 | Integration | main.ts |
| 11 | Polish | all |
