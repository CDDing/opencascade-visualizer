import { initOC } from './occ-loader'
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

init()
