/**
 * OpenCascade.js WASM Loader
 *
 * Loads opencascade.js v1.1.1 with CDN-based WASM fetching and
 * exposes a singleton accessor for the initialized OC instance.
 */

// opencascade.js v1.1.1 ships no TypeScript declarations.
// We represent the loaded instance as an opaque handle; downstream
// modules can narrow the type via their own local typings when needed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type OpenCascadeInstance = any

// The v1.1.1 dist barrel (index.js) re-exports a named helper that
// constructs and returns the Emscripten module. Because the package
// has no TS types we import with a blanket declaration below.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — no type declarations for opencascade.js v1.1.1
import opencascadeWasm from 'opencascade.js/dist/opencascade.wasm.js'

const CDN_BASE =
  'https://cdn.jsdelivr.net/npm/opencascade.js@1.1.1/dist'

let _oc: OpenCascadeInstance | null = null

/**
 * Initialise the OpenCascade WASM module (singleton).
 *
 * The heavy .wasm binary (~63 MB) is fetched from jsDelivr CDN so that
 * it is not bundled into the application output.
 *
 * @param onProgress  Optional callback receiving a 0-100 percentage.
 *                    Because the Emscripten module used by v1.1.1 does
 *                    not surface granular download progress, we report
 *                    only 0 (started) and 100 (ready).
 */
export async function initOC(
  onProgress?: (pct: number) => void,
): Promise<OpenCascadeInstance> {
  if (_oc) return _oc

  onProgress?.(0)

  _oc = await new opencascadeWasm({
    locateFile(path: string) {
      if (path.endsWith('.wasm')) {
        return `${CDN_BASE}/${path}`
      }
      return path
    },
  })

  onProgress?.(100)
  return _oc
}

/**
 * Return the already-initialised OpenCascade instance.
 *
 * @throws if {@link initOC} has not been called / awaited yet.
 */
export function getOC(): OpenCascadeInstance {
  if (!_oc) throw new Error('OpenCascade not initialized. Call initOC() first.')
  return _oc
}
