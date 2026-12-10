import type { Workbook, Worksheet } from 'exceljs'
import type { EventSettings } from './types'
import type { Report } from './reports'
import { fmtDate, fmtDateTime, hhmm, toCsv } from './utils'

/** Laporan apa pun yang punya kolom + baris (Tenant Award maupun Golf). */
export type SheetReport = Omit<Report, 'id' | 'file'>
export interface WorkbookCtx { event: EventSettings | null; generatedAt: Date; /** teks baris ke-4 dan footer; bawaan: sistem Tenant Award */ system?: string; fallbackTitle?: string; /** true = tanpa logo (bawaan memakai piala Tenant Award) */ noLogo?: boolean }
const SYSTEM = 'Sumber Rejeki Tech · Tenant Award Registration System'
const BRAND = 'FF03194A', GOLD = 'FFD9A94A', BORDER = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } }
const colLetter = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }
/** Excel menyimpan tanggal tanpa zona waktu; geser +7 jam agar tampil sebagai jam WIB di mana pun file dibuka. */
const wib = (d: Date) => new Date(d.getTime() + 7 * 3600 * 1000)

async function loadLogo(url?: string | null): Promise<{ base64: string; ext: 'png' | 'jpeg' } | null> {
  // Tanpa logo yang diunggah, pakai piala dari identitas acara
  for (const u of [url, '/brand/trophy.png']) { const l = u ? await fetchLogo(u) : null; if (l) return l }
  return null
}
async function fetchLogo(url: string): Promise<{ base64: string; ext: 'png' | 'jpeg' } | null> {
  try {
    const r = await fetch(url); if (!r.ok) return null
    const ct = r.headers.get('content-type') || '', ext = /png/.test(ct) ? 'png' : /jpe?g/.test(ct) ? 'jpeg' : null; if (!ext) return null
    const buf = new Uint8Array(await r.arrayBuffer()); let bin = ''; buf.forEach(b => { bin += String.fromCharCode(b) })
    return { base64: btoa(bin), ext }
  } catch { return null }
}

