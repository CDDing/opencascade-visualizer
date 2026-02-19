/**
 * Mesh Builder
 *
 * Converts OCCT TopoDS_Shapes into Three.js geometry objects.
 * Generates per-Face meshes, per-Edge line segments, and per-Vertex points
 * from the BRep tessellation produced by BRepMesh_IncrementalMesh.
 *
 * The deflection parameter is computed adaptively from the shape bounding box
 * diagonal, ensuring reasonable tessellation quality across different scales.
 */

import * as THREE from 'three'
import { getOC } from './occ-loader'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ShapeMeshes {
  /** shapeIndex -> THREE.Mesh for each Face in the shape tree */
  faceMeshes: Map<number, THREE.Mesh>
  /** shapeIndex -> THREE.LineSegments for each Edge */
  edgeLines: Map<number, THREE.LineSegments>
  /** shapeIndex -> THREE.Points for each Vertex */
  vertexPoints: Map<number, THREE.Points>
  /** A Group that owns every generated object (faces + edges + vertices) */
  group: THREE.Group
}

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

/**
 * Compute the diagonal length of the bounding box around `shape`.
 *
 * opencascade.js v1.1.1 (Emscripten) exposes `Bnd_Box.Get` with six
 * reference-like parameters. In the JS binding these are plain objects
 * `{ current: <number> }` whose `.current` property is written to by
 * the C++ side.
 */
