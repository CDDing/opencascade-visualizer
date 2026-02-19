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
export function readSTEP(fileName: string, fileContent: Uint8Array): ReadResult {
  const oc = getOC()

  // Write file into the Emscripten virtual filesystem
  const vfsPath = `/${fileName}`
  oc.FS.writeFile(vfsPath, fileContent)

  const reader = new oc.STEPControl_Reader_1()

  try {
    const status = reader.ReadFile(vfsPath)

    // IFSelect_RetDone is typically value 1 in opencascade.js v1.x
    if (status.value !== 1) {
      throw new Error(`STEP read failed with status: ${status.value}`)
    }

    // TransferRoots: try with Message_ProgressRange (v1.1.1), fallback to no-arg
    try {
      reader.TransferRoots(new oc.Message_ProgressRange_1())
    } catch {
      try { reader.TransferRoots(new oc.Handle_Message_ProgressIndicator_1()) } catch {
        reader.TransferRoots()
      }
    }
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

  const vfsPath = `/${fileName}`
  oc.FS.writeFile(vfsPath, fileContent)

  const shape = registry.track(new oc.TopoDS_Shape())
  const builder = new oc.BRep_Builder()

  try {
    let success: boolean
    try {
      success = oc.BRepTools.Read_2(shape, vfsPath, builder, new oc.Message_ProgressRange_1())
    } catch {
      try {
        success = oc.BRepTools.Read_2(shape, vfsPath, builder, new oc.Handle_Message_ProgressIndicator_1())
      } catch {
        success = oc.BRepTools.Read_1(shape, vfsPath, builder)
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
