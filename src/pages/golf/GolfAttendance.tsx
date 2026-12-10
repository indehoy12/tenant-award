import { useState } from 'react'
import { CheckCircle2, Undo2 } from 'lucide-react'
import { callFn } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDateTime } from '../../lib/utils'
import { VIA_LABEL, golfStats, useGolfGuests, type GolfGuest } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Badge, PageHeader, StatCard, useUI } from '../../components/ui'

export default function GolfAttendance() {
  const ui = useUI(), admin = useAuth().role !== 'petugas', q = useGolfGuests(), [f, setF] = useState(''), [busy, setBusy] = useState<string | null>(null)
  const s = golfStats(q.data || [])
  const checkin = async (g: GolfGuest) => {
    if (!await ui.confirm({ title: 'Check-in manual?', okLabel: 'Check-in', text: <><b>{g.name}</b> akan dicatat hadir sekarang.</> })) return
    setBusy(g.id); await ui.run(() => callFn('golf', { action: 'checkin', id: g.id, via: 'daftar' }), { success: 'Check-in berhasil', successText: g.name }); setBusy(null); void q.reload()
  }
  const uncheck = async (g: GolfGuest) => {
    if (!await ui.confirm({ title: 'Batalkan kehadiran?', danger: true, okLabel: 'Batalkan', text: <>Status hadir <b>{g.name}</b> dikembalikan menjadi belum hadir. Tindakan tercatat di riwayat.</> })) return
    setBusy(g.id); await ui.run(() => callFn('golf', { action: 'uncheck', id: g.id }), { success: 'Kehadiran dibatalkan' }); setBusy(null); void q.reload()
  }
  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Tamu', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{[r.position, r.company].filter(Boolean).join(' · ') || '-'}</div></> },
    { key: 'j', header: 'Jersey', sort: r => r.jersey || 'z', render: r => r.jersey ? <Badge tone="indigo">{r.jersey}</Badge> : <span className="text-slate-400">-</span> },
    { key: 'r', header: 'Konfirmasi', sort: r => r.rsvp || 'z', render: r => r.rsvp === 'ikut' ? <Badge tone="green">Ikut</Badge> : r.rsvp === 'tidak' ? <Badge tone="red">Tidak ikut</Badge> : <Badge tone="gray">Belum konfirmasi</Badge> },
    { key: 's', header: 'Status', sort: r => r.checked_in_at ? 1 : 0, render: r => r.checked_in_at ? <Badge tone="green">Hadir</Badge> : <Badge tone="amber">Belum hadir</Badge> },
    { key: 't', header: 'Waktu check-in', sort: r => r.checked_in_at, render: r => r.checked_in_at ? <div className="text-xs"><div>{fmtDateTime(r.checked_in_at, true)}</div><div className="text-slate-500">{r.checked_in_by || ''}{r.checked_in_via ? ` · ${VIA_LABEL[r.checked_in_via] || r.checked_in_via}` : ''}</div></div> : <span className="text-slate-400">-</span> },
  ]
  return <>
    <PageHeader title="Data Kehadiran Golf" subtitle="Status kehadiran semua tamu Golf. Scan QR di menu Scan; check-in manual bila QR tidak terbaca." />
    <div className="mb-4 grid grid-cols-3 gap-3"><StatCard label="Hadir" value={s.hadir} icon={<CheckCircle2 size={20} />} tone="green" /><StatCard label="Belum hadir" value={s.belumHadir} tone="amber" hint="tidak termasuk yang menyatakan tidak ikut" /><StatCard label="Total tamu" value={s.total} /></div>
    <DataTable rows={q.data || []} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.position || ''}`} searchPlaceholder="Cari tamu…" filterFn={f ? (r => f === 'hadir' ? !!r.checked_in_at : !r.checked_in_at) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter kehadiran" value={f} onChange={e => setF(e.target.value)}><option value="">Semua</option><option value="hadir">Sudah hadir</option><option value="belum">Belum hadir</option></select>}
      empty="Belum ada tamu." actions={r => r.checked_in_at
        ? (admin ? <button className="btn btn-ghost btn-sm text-rose-600" disabled={busy === r.id} onClick={() => void uncheck(r)}><Undo2 size={14} /> Batal hadir</button> : null)
        : <button className="btn btn-secondary btn-sm" disabled={busy === r.id} onClick={() => void checkin(r)}><CheckCircle2 size={14} /> Check-in</button>} />
  </>
}
