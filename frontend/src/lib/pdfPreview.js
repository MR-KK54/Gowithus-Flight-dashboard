import * as pdfjsLib from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'

let workerInitialized = false
function ensurePdfWorker() {
  if (workerInitialized) return
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker()
    workerInitialized = true
  } catch (err) {
    console.warn('Failed to init PdfWorker port:', err)
  }
}

function dataUrlToUint8Array(dataUrl) {
  const [, b64] = String(dataUrl || '').split(',')
  const bin = atob(b64 || '')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

export async function renderPdfToImages(source, scale = 2.75) {
  ensurePdfWorker()

  let data
  if (source instanceof File || source instanceof Blob) {
    data = new Uint8Array(await source.arrayBuffer())
  } else if (typeof source === 'string' && source.startsWith('data:')) {
    data = dataUrlToUint8Array(source)
  } else if (typeof source === 'string' && source) {
    const resp = await fetch(source)
    if (!resp.ok) throw new Error('Failed to fetch PDF')
    data = new Uint8Array(await resp.arrayBuffer())
  } else {
    return []
  }

  const loadingTask = pdfjsLib.getDocument({ data: data.slice(), useSystemFonts: true })
  const pdf = await loadingTask.promise
  const pages = []

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      await page.render({ canvasContext: ctx, viewport }).promise
      pages.push({
        page_index: pageNum - 1,
        preview_url: canvas.toDataURL('image/png'),
      })
    }
  } finally {
    await pdf.destroy()
  }

  return pages
}
