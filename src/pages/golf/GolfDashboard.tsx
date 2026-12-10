import { Link } from 'react-router-dom'
import { CalendarCheck, CheckCircle2, Clock, Copy, HelpCircle, ScanLine, Send, UserCheck, UserX, Users } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { fmtDateTime, num } from '../../lib/utils'
import { CHECKIN_TYPES, GOLF_EVENT, LOG_LABEL, confirmLink, golfStats, jerseyRecap, useGolfGuests, useGolfLogs } from '../../lib/golf'
import { JERSEY_SIZES } from '../../../shared/codes'
import { Alert, Badge, EmptyState, PageHeader, Section, Skeleton, StatCard, useUI } from '../../components/ui'

export default function GolfDashboard() {
  const ui = useUI(), admin = useAuth().role !== 'petugas', g = useGolfGuests(), lg = useGolfLogs(80, 10000)
  const s = g.data ? golfStats(g.data) : null, v = (x?: number) => s ? num(x) : <Skeleton className="mt-1 h-7 w-14" />
  // Seperti Tenant Award: hanya aktivitas check-in (bukan distribusi / perubahan data tamu). Diambil lebih banyak lalu disaring, karena log berisi semua jenis aktivitas.
  const recent = (lg.data || []).filter(r => CHECKIN_TYPES.includes(r.type) && r.type !== 'scan_tidak_valid').slice(0, 10)
  const pct = s && s.aktif ? Math.round((s.hadir / s.aktif) * 100) : 0
  const copy = async () => { try { await navigator.clipboard.writeText(confirmLink()); void ui.success('Link konfirmasi disalin', confirmLink()) } catch { void ui.error('Tidak bisa menyalin otomatis.') } }
  return <>
    <PageHeader title="Dashboard Golf" subtitle={`${GOLF_EVENT.name} · ${GOLF_EVENT.date} · ${GOLF_EVENT.venue} · Registrasi ${GOLF_EVENT.reg}`} actions={<>
      {admin && <button className="btn btn-secondary" onClick={() => void copy()}><Copy size={16} /> Salin link konfirmasi</button>}
      <Link to="/app/golf/scan" className="btn btn-primary"><ScanLine size={16} /> Mulai scan</Link></>} />
    {g.error && <div className="mb-4"><Alert tone="error">{g.error}</Alert></div>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Total tamu" value={v(s?.total)} icon={<Users size={20} />} />
      <StatCard label="Konfirmasi ikut" value={v(s?.ikut)} icon={<UserCheck size={20} />} tone="green" hint={s ? `${s.tidak} tidak ikut` : undefined} />
      <StatCard label="Belum konfirmasi" value={v(s?.belumKonfirmasi)} icon={<HelpCircle size={20} />} tone="amber" />
      <StatCard label="Undangan terkirim" value={v(s?.terkirim)} icon={<Send size={20} />} tone="blue" hint={s ? `${s.belumKirim} belum${s.gagal ? ` · ${s.gagal} gagal` : ''}` : undefined} />
      <StatCard label="Hadir" value={v(s?.hadir)} icon={<CheckCircle2 size={20} />} tone="green" hint={s ? `${pct}% dari ${s.aktif} tamu` : undefined} />
      <StatCard label="Belum hadir" value={v(s?.belumHadir)} icon={<Clock size={20} />} tone="amber" />
      <StatCard label="Tidak ikut" value={v(s?.tidak)} icon={<UserX size={20} />} tone="red" />
      <StatCard label="Tanggal acara" value={<span className="text-lg">12 Des 2026</span>} icon={<CalendarCheck size={20} />} tone="indigo" hint={GOLF_EVENT.venue} />
    </div>
    {g.data && <div className="mt-4"><Section title="Rekap ukuran jersey" actions={<Link to="/app/golf/tamu" className="text-xs text-brand-700 underline">Lihat data tamu</Link>}>{(() => {
      const j = jerseyRecap(g.data)
      return <><div className="grid grid-cols-5 gap-2 sm:grid-cols-10">{JERSEY_SIZES.map(sz => <div key={sz} className="rounded-lg border border-slate-200 p-2 text-center"><div className="text-xs font-semibold text-slate-500">{sz}</div><div className="text-xl font-bold">{num(j.by[sz])}</div></div>)}</div>
        <p className="mt-2 text-xs text-slate-500">Total {num(j.total)} jersey (tidak termasuk tamu yang menyatakan tidak ikut){j.belum ? ` · ${num(j.belum)} tamu belum mengisi ukuran` : ''}.</p></>
    })()}</Section></div>}
    <div className="mt-4"><Section title="Check-in terbaru" actions={<Link to="/app/golf/riwayat" className="text-xs text-brand-700 underline">Lihat semua riwayat</Link>}>
      {lg.loading && !lg.data ? <Skeleton className="h-20" /> : !recent.length ? <EmptyState text="Belum ada aktivitas check-in." /> :
        <ul className="divide-y divide-slate-100">{recent.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span className="flex items-center gap-2"><Badge tone={LOG_LABEL[r.type]?.[0] || 'gray'}>{LOG_LABEL[r.type]?.[1] || r.type}</Badge><b className="font-medium">{r.guest_name}</b><span className="text-slate-500">· {r.by}</span></span>
          <span className="text-xs text-slate-400">{fmtDateTime(r.at)}</span></li>)}</ul>}
    </Section></div>
  </>
}
