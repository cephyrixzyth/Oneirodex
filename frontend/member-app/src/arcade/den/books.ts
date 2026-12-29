import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { ArcadeThing } from '../../api/arcade'
import { fetchGuides, fetchGuideText, guidePdfUrl, saveGuidePlace } from '../../api/guides'
import { wrap } from '../cabinetArt'

export const PAGE = { width: 640, height: 880 }
const LINE = 27
const LINES = Math.floor((PAGE.height - 110) / LINE)

/** Cuts a text into pages. `lines` breaks one paragraph; the canvas knows how wide letters are. */
export function paginate(text: string, lines: (paragraph: string) => string[]) {
  const all = text
    .replace(/\r/g, '')
    .split('\n')
    .flatMap((line) => (line.trim() ? lines(line) : ['']))
  const pages: string[][] = []
  for (let i = 0; i < all.length; i += LINES) pages.push(all.slice(i, i + LINES))
  return pages.length ? pages : [['This manual is empty.']]
}

/** Text files are often drawn with spaces and lines; those keep their shape in a fixed font. */
const isDrawing = (text: string) => /[|+\-=_]{6,}|\S {3,}\S/.test(text.slice(0, 20_000))

export interface Book {
  title: string
  pages: number
  /** The page to open at, from 0. */
  start: number
  draw(page: number, canvas: HTMLCanvasElement): Promise<void>
  keep(page: number): void
  close(): void
}

/** A walkthrough or manual kept with a game, page by page. */
export async function openBook(thing: ArcadeThing): Promise<Book> {
  const uuid = thing.game?.uuid || ''
  const guide = (await fetchGuides(uuid)).find(({ id }) => id === thing.guide)
  if (!guide) throw new Error('This manual is no longer there')
  const last = (pages: number, page: number) => Math.min(pages - 1, Math.max(0, page))
  if (guide.kind === 'pdf') {
    const pdf = await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url,
    ).href
    const document_: PDFDocumentProxy = await pdf.getDocument({
      url: guidePdfUrl(uuid, guide.id, 1).split('#')[0],
      withCredentials: true,
    }).promise
    const pages = document_.numPages
    return {
      title: guide.title,
      pages,
      start: last(pages, (guide.place || 1) - 1),
      async draw(page, canvas) {
        const sheet = await document_.getPage(page + 1)
        const plain = sheet.getViewport({ scale: 1 })
        const scale = Math.min(canvas.width / plain.width, canvas.height / plain.height)
        const viewport = sheet.getViewport({
          scale,
          offsetX: (canvas.width - plain.width * scale) / 2,
          offsetY: (canvas.height - plain.height * scale) / 2,
        })
        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
        await sheet.render({ canvas, viewport }).promise
      },
      keep: (page) => void saveGuidePlace(uuid, guide.id, page + 1).catch(() => {}),
      close: () => void document_.loadingTask.destroy(),
    }
  }
  const text = await fetchGuideText(uuid, guide.id)
  const measure = document.createElement('canvas').getContext('2d')
  const drawing = guide.kind === 'text' && isDrawing(text)
  const pages = paginate(text, (paragraph) => {
    if (drawing) return paragraph.match(/.{1,80}/g) || ['']
    return measure
      ? wrap(measure, paragraph.replace(/^#+\s*/, ''), PAGE.width - 90, 21, 1000)
      : [paragraph]
  })
  return {
    title: guide.title,
    pages: pages.length,
    start: last(pages.length, Math.round((guide.place || 0) * (pages.length - 1))),
    async draw(page, canvas) {
      const context = canvas.getContext('2d')
      if (!context) return
      context.fillStyle = '#f6f1e4'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = '#26221c'
      context.textBaseline = 'alphabetic'
      context.font = drawing ? '12.2px ui-monospace, monospace' : '500 21px Georgia, serif'
      pages[page]?.forEach((line, i) =>
        context.fillText(line, 45, 68 + i * LINE, canvas.width - 80),
      )
      context.font = '16px Georgia, serif'
      context.textAlign = 'center'
      context.fillText(String(page + 1), canvas.width / 2, canvas.height - 22)
      context.textAlign = 'left'
    },
    keep: (page) =>
      void saveGuidePlace(uuid, guide.id, pages.length > 1 ? page / (pages.length - 1) : 0).catch(
        () => {},
      ),
    close() {},
  }
}
