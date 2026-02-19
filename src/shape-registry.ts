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
