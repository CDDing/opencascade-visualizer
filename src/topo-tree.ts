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
  private selectedEl: HTMLElement | null = null
  private onSelect: TreeSelectCallback | null = null
  private onDblClick: TreeDblClickCallback | null = null
  private nodeElements = new Map<number, HTMLElement>()

  constructor(container: HTMLElement) {
    this.container = container
  }

  setSelectCallback(cb: TreeSelectCallback) { this.onSelect = cb }
  setDblClickCallback(cb: TreeDblClickCallback) { this.onDblClick = cb }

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
    if (this.selectedEl) { this.selectedEl.classList.remove('selected'); this.selectedEl = null }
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
