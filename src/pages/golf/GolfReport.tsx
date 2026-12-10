import { useMemo, useState } from 'react'
import { FileSpreadsheet, Layers } from 'lucide-react'
import { buildWorkbook } from '../../lib/excel'
import { GOLF_CTX, GOLF_REPORTS, buildGolfReport, type GolfReportId } from '../../lib/golfReports'
import { GOLF_EVENT, useGolfGuests } from '../../lib/golf'
import type { Cell } from '../../lib/reports'
import { cn, downloadBlob, fmtDateTime } from '../../lib/utils'
import { DataTable, type Column } from '../../components/DataTable'
import { Alert, PageHeader, useUI } from '../../components/ui'

const stamp = () => { const d = new Date(Date.now() + 7 * 3600e3).toISOString(); return `${d.slice(0, 10).replace(/-/g, '')}-${d.slice(11, 16).replace(':', '')}` }
const show = (v: Cell) => v instanceof Date ? fmtDateTime(v.toISOString(), true) : v == null || v === '' ? '-' : String(v)

/** Satu file XLSX berisi 2 sheet (Check-in Kehadiran + Data Tamu), sama gayanya dengan Laporan Tenant Award. */
export default function GolfReport() {
  const ui = useUI(), q = useGolfGuests(), list = q.data || [], [id, setId] = useState<GolfReportId>('kehadiran')
  const rep = useMemo(() => buildGolfReport(id, list), [id, list])
  const meta = GOLF_REPORTS.find(r => r.id === id)!
  const download = async () => {
    await ui.run(async () => {
      const ctx = GOLF_CTX()
      downloadBlob(await buildWorkbook(GOLF_REPORTS.map(r => buildGolfReport(r.id, list)), ctx), `laporan-golf-ibex-2026-${stamp()}.xlsx`)
      return true
    }, { loading: 'Menyiapkan laporan…', success: 'Laporan lengkap diunduh' })
  }
  const cols: Column<Record<string, Cell>>[] = rep.columns.filter(c => c.key !== 'no').map(c => ({ key: c.key, header: c.header, render: r => <span className="whitespace-pre-line">{show(r[c.key])}</span> }))
  return <>
    <PageHeader title="Laporan Golf" subtitle={`${GOLF_EVENT.name} · ${GOLF_EVENT.date} · Satu file XLSX berisi ${GOLF_REPORTS.length} sheet: ${GOLF_REPORTS.map(r => r.sheet).join(', ')}.`} actions={
      <button className="btn btn-primary" disabled={!list.length} onClick={() => void download()}><FileSpreadsheet size={16} /> Unduh Laporan Lengkap (XLSX)</button>} />
    <div className="mb-4"><Alert tone="info">Pratinjau memakai data terbaru. File yang diunduh memuat <b>{GOLF_REPORTS.length} sheet</b> lengkap dengan judul, identitas acara, filter, freeze panes, dan pengaturan cetak A4. Sheet <b>Data Tamu</b> bisa diunggah kembali lewat Import Excel di menu Data Tamu. Waktu dalam WIB.</Alert></div>
    <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Pratinjau sheet laporan">
      {GOLF_REPORTS.map((r, i) => <button key={r.id} role="tab" aria-selected={r.id === id} onClick={() => setId(r.id)}
        className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition', r.id === id ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>
        <Layers size={13} className="opacity-70" /> {i + 1}. {r.sheet}</button>)}
    </div>
    <p className="mb-3 text-sm text-slate-500">{meta.desc}</p>
    <DataTable key={id} rows={rep.rows} columns={cols} rowKey={r => String(r.no)} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => Object.values(r).map(show).join(' ')} defaultPageSize={25} empty="Belum ada tamu." />
  </>
}
