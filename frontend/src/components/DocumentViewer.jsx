import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Move,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { apiFetch } from '../lib/supabase'
import { renderPdfToImages } from '../lib/pdfPreview'

function dataUrlToBlob(dataUrl) {
  const [header, b64] = dataUrl.split(',')
  const mimeMatch = /data:([^;]+);/.exec(header || '')
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream'
  const bin = atob(b64 || '')
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

export default function DocumentViewer({
  url = '',
  pages: initialPages = [],
  title = 'Document Preview',
  filename = 'document',
  heightClass = 'h-[62vh]',
}) {
  const [pages, setPages] = useState(() =>
    Array.isArray(initialPages) && initialPages.length > 0 ? initialPages : []
  )
  const [pageIndex, setPageIndex] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [moveMode, setMoveMode] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isLoadingPages, setIsLoadingPages] = useState(false)
  const dragStartRef = useRef({ x: 0, y: 0 })

  useEffect(() => {
    setPageIndex(0)
    setZoom(1)
    setRotation(0)
    setPan({ x: 0, y: 0 })
    setMoveMode(false)

    if (Array.isArray(initialPages) && initialPages.length > 0) {
      setPages(initialPages)
      return
    }
    if (!url) {
      setPages([])
      return
    }
    if (url.startsWith('data:image/') || /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(url)) {
      setPages([{ page_index: 0, preview_url: url }])
      return
    }
    if (url.startsWith('data:application/pdf') || /\.pdf(\?|$)/i.test(url)) {
      let cancelled = false
      const loadPdfPages = async () => {
        setIsLoadingPages(true)
        try {
          const clientPages = await renderPdfToImages(url).catch(() => [])
          if (!cancelled && clientPages.length > 0) {
            setPages(clientPages)
            return
          }
          const blob = url.startsWith('data:')
            ? dataUrlToBlob(url)
            : await (await fetch(url)).blob()
          const formData = new FormData()
          formData.append('file', blob, filename || 'document.pdf')
          const resp = await apiFetch('/api/pdf-preview', { method: 'POST', body: formData })
          if (!resp.ok || cancelled) return
          const data = await resp.json()
          const list = Array.isArray(data?.pages) ? data.pages : []
          if (!cancelled && list.length > 0) {
            setPages(list)
          }
        } catch {
          // fallback to iframe below
        } finally {
          if (!cancelled) setIsLoadingPages(false)
        }
      }
      loadPdfPages()
      return () => {
        cancelled = true
      }
    }
    setPages([])
  }, [url, initialPages, filename])

  const activeImgSrc = pages[pageIndex]?.preview_url || (url.startsWith('data:image/') ? url : '')
  const totalPages = pages.length > 0 ? pages.length : activeImgSrc ? 1 : 0

  return (
    <div className="flex flex-col">
      {/* Unified Preview Controls: Zoom, Move Indicator, Rotate, Page Up/Down */}
      {(activeImgSrc || totalPages > 0) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMoveMode((m) => !m)}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-semibold transition ${
                moveMode || zoom > 1
                  ? 'bg-blue-50 text-[#2474E5] ring-1 ring-blue-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
              title="Move / Drag Cursor"
            >
              <Move className="h-3.5 w-3.5" />
              <span>Move</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => {
                  const next = Math.max(0.5, Number((z - 0.25).toFixed(2)))
                  if (next <= 1) setPan({ x: 0, y: 0 })
                  return next
                })
              }
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Zoom Out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[36px] text-center font-semibold text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Zoom In"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1)
                setRotation(0)
                setPan({ x: 0, y: 0 })
              }}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Reset Zoom & Rotation"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
            <span className="mx-1 h-3.5 w-px bg-slate-200" />
            <button
              type="button"
              onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Rotate Left 90°"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="rounded p-1 text-slate-600 hover:bg-slate-100"
              title="Rotate Right 90°"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          </div>

          {totalPages > 0 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={totalPages <= 1}
                onClick={() => {
                  setPageIndex((p) => (p - 1 + totalPages) % totalPages)
                  setZoom(1)
                  setPan({ x: 0, y: 0 })
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                title="Previous Page"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[38px] text-center font-semibold text-slate-700">
                {pageIndex + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={totalPages <= 1}
                onClick={() => {
                  setPageIndex((p) => (p + 1) % totalPages)
                  setZoom(1)
                  setPan({ x: 0, y: 0 })
                }}
                className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                title="Next Page"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Viewport */}
      <div
        onWheel={(e) => {
          if (!activeImgSrc) return
          e.preventDefault()
          const delta = e.deltaY < 0 ? 0.2 : -0.2
          setZoom((z) => {
            const next = Math.min(3.5, Math.max(0.5, Number((z + delta).toFixed(2))))
            if (next <= 1) setPan({ x: 0, y: 0 })
            return next
          })
        }}
        onMouseDown={(e) => {
          if ((!moveMode && zoom <= 1) || !activeImgSrc) return
          setIsDragging(true)
          dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }
        }}
        onMouseMove={(e) => {
          if (!isDragging || (!moveMode && zoom <= 1)) return
          setPan({
            x: e.clientX - dragStartRef.current.x,
            y: e.clientY - dragStartRef.current.y,
          })
        }}
        onMouseUp={() => setIsDragging(false)}
        onMouseLeave={() => setIsDragging(false)}
        className={`relative flex ${heightClass} w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 select-none ${
          moveMode || zoom > 1
            ? isDragging
              ? 'cursor-grabbing'
              : 'cursor-grab'
            : activeImgSrc
              ? 'cursor-zoom-in'
              : ''
        }`}
      >
        {isLoadingPages ? (
          <div className="flex flex-col items-center gap-2 text-xs font-semibold text-[#2474E5]">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span>Rendering all pages...</span>
          </div>
        ) : activeImgSrc ? (
          <img
            src={activeImgSrc}
            alt={title}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              transition: isDragging ? 'none' : 'transform 120ms ease-out',
            }}
            className="max-h-full max-w-full object-contain"
          />
        ) : url && (url.startsWith('data:application/pdf') || /\.pdf(\?|$)/i.test(url)) ? (
          <iframe src={url} title={title} className="h-full w-full bg-white" />
        ) : (
          <div className="py-10 text-center text-xs text-slate-600">
            <FileText className="mx-auto mb-2 h-10 w-10 text-[#2474E5]" />
            <p className="font-semibold">{filename}</p>
          </div>
        )}

        {totalPages > 1 && (
          <>
            <button
              type="button"
              onClick={() => {
                setPageIndex((p) => (p - 1 + totalPages) % totalPages)
                setZoom(1)
                setPan({ x: 0, y: 0 })
              }}
              className="absolute left-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
              title="Previous Page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPageIndex((p) => (p + 1) % totalPages)
                setZoom(1)
                setPan({ x: 0, y: 0 })
              }}
              className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
              title="Next Page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
