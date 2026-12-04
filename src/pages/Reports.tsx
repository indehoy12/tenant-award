import { useMemo } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { FileSpreadsheet, FileText, Files } from 'lucide-react'
import { useQuery } from '../lib/hooks'
import { logActivity } from '../lib/api'
import { buildReport, loadReportContext, REPORTS, type Cell, type Report, type ReportId } from '../lib/reports'
import { buildCsv, buildWorkbook } from '../lib/excel'
import { cn, downloadBlob, fmtDateTime } from '../lib/utils'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, PageHeader, useUI } from '../components/ui'

const stamp = () => { const d = new Date(Date.now() + 7 * 3600e3).toISOString(); return `${d.slice(0, 10).replace(/-/g, '')}-${d.slice(11, 16).replace(':', '')}` }
const show = (v: Cell) => v instanceof Date ? fmtDateTime(v.toISOString()) : v == null || v === '' ? '-' : String(v)

export default function Reports() {
  const { type } = useParams(), ui = useUI(), q = useQuery(loadReportContext, [])
  const id = type as ReportId, meta = REPORTS.find(r => r.id === id)
  const rep = useMemo<Report | null>(() => q.data && meta ? buildReport(id, q.data) : null, [q.data, id, meta])
  if (!meta) return <Navigate to="/app/laporan/ringkasan" replace />

  const dl = async (what: 'xlsx' | 'csv' | 'all') => {
    if (!q.data) return
    const ctx = q.data
    await ui.run(async () => {
      if (what === 'all') { downloadBlob(await buildWorkbook(REPORTS.map(r => buildReport(r.id, ctx)), ctx), `laporan-tenant-award-lengkap-${stamp()}.xlsx`); void logActivity('export_laporan', 'laporan', 'Export seluruh laporan (5 sheet XLSX)', { format: 'xlsx', laporan: 'semua' }) }
      else { const r = buildReport(id, ctx); downloadBlob(what === 'xlsx' ? await buildWorkbook([r], ctx) : buildCsv(r), `laporan-${r.file}-${stamp()}.${what}`); void logActivity('export_laporan', 'laporan', `Export ${r.title} (${what.toUpperCase()})`, { format: what, laporan: id }) }
      return true
    }, { loading: 'Menyiapkan file…', success: 'File laporan diunduh' })
  }
  const cols: Column<Record<string, Cell>>[] = (rep?.columns || []).map(c => ({ key: c.key, header: c.header, render: r => <span className="whitespace-pre-line">{show(r[c.key])}</span> }))
  return <>
    <PageHeader title={meta.title} subtitle={meta.desc} actions={<>
      <button className="btn btn-primary" disabled={!rep} onClick={() => void dl('xlsx')}><FileSpreadsheet size={16} /> Unduh XLSX</button>
      <button className="btn btn-secondary" disabled={!rep} onClick={() => void dl('csv')}><FileText size={16} /> Unduh CSV</button>
      <button className="btn btn-secondary" disabled={!rep} onClick={() => void dl('all')}><Files size={16} /> Semua laporan (5 sheet)</button></>} />
    <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Jenis laporan">{REPORTS.map(r => <Link key={r.id} to={`/app/laporan/${r.id}`} role="tab" aria-selected={r.id === id} className={cn('rounded-full px-3 py-1.5 text-sm', r.id === id ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>{r.title}</Link>)}</div>
    <div className="mb-4"><Alert tone="info">Pratinjau di bawah memakai data terbaru dari database. File XLSX memuat judul, identitas acara, filter, freeze panes, dan pengaturan cetak (A4). Waktu ditampilkan dalam WIB.</Alert></div>
    {rep?.kind === 'kv'
      ? <div className="card divide-y divide-slate-100">{rep.rows.map((r, i) => <div key={i} className="grid grid-cols-5 gap-2 px-4 py-2.5 text-sm"><div className="col-span-2 font-medium text-slate-600">{show(r.k)}</div><div className="col-span-3 break-words">{show(r.v)}</div></div>)}</div>
      : <DataTable rows={rep?.rows || []} columns={cols} rowKey={(r) => String(r.no ?? JSON.stringify(r))} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => Object.values(r).map(show).join(' ')} defaultPageSize={25} empty="Belum ada data untuk laporan ini." />}
  </>
}
