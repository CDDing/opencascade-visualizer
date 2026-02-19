import { initOC, getOC } from './occ-loader'
import { readFile, ReadResult } from './step-reader'
import { TopoExplorer, TopoNode } from './topo-explorer'
import { buildMeshes, disposeMeshes } from './mesh-builder'
import { Viewer } from './viewer'
import { TopoTree } from './topo-tree'
import { PropertiesPanel } from './properties-panel'
import { registry } from './shape-registry'
import type { ShapeMeshes } from './mesh-builder'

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
let currentMeshes: ShapeMeshes | null = null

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
    setupTestBox()
  } catch (e) {
    overlay.classList.add('hidden')
    statusBar.textContent = `Failed to load OpenCascade: ${e}`
    console.error('OpenCascade init error:', e)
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
    const node = currentTree ? findNodeByShapeIndex(currentTree, shapeIndex) : null
    if (node) propsPanel.show(node, currentShapes)
  })

  // Tree click → 3D highlight + properties
  topoTree.setSelectCallback((node) => {
    const faceIndices = explorer.collectFaceIndices(node)
    const edgeIndices = explorer.collectEdgeIndices(node)
    viewer.highlightByShapeIndices([...faceIndices, ...edgeIndices, node.shapeIndex])
    propsPanel.show(node, currentShapes)
  })

  // Tree double-click → fly camera to shape
  topoTree.setDblClickCallback((node) => {
    viewer.focusOnShapeIndex(node.shapeIndex)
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
    // Dispose previous model
    if (currentMeshes) {
      disposeMeshes(currentMeshes)
      currentMeshes = null
    }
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

  const faceCount = countType(tree, 'Face')
  const edgeCount = countType(tree, 'Edge')

  statusBar.textContent = `Generating mesh for ${result.fileName}...`
  currentMeshes = buildMeshes(result.shape, shapes)

  viewer.setMeshes(currentMeshes)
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

function setupTestBox() {
  const btn = document.getElementById('test-box-btn')
  btn?.addEventListener('click', () => {
    try {
      const oc = getOC()
      statusBar.textContent = 'Creating test box...'

      // Try different MakeBox overloads
      let boxMaker: any
      try {
        // _3: (dx, dy, dz)
        boxMaker = new oc.BRepPrimAPI_MakeBox_3(10, 20, 30)
      } catch {
        try {
          // _2: (gp_Pnt, dx, dy, dz)
          const origin = new oc.gp_Pnt_1()
          boxMaker = new oc.BRepPrimAPI_MakeBox_2(origin, 10, 20, 30)
          origin.delete()
        } catch {
          // _1: maybe (gp_Pnt, gp_Pnt)
          const p1 = new oc.gp_Pnt_3(0, 0, 0)
          const p2 = new oc.gp_Pnt_3(10, 20, 30)
          boxMaker = new oc.BRepPrimAPI_MakeBox_1(p1, p2)
          p1.delete(); p2.delete()
        }
      }
      const box = registry.track(boxMaker.Shape())
      boxMaker.delete()
      console.log('[TEST] Box created, ShapeType:', box.ShapeType())

      // Round-trip test: write box as STEP, read it back
      try {
        const writer = new oc.STEPControl_Writer_1()
        writer.Transfer(box, oc.STEPControl_StepModelType.STEPControl_AsIs, true)
        const writeStatus = writer.Write('/test.step')
        console.log('[TEST] STEP write status:', writeStatus)
        const writeVal = typeof writeStatus === 'object' ? writeStatus.value : writeStatus
        if (writeVal === 1) {
          const stepData = oc.FS.readFile('/test.step') as Uint8Array
          console.log('[TEST] Written STEP size:', stepData.length, 'bytes')
          // Show what OCCT writes (for comparison with uploaded files)
          const stepHeader = new TextDecoder('utf-8').decode(stepData.slice(0, 200))
          console.log('[TEST] OCCT STEP header:', stepHeader)

          // Test: re-write via FS.open/write/close (same approach as step-reader.ts)
          let testReader: any = null
          try {
            const fd = oc.FS.open('/test2.step', 'w+')
            oc.FS.write(fd, stepData, 0, stepData.length, 0)
            oc.FS.close(fd)
            testReader = new oc.STEPControl_Reader_1()
            const readStatus2 = testReader.ReadFile('/test2.step')
            const readVal2 = typeof readStatus2 === 'object' ? readStatus2.value : readStatus2
            console.log('[TEST] FS.open/write/close re-read status:', readVal2)
          } finally {
            testReader?.delete()
            try { oc.FS.unlink('/test2.step') } catch { /* ok */ }
          }

          // Also try the original file read-back
          const directReader = new oc.STEPControl_Reader_1()
          try {
            const readStatus = directReader.ReadFile('/test.step')
            console.log('[TEST] Direct STEP read-back status:', readStatus)
          } finally {
            directReader.delete()
            try { oc.FS.unlink('/test.step') } catch { /* ok */ }
          }
        }
        writer.delete()
      } catch (e) {
        console.log('[TEST] STEP round-trip error:', e)
      }

      onShapeLoaded({ shape: box, fileName: 'TestBox (10x20x30)' })
    } catch (e) {
      statusBar.textContent = `Test box error: ${e}`
      console.error('[TEST] Box error:', e)
    }
  })
}

init()
