/**
 * Mesh Builder
 *
 * Converts OCCT TopoDS_Shapes into Three.js geometry objects.
 * For small models: per-Face meshes (clickable), per-Edge lines, per-Vertex points.
 * For large models (>MERGE_THRESHOLD faces): merges all faces into a single
 * mesh with a shapeIndex attribute for raycasting-based selection. Edges and
 * vertices are skipped for performance.
 */

import * as THREE from 'three'
import { getOC } from './occ-loader'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ShapeMeshes {
  /** shapeIndex -> THREE.Mesh for each Face (small models only) */
  faceMeshes: Map<number, THREE.Mesh>
  /** shapeIndex -> THREE.LineSegments for each Edge (small models only) */
  edgeLines: Map<number, THREE.LineSegments>
  /** shapeIndex -> THREE.Points for each Vertex (small models only) */
  vertexPoints: Map<number, THREE.Points>
  /** A Group that owns every generated object */
  group: THREE.Group
  /** Merged mesh (large models) — null for small models */
  mergedMesh: THREE.Mesh | null
  /** Triangle index → shapeIndex lookup (large models) */
  triToShape: Uint32Array | null
  /** shapeIndex → [startVertexIndex, count] for vertex color highlighting */
  shapeVertexRanges: Map<number, [number, number]> | null
}

/** Face count above which we switch to merged rendering */
const MERGE_THRESHOLD = 200

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------

const DEFAULT_MATERIAL = new THREE.MeshPhongMaterial({
  color: 0x8899aa,
  specular: 0x222222,
  shininess: 40,
  side: THREE.DoubleSide,
})

const EDGE_MATERIAL = new THREE.LineBasicMaterial({ color: 0x333333 })

const VERTEX_MATERIAL = new THREE.PointsMaterial({
  color: 0xff4444,
  size: 4,
  sizeAttenuation: false,
})

// ---------------------------------------------------------------------------
// Bounding-box helper
// ---------------------------------------------------------------------------

function computeDiagonal(oc: any, shape: any): number {
  const box = new oc.Bnd_Box_1()
  oc.BRepBndLib.Add(shape, box, false)

  let xMin = 0, yMin = 0, zMin = 0
  let xMax = 100, yMax = 100, zMax = 100

  try {
    const oXMin = { current: 0 }
    const oYMin = { current: 0 }
    const oZMin = { current: 0 }
    const oXMax = { current: 0 }
    const oYMax = { current: 0 }
    const oZMax = { current: 0 }
    box.Get(oXMin, oYMin, oZMin, oXMax, oYMax, oZMax)
    xMin = oXMin.current; yMin = oYMin.current; zMin = oZMin.current
    xMax = oXMax.current; yMax = oYMax.current; zMax = oZMax.current
  } catch {
    try {
      const pMin = box.CornerMin()
      const pMax = box.CornerMax()
      xMin = pMin.X(); yMin = pMin.Y(); zMin = pMin.Z()
      xMax = pMax.X(); yMax = pMax.Y(); zMax = pMax.Z()
      pMin.delete?.(); pMax.delete?.()
    } catch {
      // keep defaults
    }
  }

  box.delete()
  return Math.sqrt(
    (xMax - xMin) ** 2 + (yMax - yMin) ** 2 + (zMax - zMin) ** 2,
  )
}

// ---------------------------------------------------------------------------
// Face triangulation extraction (shared by both paths)
// ---------------------------------------------------------------------------

interface FaceGeomData {
  positions: Float32Array
  indices: Uint32Array
  shapeIndex: number
}

