/**
 * OpenCascade.js WASM Loader
 *
 * Loads opencascade.js v1.1.1 using Vite's asset handling for the WASM binary.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OpenCascadeInstance = any

// @ts-ignore — no type declarations for opencascade.js v1.1.1
import opencascadeWasm from 'opencascade.js/dist/opencascade.wasm.js'
// Vite resolves ?url imports to the served asset path
// @ts-ignore
import wasmUrl from 'opencascade.js/dist/opencascade.wasm.wasm?url'

let _oc: OpenCascadeInstance | null = null

export async function initOC(
  onProgress?: (pct: number) => void,
): Promise<OpenCascadeInstance> {
  if (_oc) return _oc

  onProgress?.(0)

  _oc = await new opencascadeWasm({
    locateFile(path: string) {
      if (path.endsWith('.wasm')) {
        return wasmUrl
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