function computeDiagonal(oc: any, shape: any): number {
  const box = new oc.Bnd_Box_1()
  oc.BRepBndLib.Add(shape, box, false)

  let xMin = 0, yMin = 0, zMin = 0
  let xMax = 100, yMax = 100, zMax = 100

  try {
    // Emscripten out-parameter pattern: pass objects with `current` property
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
    // Fallback: try CornerMin / CornerMax if Get() is unavailable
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
// Face -> Mesh
// ---------------------------------------------------------------------------

function buildFaceMesh(
  oc: any,
  face: any,
  shapeIndex: number,
): THREE.Mesh | null {
  const location = new oc.TopLoc_Location_1()

  let tri: any
  try {
    tri = oc.BRep_Tool.Triangulation(face, location, 0)
  } catch {
    // Some overloads accept only 2 args (face, location)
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

  // --- Collect transformation from location ---
  const trsf = location.Transformation()
  const hasTransform = !location.IsIdentity()

  // --- Positions ---
  const positions = new Float32Array(nbNodes * 3)
  for (let i = 1; i <= nbNodes; i++) {
    const node = triangulation.Node(i)
    let x = node.X()
    let y = node.Y()
    let z = node.Z()

    if (hasTransform) {
      // Apply the location transform via gp_Pnt.Transform
      const pnt = new oc.gp_Pnt_3(x, y, z)
      pnt.Transform(trsf)
      x = pnt.X(); y = pnt.Y(); z = pnt.Z()
      pnt.delete()
    }

    const idx = (i - 1) * 3
    positions[idx] = x
    positions[idx + 1] = y
    positions[idx + 2] = z

    // If Node returns a handle that needs cleanup
    node.delete?.()
  }

  // --- Indices ---
  // Determine face orientation; if REVERSED (value 1) we flip winding
  const orientVal = face.Orientation_1()
  const orientNum = typeof orientVal === 'object' ? orientVal.value : orientVal
  const reversed = orientNum === 1

  const indices = new Uint32Array(nbTriangles * 3)
  for (let i = 1; i <= nbTriangles; i++) {
    const triangle = triangulation.Triangle(i)
    // Value() is 1-indexed; subtract 1 for zero-based buffer indices
    const v1 = triangle.Value(1) - 1
    const v2 = triangle.Value(2) - 1
    const v3 = triangle.Value(3) - 1

    const base = (i - 1) * 3
    if (reversed) {
      indices[base] = v1
      indices[base + 1] = v3
      indices[base + 2] = v2
    } else {
      indices[base] = v1
      indices[base + 1] = v2
      indices[base + 2] = v3
    }

    triangle.delete?.()
  }

  // --- Build Three.js geometry ---
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()

  const mesh = new THREE.Mesh(geometry, DEFAULT_MATERIAL.clone())
  mesh.userData.shapeIndex = shapeIndex

  location.delete()
  return mesh
}

// ---------------------------------------------------------------------------
// Edge -> LineSegments
// ---------------------------------------------------------------------------

function buildEdgeLine(
  oc: any,
  edge: any,
  shapeIndex: number,
): THREE.LineSegments | null {
  const location = new oc.TopLoc_Location_1()

  let polygon: any = null
  try {
    polygon = oc.BRep_Tool.Polygon3D(edge, location)
  } catch {
    location.delete()
    return null
  }

  if (!polygon || polygon.IsNull()) {
    // Fallback: try to extract a polyline from an adjacent face triangulation
    const line = buildEdgeFromCurve(oc, edge, shapeIndex)
    location.delete()
    return line
  }

  const poly = polygon.get()
  const nbNodes = poly.NbNodes()

  if (nbNodes < 2) {
    location.delete()
    return null
  }

  const trsf = location.Transformation()
  const hasTransform = !location.IsIdentity()

  // LineSegments expects pairs of points: [p0,p1, p1,p2, p2,p3, ...]
  const positions = new Float32Array((nbNodes - 1) * 6)
  let prev = getPolygonNode(oc, poly, 1, trsf, hasTransform)

  for (let i = 2; i <= nbNodes; i++) {
    const cur = getPolygonNode(oc, poly, i, trsf, hasTransform)
    const base = (i - 2) * 6
    positions[base] = prev[0]
    positions[base + 1] = prev[1]
    positions[base + 2] = prev[2]
    positions[base + 3] = cur[0]
    positions[base + 4] = cur[1]
    positions[base + 5] = cur[2]
    prev = cur
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

  const line = new THREE.LineSegments(geometry, EDGE_MATERIAL)
  line.userData.shapeIndex = shapeIndex

  location.delete()
  return line
}

/**
 * Extract a single node (1-indexed) from a Poly_Polygon3D and optionally
 * apply the location transformation. Returns [x, y, z].
 */
function getPolygonNode(
  oc: any,
  poly: any,
  index: number,
  trsf: any,
  hasTransform: boolean,
): [number, number, number] {
  const node = poly.Node(index)
  let x = node.X()
  let y = node.Y()
  let z = node.Z()
  node.delete?.()

  if (hasTransform) {
    const pnt = new oc.gp_Pnt_3(x, y, z)
    pnt.Transform(trsf)
    x = pnt.X(); y = pnt.Y(); z = pnt.Z()
    pnt.delete()
  }

  return [x, y, z]
}

/**
 * Fallback edge tessellation using BRepAdaptor_Curve and GCPnts_TangentialDeflection.
 * Used when Polygon3D is not available (edge not attached to a meshed face).
 */
function buildEdgeFromCurve(
  oc: any,
  edge: any,
  shapeIndex: number,
): THREE.LineSegments | null {
  try {
    const adaptor = new oc.BRepAdaptor_Curve_2(edge)
    const first = adaptor.FirstParameter()
    const last = adaptor.LastParameter()

    // Sample the curve at evenly spaced parameters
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

    // Build line-segment pairs
    const nPts = points.length / 3
    const positions = new Float32Array((nPts - 1) * 6)
    for (let i = 0; i < nPts - 1; i++) {
      const base = i * 6
      const s = i * 3
      positions[base] = points[s]
      positions[base + 1] = points[s + 1]
      positions[base + 2] = points[s + 2]
      positions[base + 3] = points[s + 3]
      positions[base + 4] = points[s + 4]
      positions[base + 5] = points[s + 5]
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

// ---------------------------------------------------------------------------
// Vertex -> Points
// ---------------------------------------------------------------------------

function buildVertexPoint(
  oc: any,
  vertex: any,
  shapeIndex: number,
): THREE.Points | null {
  try {
    const pnt = oc.BRep_Tool.Pnt(vertex)
    const x = pnt.X()
    const y = pnt.Y()
    const z = pnt.Z()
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

/**
 * Build Three.js meshes, lines, and points from an OCCT shape tree.
 *
 * @param rootShape  The top-level TopoDS_Shape.
 * @param shapes     Flat array of sub-shapes as returned by
 *                   `TopoExplorer.buildTree().shapes` (indexed by shapeIndex).
 * @returns          A {@link ShapeMeshes} object containing Maps keyed by
 *                   shapeIndex and a parent THREE.Group.
 */
export function buildMeshes(rootShape: any, shapes: any[]): ShapeMeshes {
  const oc = getOC()
  const group = new THREE.Group()
  const faceMeshes = new Map<number, THREE.Mesh>()
  const edgeLines = new Map<number, THREE.LineSegments>()
  const vertexPoints = new Map<number, THREE.Points>()

  // --- Adaptive deflection from bounding-box diagonal ---
  const diagonal = computeDiagonal(oc, rootShape)
  const deflection = Math.max(diagonal * 0.001, 0.01)

  // --- Tessellate the entire shape at once ---
  const mesher = new oc.BRepMesh_IncrementalMesh_2(
    rootShape,
    deflection,
    false,
    deflection * 5,
    true,
  )
  mesher.delete()

  // --- Convert each sub-shape to Three.js objects ---
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i]
    const typeVal = shape.ShapeType()
    const typeNum = typeof typeVal === 'object' ? typeVal.value : typeVal

    if (typeNum === 4) {
      // Face
      const mesh = buildFaceMesh(oc, shape, i)
      if (mesh) {
        faceMeshes.set(i, mesh)
        group.add(mesh)
      }
    } else if (typeNum === 6) {
      // Edge
      const line = buildEdgeLine(oc, shape, i)
      if (line) {
        edgeLines.set(i, line)
        group.add(line)
      }
    } else if (typeNum === 7) {
      // Vertex
      const pt = buildVertexPoint(oc, shape, i)
      if (pt) {
        vertexPoints.set(i, pt)
        group.add(pt)
      }
    }
  }

  return { faceMeshes, edgeLines, vertexPoints, group }
}

/**
 * Dispose all Three.js geometries and materials owned by a {@link ShapeMeshes}
 * instance.  Call this before discarding a ShapeMeshes to avoid GPU leaks.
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
