import { initOC } from './occ-loader'

const overlay = document.getElementById('loading-overlay')!
const progress = document.getElementById('load-progress') as HTMLProgressElement
const statusBar = document.getElementById('status-bar')!

async function init() {
  overlay.classList.remove('hidden')

  try {
    await initOC((pct) => {
      progress.value = pct
    })
    overlay.classList.add('hidden')
    statusBar.textContent = 'OpenCascade ready. Drop a STEP or BREP file to begin.'
  } catch (e) {
    overlay.classList.add('hidden')
    statusBar.textContent = `Failed to load OpenCascade: ${e}`
    console.error('OpenCascade init error:', e)
  }
}

init()
