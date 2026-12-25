import { csvCell } from '../core/csv.ts'
import type { Result } from './model.ts'

function download(text: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  // The browser needs the URL until the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportCsv(results: Result[]) {
  const header = ['kernel', 'chip', 'precision', 'status', 'flops', 'bytes', 'oi_flop_per_byte', 'attainable_flop_per_s', 'fraction_of_peak', 'bound', 'min_time_s', 'achieved_flop_per_s', 'efficiency']
  const rows = results.map(({ name, chip, work, analysis: a }) => {
    const start = [name, chip.name, work.precision, a.status, work.flops, work.bytes]
    if (a.status === 'ok') return [...start, a.oi, a.attainable, a.fractionOfPeak, a.bound, a.minTime, a.achieved ?? '', a.efficiency ?? '']
    return [...start, a.status === 'copy' ? '' : a.oi, '', '', '', a.status === 'copy' ? a.minTime : '', '', '']
  })
  download([header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n', 'text/csv', 'roofline.csv')
}

const STYLES = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'opacity', 'font-size', 'font-weight', 'text-anchor', 'paint-order']

/** The page's CSS does not travel with the file, so computed styles are written onto a copy. */
export function exportSvg(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  const originals = svg.querySelectorAll<SVGElement>('*')
  copy.querySelectorAll<SVGElement>('*').forEach((el, i) => {
    const style = getComputedStyle(originals[i]!)
    // Drawing programs ignore CSS transforms, so a point's position becomes an SVG attribute.
    if (el.classList.contains('mover')) el.setAttribute('transform', el.style.transform.replaceAll('px', ''))
    el.setAttribute('style', STYLES.map((p) => `${p}:${style.getPropertyValue(p)}`).join(';'))
    for (const name of ['class', 'role', 'tabindex', 'aria-pressed']) el.removeAttribute(name)
  })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  copy.setAttribute('style', `font-family:Archivo,Arial,sans-serif;background:${getComputedStyle(document.body).backgroundColor}`)
  download(new XMLSerializer().serializeToString(copy), 'image/svg+xml', 'roofline.svg')
}
