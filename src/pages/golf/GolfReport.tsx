import { useState } from 'react'
import { Download } from 'lucide-react'
import { fmtDateTime } from '../../lib/utils'
import { CHANNEL_LABEL, DIST_LABEL, GOLF_EVENT, RSVP_LABEL, VIA_LABEL, distOf, golfStats, useGolfGuests, type GolfGuest } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Badge, PageHeader, StatCard, useUI } from '../../components/ui'

const head = ['No', 'Nama Tamu', 'Perusahaan / Instansi', 'Jabatan', 'WhatsApp', 'Email', 'Konfirmasi', 'Status Undangan', 'Saluran Undangan', 'Status Kehadiran', 'Waktu Check-in (WIB)', 'Cara Check-in', 'Petugas', 'Catatan']
const line = (g: GolfGuest, i: number) => [i + 1, g.name, g.company || '', g.position || '', g.wa || '', g.email || '', g.rsvp ? RSVP_LABEL[g.rsvp] : 'Belum konfirmasi', DIST_LABEL[distOf(g)][1], g.dist_channel ? CHANNEL_LABEL[g.dist_channel] || g.dist_channel : '',
  g.checked_in_at ? 'Hadir' : 'Belum hadir', g.checked_in_at ? fmtDateTime(g.checked_in_at, true) : '', g.checked_in_via ? VIA_LABEL[g.checked_in_via] || g.checked_in_via : '', g.checked_in_by || '', g.notes || '']

export default function GolfReport() {
  const ui = useUI(), q = useGolfGuests(), list = q.data || [], s = golfStats(list), [f, setF] = useState('')
  const download = async () => {
    await ui.run(async () => {
      const { default: ExcelJS } = await import('exceljs'), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Kehadiran Golf')
      ws.addRow([`${GOLF_EVENT.name} · ${GOLF_EVENT.date} · ${GOLF_EVENT.venue}`]).font = { bold: true, size: 13 }
      ws.addRow([`Total tamu: ${s.total} · Ikut: ${s.ikut} · Tidak ikut: ${s.tidak} · Belum konfirmasi: ${s.belumKonfirmasi} · Hadir: ${s.hadir} · Belum hadir: ${s.belumHadir}`])
      ws.addRow([]); const h = ws.addRow(head); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF03194A' } }
      ws.addRows(list.map(line)); ws.views = [{ state: 'frozen', ySplit: 4 }]; ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: head.length } }
      ;[5, 30, 28, 24, 16, 26, 16, 20, 20, 16, 22, 16, 18, 30].forEach((w, i) => { ws.getColumn(i + 1).width = w })
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()])); a.download = 'Laporan Golf IBEX 2026.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000)
      return true
    }, { loading: 'Menyiapkan Excel…', success: 'Laporan diunduh' })
  }
  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Nama', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{[r.position, r.company].filter(Boolean).join(' · ') || '-'}</div></> },
    { key: 'r', header: 'Konfirmasi', sort: r => r.rsvp || 'z', render: r => r.rsvp ? <Badge tone={r.rsvp === 'ikut' ? 'green' : 'red'}>{RSVP_LABEL[r.rsvp]}</Badge> : <Badge tone="gray">Belum</Badge> },
    { key: 'd', header: 'Undangan', sort: r => distOf(r), render: r => <Badge tone={DIST_LABEL[distOf(r)][0]}>{DIST_LABEL[distOf(r)][1]}</Badge> },
    { key: 'h', header: 'Kehadiran', sort: r => r.checked_in_at ? 1 : 0, render: r => r.checked_in_at ? <Badge tone="green">Hadir</Badge> : <Badge tone="amber">Belum hadir</Badge> },
    { key: 't', header: 'Waktu check-in', sort: r => r.checked_in_at, render: r => <span className="text-xs">{r.checked_in_at ? <>{fmtDateTime(r.checked_in_at, true)}<br /><span className="text-slate-500">{r.checked_in_by}</span></> : '-'}</span> },
  ]
  return <>
    <PageHeader title="Laporan Golf" subtitle={`${GOLF_EVENT.name} · ${GOLF_EVENT.date}`} actions={<button className="btn btn-primary" disabled={!list.length} onClick={() => void download()}><Download size={16} /> Unduh Excel</button>} />
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4"><StatCard label="Total tamu" value={s.total} /><StatCard label="Konfirmasi ikut" value={s.ikut} tone="green" hint={`${s.tidak} tidak ikut · ${s.belumKonfirmasi} belum`} /><StatCard label="Undangan terkirim" value={s.terkirim} tone="blue" hint={`${s.belumKirim} belum`} /><StatCard label="Hadir" value={s.hadir} tone="green" hint={`${s.belumHadir} belum hadir`} /></div>
    <DataTable rows={list} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.position || ''}`} searchPlaceholder="Cari tamu…" filterFn={f ? (r => f === 'hadir' ? !!r.checked_in_at : f === 'belum' ? !r.checked_in_at : r.rsvp === f) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter" value={f} onChange={e => setF(e.target.value)}><option value="">Semua</option><option value="hadir">Sudah hadir</option><option value="belum">Belum hadir</option><option value="ikut">Konfirmasi ikut</option><option value="tidak">Tidak ikut</option></select>} empty="Belum ada tamu." />
  </>
}
