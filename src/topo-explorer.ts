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
  private shapeMap: any[] = []
  private nextId = 0

  buildTree(rootShape: any): { tree: TopoNode; shapes: any[] } {
    this.shapeMap = []
    this.nextId = 0
    const tree = this.exploreShape(rootShape)
    return { tree, shapes: this.shapeMap }
  }

  private exploreShape(shape: any): TopoNode {
    const typeVal = shape.ShapeType()
    // ShapeType() may return an enum object with .value or a number directly
    const typeNum = typeof typeVal === 'object' ? typeVal.value : typeVal
    const typeName = SHAPE_TYPE_NAMES[typeNum] ?? `Unknown(${typeNum})`
    const id = this.nextId++
    const shapeIndex = this.shapeMap.length
    this.shapeMap.push(shape)

    const children: TopoNode[] = []

    // Use TopoDS_Iterator for direct children traversal
    // Constructor: TopoDS_Iterator_2(shape, cumOri=true, cumLoc=true)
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

  collectFaceIndices(node: TopoNode): number[] {
    if (node.type === 'Face') return [node.shapeIndex]
    const result: number[] = []
    for (const child of node.children) {
      result.push(...this.collectFaceIndices(child))
    }
    return result
  }

  collectEdgeIndices(node: TopoNode): number[] {
    if (node.type === 'Edge') return [node.shapeIndex]
    const result: number[] = []
    for (const child of node.children) {
      result.push(...this.collectEdgeIndices(child))
    }
    return result
  }
}
