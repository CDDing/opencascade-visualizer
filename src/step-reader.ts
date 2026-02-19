/**
 * STEP / BREP File Reader
 *
 * Reads STEP (.step, .stp) and BREP (.brep, .brp) files using the
 * opencascade.js v1.1.1 WASM module. Files are temporarily written to
 * the Emscripten virtual filesystem, parsed by the appropriate OCCT
 * reader, and cleaned up afterwards.
 */

import { getOC } from './occ-loader'
import { registry } from './shape-registry'

/** Result returned after successfully reading a CAD file. */
export interface ReadResult {
  /** The parsed TopoDS_Shape (WASM handle). */
  shape: any // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Original file name for display purposes. */
  fileName: string
}

/**
 * Read a STEP file from raw bytes and return the resulting shape.
 *
 * @param fileName     Name to use inside the Emscripten VFS.
 * @param fileContent  Raw file bytes.
 * @throws If the STEP reader cannot parse the file or the result is null.
 */
let stepControllerInitialized = false

export function readSTEP(fileName: string, fileContent: Uint8Array): ReadResult {
  const oc = getOC()

  // Initialize STEP/IGES controllers (required before first use)
  if (!stepControllerInitialized) {
    // Static method — try multiple binding patterns
    try { oc.STEPControl_Controller.Init() } catch (e1) {
      console.log('[STEP] Static Init failed, trying instance:', e1)
      try {
        const ctrl = new oc.STEPControl_Controller()
        ctrl.Init_1 ? ctrl.Init_1() : ctrl.Init()
        ctrl.delete?.()
      } catch (e2) {
        console.log('[STEP] Instance Init failed, trying XSAlgo:', e2)
        try { oc.XSAlgo.Init() } catch (e3) {
          console.warn('[STEP] All init attempts failed:', e3)
        }
      }
    }
    stepControllerInitialized = true
    console.log('[STEP] Controller init attempted')
  }

  // Write to Emscripten VFS — use absolute path for FS.writeFile,
  // but bare filename for ReadFile (confirmed pattern from CascadeStudio/Replicad)
  const safeName = 'input.step'
  const vfsPath = `/${safeName}`

  try { oc.FS.unlink(vfsPath) } catch { /* ok if not exists */ }
  oc.FS.writeFile(vfsPath, fileContent)
  console.log(`[STEP] Wrote ${fileContent.length} bytes to VFS`)

  const reader = new oc.STEPControl_Reader_1()

  try {
    // Key: pass bare filename (no leading slash) to ReadFile
    const status = reader.ReadFile(safeName)

    // Debug: log actual status
    const statusVal = typeof status === 'object' ? status.value : status
    console.log(`[STEP] ReadFile status:`, status, `value:`, statusVal)

    // IFSelect_RetDone = 1
    if (statusVal !== 1) {
      throw new Error(`STEP read failed with status: ${statusVal}`)
    }

    // TransferRoots: try multiple overloads for v1.1.1 compat
    try {
      reader.TransferRoots(new oc.Message_ProgressRange_1())
    } catch {
      try { reader.TransferRoots(new oc.Handle_Message_ProgressIndicator_1()) } catch {
        reader.TransferRoots()
      }
    }
    const nShapes = reader.NbShapes()
    console.log(`[STEP] TransferRoots done, NbShapes: ${nShapes}`)
    const shape = registry.track(reader.OneShape())

    if (shape.IsNull()) {
      throw new Error('STEP file produced a null shape')
    }

    return { shape, fileName }
  } finally {
    reader.delete()
    try { oc.FS.unlink(vfsPath) } catch { /* already removed */ }
  }
}

/**
 * Read a BREP file from raw bytes and return the resulting shape.
 *
 * @param fileName     Name to use inside the Emscripten VFS.
 * @param fileContent  Raw file bytes.
 * @throws If the BREP reader cannot parse the file.
 */
export function readBREP(fileName: string, fileContent: Uint8Array): ReadResult {
  const oc = getOC()

  const safeName = 'input.brep'
  const vfsPath = `/${safeName}`
  oc.FS.writeFile(vfsPath, fileContent)

  const shape = registry.track(new oc.TopoDS_Shape())
  const builder = new oc.BRep_Builder()

  try {
    let success: boolean
    try {
      success = oc.BRepTools.Read_2(shape, safeName, builder, new oc.Message_ProgressRange_1())
    } catch {
      try {
        success = oc.BRepTools.Read_2(shape, safeName, builder, new oc.Handle_Message_ProgressIndicator_1())
      } catch {
        success = oc.BRepTools.Read_1(shape, safeName, builder)
      }
    }

    if (!success || shape.IsNull()) {
      shape.delete()
      registry.untrack(shape)
      throw new Error('BREP read failed or produced null shape')
    }

    return { shape, fileName }
  } finally {
    builder.delete()
    try { oc.FS.unlink(vfsPath) } catch { /* already removed */ }
  }
}

/**
 * Read a CAD file (STEP or BREP) from a browser {@link File} object.
 *
 * Dispatches to {@link readSTEP} or {@link readBREP} based on the file
 * extension. Returns a promise so it can be used directly from
 * drag-and-drop or file-input event handlers.
 *
 * @throws If the file format is unsupported or the underlying reader fails.
 */
export function readFile(file: File): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => {
      try {
        const content = new Uint8Array(reader.result as ArrayBuffer)
        const name = file.name.toLowerCase()

        if (name.endsWith('.step') || name.endsWith('.stp')) {
          resolve(readSTEP(file.name, content))
        } else if (name.endsWith('.brep') || name.endsWith('.brp')) {
          resolve(readBREP(file.name, content))
        } else {
          reject(new Error(`Unsupported file format: ${file.name}`))
        }
      } catch (e) {
        reject(e)
      }
    }

    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}