function extractFaceGeometry(
  oc: any,
  face: any,
  shapeIndex: number,
): FaceGeomData | null {
  const location = new oc.TopLoc_Location_1()

  let tri: any
  try {
    tri = oc.BRep_Tool.Triangulation(face, location, 0)
  } catch {
    try {
      tri = oc.BRep_Tool.Triangulation(face, location)
    } catch {
      location.delete()
      return null
    }
  }

  if (!tri || tri.IsNull()) {
    location.delete()
    return null
  }

  const triangulation = tri.get()
  const nbNodes = triangulation.NbNodes()
  const nbTriangles = triangulation.NbTriangles()

  if (nbNodes === 0 || nbTriangles === 0) {
    location.delete()
    return null
  }

  const trsf = location.Transformation()
  const hasTransform = !location.IsIdentity()

  // Positions
  const positions = new Float32Array(nbNodes * 3)
  for (let i = 1; i <= nbNodes; i++) {
    const node = triangulation.Node(i)
    let x = node.X(), y = node.Y(), z = node.Z()

    if (hasTransform) {
      const pnt = new oc.gp_Pnt_3(x, y, z)
      pnt.Transform(trsf)
      x = pnt.X(); y = pnt.Y(); z = pnt.Z()
      pnt.delete()
    }

    const idx = (i - 1) * 3
    positions[idx] = x
    positions[idx + 1] = y
    positions[idx + 2] = z
    node.delete?.()
  }

  // Indices (flip winding if face is REVERSED)
  const orientVal = face.Orientation_1()
  const orientNum = typeof orientVal === 'object' ? orientVal.value : orientVal
  const reversed = orientNum === 1

  const indices = new Uint32Array(nbTriangles * 3)
  for (let i = 1; i <= nbTriangles; i++) {
    const triangle = triangulation.Triangle(i)
    const v1 = triangle.Value(1) - 1
    const v2 = triangle.Value(2) - 1
    const v3 = triangle.Value(3) - 1

    const base = (i - 1) * 3
    if (reversed) {
      indices[base] = v1; indices[base + 1] = v3; indices[base + 2] = v2
    } else {
      indices[base] = v1; indices[base + 1] = v2; indices[base + 2] = v3
    }
    triangle.delete?.()
  }

  location.delete()
  return { positions, indices, shapeIndex }
}

// ---------------------------------------------------------------------------
// Merged mesh builder (large models)
// ---------------------------------------------------------------------------

const DEFAULT_COLOR = new THREE.Color(0x8899aa)

