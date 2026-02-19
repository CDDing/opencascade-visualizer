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
        case 'Face': this.addFaceProps(oc, shape, props); break
        case 'Edge': this.addEdgeProps(oc, shape, props); break
        case 'Vertex': this.addVertexProps(oc, shape, props); break
        case 'Solid': this.addSolidProps(oc, shape, props); break
      }
    } catch { /* property extraction may fail for some shapes */ }

    for (const [key, val] of props) {
      const row = document.createElement('div')
      row.className = 'prop-row'
      row.innerHTML = `<span class="prop-key">${key}</span><span class="prop-val">${val}</span>`
      this.container.appendChild(row)
    }
  }

  clear() {
    this.container.innerHTML = '<div class="prop-row"><span class="prop-key" style="flex:1">Select a shape</span></div>'
  }

  private addFaceProps(oc: any, face: any, props: [string, string][]) {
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
    pnt.delete?.()
  }

  private addSolidProps(oc: any, solid: any, props: [string, string][]) {
    try {
      const gprops = new oc.GProp_GProps_1()
      oc.BRepGProp.VolumeProperties_1(solid, gprops, 1e-6, false, false)
      props.push(['Volume', gprops.Mass().toFixed(4)])
      gprops.delete()
    } catch { /* skip */ }
  }

  private orientationName(val: any): string {
    const v = typeof val === 'object' ? val.value : val
    return ['FORWARD', 'REVERSED', 'INTERNAL', 'EXTERNAL'][v] ?? `Unknown(${v})`
  }
}