function addSheet(wb: Workbook, ws: Worksheet, rep: SheetReport, ctx: WorkbookCtx, logoId: number | null) {
  const n = rep.columns.length, e = ctx.event, last = colLetter(n)
  rep.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width })
  const head: [string, boolean][] = [
    [rep.title.toUpperCase(), true], [[e?.event_name, e?.subtitle].filter(Boolean).join(' · ') || ctx.fallbackTitle || 'Tenant Excellence Awards', true],
    [[e?.event_date ? fmtDate(e.event_date) : '', e?.start_time ? hhmm(e.start_time) + (e.end_time ? '–' + hhmm(e.end_time) : '') + ' WIB' : '', e?.venue_name || ''].filter(Boolean).join(' · '), false],
    [ctx.system || SYSTEM, false], [`Dibuat: ${fmtDateTime(ctx.generatedAt.toISOString())} WIB`, false],
  ]
  const mergeTo = n >= 3 ? colLetter(n - 1) : last
  head.forEach(([t, bold], i) => {
    const r = i + 1; ws.getCell(`A${r}`).value = t; if (n >= 3) ws.mergeCells(`A${r}:${mergeTo}${r}`)
    ws.getCell(`A${r}`).font = { bold, size: i === 0 ? 15 : i === 1 ? 12 : 10, color: { argb: i === 0 ? BRAND : 'FF334155' } }; ws.getRow(r).height = i === 0 ? 24 : 17
  })
  if (logoId !== null) ws.addImage(logoId, { tl: { col: n >= 3 ? n - 1 : 1.78, row: 0.1 }, ext: { width: 62, height: 62 }, editAs: 'oneCell' })

  const hr = 7
  const style = (cell: import('exceljs').Cell, align: 'left' | 'center' | 'right' | undefined, wrap = true) => { cell.border = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER }; cell.alignment = { vertical: 'top', horizontal: align, wrapText: wrap } }
  rep.columns.forEach((c, i) => { const cell = ws.getCell(hr, i + 1); cell.value = c.header; cell.font = { bold: true, color: { argb: 'FFF5E1A4' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } }; style(cell, 'center'); cell.border = { top: BORDER, left: BORDER, right: BORDER, bottom: { style: 'medium', color: { argb: GOLD } } }; cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true } })
  ws.getRow(hr).height = 34

  rep.rows.forEach((row, ri) => {
    const r = hr + 1 + ri
    rep.columns.forEach((c, ci) => {
      const cell = ws.getCell(r, ci + 1); let v = row[c.key] as unknown
      if (v instanceof Date) { v = wib(v); cell.numFmt = 'dd/mm/yyyy hh:mm' } else if (typeof v === 'number') cell.numFmt = c.type === 'int' || Number.isInteger(v) ? '#,##0' : '#,##0.0'
      cell.value = v as never; style(cell, c.align || (typeof v === 'number' || v instanceof Date ? 'center' : 'left'))
      if (c.type === 'link' && typeof v === 'string' && v) { cell.value = { text: 'Buka undangan', hyperlink: v }; cell.font = { color: { argb: 'FF1D3F8F' }, underline: true } }
      if (rep.kind === 'kv' && ci === 0) cell.font = { bold: true }
      if (ri % 2 === 1 && rep.kind === 'table') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
    })
  })
  let lastRow = hr + Math.max(1, rep.rows.length)
  if (rep.totals && rep.rows.length) {   // SUBTOTAL ikut menyesuaikan saat data difilter di Excel
    const tr = lastRow + 1; lastRow = tr
    rep.columns.forEach((c, ci) => {
      const cell = ws.getCell(tr, ci + 1), L = colLetter(ci + 1)
      if (ci === 1) cell.value = 'TOTAL'
      if (rep.totals!.includes(c.key)) cell.value = { formula: `SUBTOTAL(109,${L}${hr + 1}:${L}${tr - 1})`, result: rep.rows.reduce((s, x) => s + (Number(x[c.key]) || 0), 0) }
      cell.font = { bold: true }; cell.numFmt = '#,##0'; style(cell, ci <= 1 ? 'left' : 'center', false); cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBF0D0' } }
    })
  }
  if (!rep.rows.length) { ws.mergeCells(`A${hr + 1}:${last}${hr + 1}`); ws.getCell(`A${hr + 1}`).value = 'Tidak ada data.'; ws.getCell(`A${hr + 1}`).alignment = { horizontal: 'center' }; lastRow = hr + 1 }
  if (rep.kind === 'table' && rep.rows.length) ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: hr + rep.rows.length, column: n } }   // filter
  ws.views = [{ state: 'frozen', ySplit: hr, xSplit: 0, showGridLines: false }]                                                                  // freeze panes
  ws.pageSetup = { paperSize: 9, orientation: rep.landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printArea: `A1:${last}${lastRow}`, printTitlesRow: `${hr}:${hr}`, margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 }, horizontalCentered: true }
  ws.headerFooter.oddFooter = '&L&8Sumber Rejeki Tech&C&8Halaman &P dari &N&R&8&D'
  void wb
}

/** Satu file XLSX dengan satu atau lima sheet laporan. */
export async function buildWorkbook(reports: SheetReport[], ctx: WorkbookCtx): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook()
  wb.creator = 'Sumber Rejeki Tech'; wb.created = ctx.generatedAt; wb.title = ctx.event?.event_name || ctx.fallbackTitle || 'Tenant Excellence Awards'
  const logo = ctx.noLogo ? null : await loadLogo(ctx.event?.logo_url), logoId = logo ? wb.addImage({ base64: logo.base64, extension: logo.ext }) : null
  for (const rep of reports) addSheet(wb, wb.addWorksheet(rep.sheet.slice(0, 31)), rep, ctx, logoId)
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export function buildCsv(rep: Report): Blob {
  const fmt = (v: unknown) => v instanceof Date ? fmtDateTime(v.toISOString()) : typeof v === 'string' ? v.replace(/\n/g, '; ') : (v as number | null)
  return new Blob([toCsv(rep.columns.map(c => c.header), rep.rows.map(r => rep.columns.map(c => fmt(r[c.key]) as string | number | null)))], { type: 'text/csv;charset=utf-8' })
}