function buildMergedFaceMesh(faceData: FaceGeomData[]): {
  mesh: THREE.Mesh
  triToShape: Uint32Array
  shapeVertexRanges: Map<number, [number, number]>
} {
  let totalVerts = 0, totalTris = 0
  for (const fd of faceData) {
    totalVerts += fd.positions.length / 3
    totalTris += fd.indices.length / 3
  }

  const positions = new Float32Array(totalVerts * 3)
  const colors = new Float32Array(totalVerts * 3)
  const indices = new Uint32Array(totalTris * 3)
  const triToShape = new Uint32Array(totalTris)
  const shapeVertexRanges = new Map<number, [number, number]>()

  let vertOffset = 0, triOffset = 0
  for (const fd of faceData) {
    const nVerts = fd.positions.length / 3
    const nTris = fd.indices.length / 3

    positions.set(fd.positions, vertOffset * 3)

    // Default vertex colors
    for (let v = 0; v < nVerts; v++) {
      const ci = (vertOffset + v) * 3
      colors[ci] = DEFAULT_COLOR.r
      colors[ci + 1] = DEFAULT_COLOR.g
      colors[ci + 2] = DEFAULT_COLOR.b
    }

    // Track vertex range per shapeIndex
    shapeVertexRanges.set(fd.shapeIndex, [vertOffset, nVerts])

    for (let i = 0; i < fd.indices.length; i++) {
      indices[triOffset * 3 + i] = fd.indices[i] + vertOffset
    }
    for (let i = 0; i < nTris; i++) {
      triToShape[triOffset + i] = fd.shapeIndex
    }

    vertOffset += nVerts
    triOffset += nTris
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()

  const material = new THREE.MeshPhongMaterial({
    vertexColors: true,
    specular: 0x222222,
    shininess: 40,
    side: THREE.DoubleSide,
  })

  const mesh = new THREE.Mesh(geometry, material)
  return { mesh, triToShape, shapeVertexRanges }
}

// ---------------------------------------------------------------------------
// Edge / Vertex builders (small models only)
// ---------------------------------------------------------------------------

function buildEdgeLine(
  oc: any, edge: any, shapeIndex: number,
): THREE.LineSegments | null {
  const location = new oc.TopLoc_Location_1()

  let polygon: any = null
  try { polygon = oc.BRep_Tool.Polygon3D(edge, location) } catch {
    location.delete()
    return null
  }

  if (!polygon || polygon.IsNull()) {
    const line = buildEdgeFromCurve(oc, edge, shapeIndex)
    location.delete()
    return line
  }

  const poly = polygon.get()
  const nbNodes = poly.NbNodes()
  if (nbNodes < 2) { location.delete(); return null }

  const trsf = location.Transformation()
  const hasTransform = !location.IsIdentity()

  const positions = new Float32Array((nbNodes - 1) * 6)
  let prev = getPolygonNode(oc, poly, 1, trsf, hasTransform)

  for (let i = 2; i <= nbNodes; i++) {
    const cur = getPolygonNode(oc, poly, i, trsf, hasTransform)
    const base = (i - 2) * 6
    positions[base] = prev[0]; positions[base + 1] = prev[1]; positions[base + 2] = prev[2]
    positions[base + 3] = cur[0]; positions[base + 4] = cur[1]; positions[base + 5] = cur[2]
    prev = cur
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const line = new THREE.LineSegments(geometry, EDGE_MATERIAL)
  line.userData.shapeIndex = shapeIndex
  location.delete()
  return line
}

function getPolygonNode(
  oc: any, poly: any, index: number, trsf: any, hasTransform: boolean,
): [number, number, number] {
  const node = poly.Node(index)
  let x = node.X(), y = node.Y(), z = node.Z()
  node.delete?.()
  if (hasTransform) {
    const pnt = new oc.gp_Pnt_3(x, y, z)
    pnt.Transform(trsf)
    x = pnt.X(); y = pnt.Y(); z = pnt.Z()
    pnt.delete()
  }
  return [x, y, z]
}

function buildEdgeFromCurve(
  oc: any, edge: any, shapeIndex: number,
): THREE.LineSegments | null {
  try {
    const adaptor = new oc.BRepAdaptor_Curve_2(edge)
    const first = adaptor.FirstParameter()
    const last = adaptor.LastParameter()
    const nbSamples = 32
    const step = (last - first) / nbSamples
    const points: number[] = []

    for (let i = 0; i <= nbSamples; i++) {
      const u = first + i * step
      const pnt = adaptor.Value(u)
      points.push(pnt.X(), pnt.Y(), pnt.Z())
      pnt.delete?.()
    }
    adaptor.delete()

    if (points.length < 6) return null

    const nPts = points.length / 3
    const positions = new Float32Array((nPts - 1) * 6)
    for (let i = 0; i < nPts - 1; i++) {
      const base = i * 6, s = i * 3
      positions[base] = points[s]; positions[base + 1] = points[s + 1]; positions[base + 2] = points[s + 2]
      positions[base + 3] = points[s + 3]; positions[base + 4] = points[s + 4]; positions[base + 5] = points[s + 5]
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const line = new THREE.LineSegments(geometry, EDGE_MATERIAL)
    line.userData.shapeIndex = shapeIndex
    return line
  } catch {
    return null
  }
}

function buildVertexPoint(
  oc: any, vertex: any, shapeIndex: number,
): THREE.Points | null {
  try {
    const pnt = oc.BRep_Tool.Pnt(vertex)
    const x = pnt.X(), y = pnt.Y(), z = pnt.Z()
    pnt.delete?.()
    const positions = new Float32Array([x, y, z])
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const points = new THREE.Points(geometry, VERTEX_MATERIAL)
    points.userData.shapeIndex = shapeIndex
    return points
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function buildMeshes(rootShape: any, shapes: any[]): ShapeMeshes {
  const oc = getOC()
  const group = new THREE.Group()
  const faceMeshes = new Map<number, THREE.Mesh>()
  const edgeLines = new Map<number, THREE.LineSegments>()
  const vertexPoints = new Map<number, THREE.Points>()

  // --- Adaptive deflection ---
  const diagonal = computeDiagonal(oc, rootShape)
  const deflection = Math.max(diagonal * 0.001, 0.01)
  console.log(`[MESH] Bounding diagonal: ${diagonal}, deflection: ${deflection}`)

  // --- Tessellate ---
  try {
    const mesher = new oc.BRepMesh_IncrementalMesh_2(
      rootShape, deflection, false, deflection * 5, true,
    )
    mesher.delete()
    console.log('[MESH] Tessellation complete')
  } catch (e) {
    console.error('[MESH] Tessellation FAILED:', e)
  }

  // --- Count faces to decide strategy ---
  let faceCount = 0
  for (let i = 0; i < shapes.length; i++) {
    const tv = shapes[i].ShapeType()
    const tn = typeof tv === 'object' ? tv.value : tv
    if (tn === 4) faceCount++
  }

  const useMerged = faceCount > MERGE_THRESHOLD
  console.log(`[MESH] ${faceCount} faces, strategy: ${useMerged ? 'MERGED' : 'per-face'} (threshold: ${MERGE_THRESHOLD})`)

  // --- Extract face geometry data ---
  const faceDataList: FaceGeomData[] = []

  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i]
    const tv = shape.ShapeType()
    const tn = typeof tv === 'object' ? tv.value : tv

    if (tn === 4) {
      try {
        const face = oc.TopoDS.Face_1 ? oc.TopoDS.Face_1(shape) : oc.TopoDS.Face(shape)
        const data = extractFaceGeometry(oc, face, i)
        if (data) {
          if (useMerged) {
            faceDataList.push(data)
          } else {
            // Build individual mesh
            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
            geometry.setIndex(new THREE.BufferAttribute(data.indices, 1))
            geometry.computeVertexNormals()
            const mesh = new THREE.Mesh(geometry, DEFAULT_MATERIAL.clone())
            mesh.userData.shapeIndex = i
            faceMeshes.set(i, mesh)
            group.add(mesh)
          }
        }
      } catch { /* skip */ }
    } else if (!useMerged && tn === 6) {
      try {
        const edge = oc.TopoDS.Edge_1 ? oc.TopoDS.Edge_1(shape) : oc.TopoDS.Edge(shape)
        const line = buildEdgeLine(oc, edge, i)
        if (line) { edgeLines.set(i, line); group.add(line) }
      } catch { /* skip */ }
    } else if (!useMerged && tn === 7) {
      try {
        const vertex = oc.TopoDS.Vertex_1 ? oc.TopoDS.Vertex_1(shape) : oc.TopoDS.Vertex(shape)
        const pt = buildVertexPoint(oc, vertex, i)
        if (pt) { vertexPoints.set(i, pt); group.add(pt) }
      } catch { /* skip */ }
    }
  }

  // --- Build merged mesh if needed ---
  let mergedMesh: THREE.Mesh | null = null
  let triToShape: Uint32Array | null = null
  let shapeVertexRanges: Map<number, [number, number]> | null = null

  if (useMerged && faceDataList.length > 0) {
    const result = buildMergedFaceMesh(faceDataList)
    mergedMesh = result.mesh
    triToShape = result.triToShape
    shapeVertexRanges = result.shapeVertexRanges
    group.add(mergedMesh)
    console.log(`[MESH] Merged: ${faceDataList.length} faces → 1 draw call, ${triToShape.length} triangles`)
  }

  console.log(`[MESH] Built: ${faceMeshes.size} individual faces, ${edgeLines.size} edges, ${vertexPoints.size} vertices`)
  return { faceMeshes, edgeLines, vertexPoints, group, mergedMesh, triToShape, shapeVertexRanges }
}

/**
 * Dispose all Three.js geometries and materials.
 */
export function disposeMeshes(sm: ShapeMeshes): void {
  sm.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Points) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) {
        obj.material.forEach((m) => m.dispose())
      } else {
        obj.material.dispose()
      }
    }
  })
  sm.faceMeshes.clear()
  sm.edgeLines.clear()
  sm.vertexPoints.clear()
}
