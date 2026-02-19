import type { TopoNode } from './topo-explorer'

const TYPE_ICONS: Record<string, string> = {
  Compound: '\u{1F4E6}',  // 📦
  CompSolid: '\u{1F9CA}', // 🧊
  Solid: '\u{1F9CA}',     // 🧊
  Shell: '\u{1F41A}',     // 🐚
  Face: '\u25FB',          // ◻
  Wire: '\u{1F517}',      // 🔗
  Edge: '\u2500',          // ─
  Vertex: '\u2022',        // •
}

export type TreeSelectCallback = (node: TopoNode) => void
export type TreeDblClickCallback = (node: TopoNode) => void

export class TopoTree {
  private container: HTMLElement
  private breadcrumbEl: HTMLElement
  private treeEl: HTMLElement
  private selectedEl: HTMLElement | null = null
  private onSelect: TreeSelectCallback | null = null
  private onDblClick: TreeDblClickCallback | null = null
  private nodeElements = new Map<number, HTMLElement>()
  private parentMap = new Map<number, TopoNode | null>()
  private nodeMap = new Map<number, TopoNode>()

  constructor(container: HTMLElement) {
    this.container = container

    // Create breadcrumb bar
    this.breadcrumbEl = document.createElement('div')
    this.breadcrumbEl.className = 'tree-breadcrumb'
    this.container.appendChild(this.breadcrumbEl)

    // Create tree container
    this.treeEl = document.createElement('div')
    this.treeEl.className = 'tree-body'
    this.container.appendChild(this.treeEl)
  }

  setSelectCallback(cb: TreeSelectCallback) { this.onSelect = cb }
  setDblClickCallback(cb: TreeDblClickCallback) { this.onDblClick = cb }

  render(tree: TopoNode) {
    this.treeEl.innerHTML = ''
    this.nodeElements.clear()
    this.parentMap.clear()
    this.nodeMap.clear()
    this.breadcrumbEl.innerHTML = ''
    this.selectedEl = null

    this.buildMaps(tree, null)
    this.treeEl.appendChild(this.createNodeEl(tree))
  }

  selectByShapeIndex(shapeIndex: number) {
    if (this.selectedEl) this.selectedEl.classList.remove('selected')
    const el = this.nodeElements.get(shapeIndex)
    if (el) {
      el.classList.add('selected')
      el.scrollIntoView({ block: 'nearest' })
      this.selectedEl = el
    }
    const node = this.nodeMap.get(shapeIndex)
    if (node) this.updateBreadcrumb(node)
  }

  clearSelection() {
    if (this.selectedEl) { this.selectedEl.classList.remove('selected'); this.selectedEl = null }
    this.breadcrumbEl.innerHTML = ''
  }

  private buildMaps(node: TopoNode, parent: TopoNode | null) {
    this.parentMap.set(node.shapeIndex, parent)
    this.nodeMap.set(node.shapeIndex, node)
    for (const child of node.children) {
      this.buildMaps(child, node)
    }
  }

  private getAncestors(node: TopoNode): TopoNode[] {
    const path: TopoNode[] = []
    const visited = new Set<number>()
    let current: TopoNode | null | undefined = node
    while (current) {
      if (visited.has(current.shapeIndex)) break
      visited.add(current.shapeIndex)
      path.unshift(current)
      current = this.parentMap.get(current.shapeIndex) ?? null
    }
    return path
  }

  private updateBreadcrumb(node: TopoNode) {
    this.breadcrumbEl.innerHTML = ''
    const path = this.getAncestors(node)

    for (let i = 0; i < path.length; i++) {
      const ancestor = path[i]

      if (i > 0) {
        const sep = document.createElement('span')
        sep.className = 'breadcrumb-sep'
        sep.textContent = '\u203A' // ›
        this.breadcrumbEl.appendChild(sep)
      }

      const crumb = document.createElement('span')
      crumb.className = 'breadcrumb-item'
      if (i === path.length - 1) crumb.classList.add('active')

      const icon = TYPE_ICONS[ancestor.type] || '?'
      const label = `${icon} ${ancestor.type}_${ancestor.id}`
      crumb.textContent = label
      crumb.title = label

      crumb.addEventListener('click', (e) => {
        e.stopPropagation()
        // Select this ancestor — triggers highlight + outline
        this.onSelect?.(ancestor)
        if (this.selectedEl) this.selectedEl.classList.remove('selected')
        const el = this.nodeElements.get(ancestor.shapeIndex)
        if (el) {
          el.classList.add('selected')
          el.scrollIntoView({ block: 'nearest' })
          this.selectedEl = el
        }
        this.updateBreadcrumb(ancestor)
      })

      this.breadcrumbEl.appendChild(crumb)
    }
    this.breadcrumbEl.scrollLeft = this.breadcrumbEl.scrollWidth
  }

  private createNodeEl(node: TopoNode): HTMLElement {
    const wrapper = document.createElement('div')
    const hasChildren = node.children.length > 0

    const label = document.createElement('div')
    label.className = 'tree-node'
    this.nodeElements.set(node.shapeIndex, label)

    const toggle = document.createElement('span')
    toggle.className = 'tree-toggle'
    toggle.textContent = hasChildren ? '\u25BC' : ' ' // ▼ or space
    label.appendChild(toggle)

    const icon = document.createElement('span')
    icon.className = 'tree-icon'
    icon.textContent = TYPE_ICONS[node.type] || '?'
    label.appendChild(icon)

    const text = document.createElement('span')
    text.textContent = `${node.type}_${node.id}`
    label.appendChild(text)

    label.addEventListener('click', (e) => {
      e.stopPropagation()
      this.onSelect?.(node)
      if (this.selectedEl) this.selectedEl.classList.remove('selected')
      label.classList.add('selected')
      this.selectedEl = label
      this.updateBreadcrumb(node)
    })

    label.addEventListener('dblclick', (e) => {
      e.stopPropagation()
      this.onDblClick?.(node)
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
        toggle.textContent = collapsed ? '\u25B6' : '\u25BC' // ▶ or ▼
      })
    }

    return wrapper
  }
}
