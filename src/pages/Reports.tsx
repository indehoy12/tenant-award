import { useMemo, useState } from 'react'
import { FileSpreadsheet, Layers } from 'lucide-react'
import { useQuery } from '../lib/hooks'
import { logActivity } from '../lib/api'
import { buildReport, loadReportContext, REPORTS, type Cell, type Report, type ReportId } from '../lib/reports'
import { buildWorkbook } from '../lib/excel'
import { cn, downloadBlob, fmtDateTime } from '../lib/utils'
import { DataTable, type Column } from '../components/DataTable'
import { PageHeader, useUI } from '../components/ui'

const stamp = () => { const d = new Date(Date.now() + 7 * 3600e3).toISOString(); return `${d.slice(0, 10).replace(/-/g, '')}-${d.slice(11, 16).replace(':', '')}` }
const show = (v: Cell) => v instanceof Date ? fmtDateTime(v.toISOString()) : v == null || v === '' ? '-' : String(v)

/** Satu halaman laporan: pratinjau tiap sheet + satu tombol unduh yang menghasilkan satu file XLSX berisi seluruh sheet. */
export default function Reports() {
  const ui = useUI(), q = useQuery(loadReportContext, []), [id, setId] = useState<ReportId>('ringkasan')
  const rep = useMemo<Report | null>(() => q.data ? buildReport(id, q.data) : null, [q.data, id])

  const download = async () => {
    if (!q.data) return
    const base = q.data
    await ui.run(async () => {
      const ctx = { ...base, generatedAt: new Date() }
      downloadBlob(await buildWorkbook(REPORTS.map(r => buildReport(r.id, ctx)), ctx), `laporan-tenant-award-lengkap-${stamp()}.xlsx`)
      void logActivity('export_laporan', 'laporan', `Export laporan lengkap (${REPORTS.length} sheet XLSX)`, { format: 'xlsx', laporan: 'semua' })
      return true
    }, { loading: 'Menyiapkan laporan…', success: 'Laporan lengkap diunduh' })
  }

  const cols: Column<Record<string, Cell>>[] = (rep?.columns || []).filter(c => c.key !== 'no').map(c => ({ key: c.key, header: c.header, render: r => <span className="whitespace-pre-line">{show(r[c.key])}</span> }))
  return <>
    <PageHeader title="Laporan Acara" actions={
      <button className="btn btn-primary" disabled={!q.data} onClick={() => void download()}><FileSpreadsheet size={16} /> Unduh Laporan Lengkap (XLSX)</button>} />
    <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Pratinjau sheet laporan">
      {REPORTS.map((r, i) => <button key={r.id} role="tab" aria-selected={r.id === id} onClick={() => setId(r.id)}
        className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition', r.id === id ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>
        <Layers size={13} className="opacity-70" /> {i + 1}. {r.sheet}</button>)}
    </div>
    {rep?.kind === 'kv'
      ? <div className="card divide-y divide-slate-100">{rep.rows.map((r, i) => <div key={i} className="grid gap-1 px-4 py-2.5 text-sm sm:grid-cols-5 sm:gap-2"><div className="font-medium text-slate-600 sm:col-span-2">{show(r.k)}</div><div className="break-words sm:col-span-3">{show(r.v)}</div></div>)}</div>
      : <DataTable key={id} rows={rep?.rows || []} columns={cols} rowKey={r => String(r.no ?? JSON.stringify(r))} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => Object.values(r).map(show).join(' ')} defaultPageSize={25} empty="Belum ada data untuk laporan ini." />}
  </>
}
