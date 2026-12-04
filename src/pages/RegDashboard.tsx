import { Link } from 'react-router-dom'
import { useKeepWarm } from '../lib/hooks'
import { ScanLine, UserCheck, UserX, Users, Percent } from 'lucide-react'
import { useCheckinHistory, useOverview, useStats } from '../lib/data'
import { ACTIVITY_LABEL, fmtDateTime, num } from '../lib/utils'
import { Alert, EmptyState, PageHeader, Section, Skeleton, StatCard } from '../components/ui'

export default function RegDashboard() {
  useKeepWarm('checkin')
  const st = useStats(), rec = useCheckinHistory(10), ov = useOverview()
  const wait = { data: ov.data ? ov.data.filter(t => !t.checked_in).length : null }
  const s = st.data, v = (x?: number, sfx = '') => st.loading && !s ? <Skeleton className="mt-1 h-7 w-14" /> : `${num(x)}${sfx}`
  return <>
    <PageHeader title="Dashboard Registrasi" subtitle="Pantauan check-in langsung (diperbarui otomatis)." actions={<Link to="/app/registrasi/scan" className="btn btn-primary"><ScanLine size={16} /> Mulai scan</Link>} />
    {st.error && <div className="mb-4"><Alert tone="error">{st.error}</Alert></div>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Tenant hadir" value={v(s?.tenants_present)} icon={<UserCheck size={20} />} tone="green" />
      <StatCard label="Belum hadir" value={wait.data == null ? v(s?.tenants_absent) : num(wait.data)} icon={<UserX size={20} />} tone="amber" />
      <StatCard label="Perwakilan hadir" value={v(s?.representatives_present)} icon={<Users size={20} />} />
      <StatCard label="Kehadiran" value={v(s?.attendance_percent, '%')} icon={<Percent size={20} />} tone="indigo" hint={s ? `dari ${num(s.total_tenants)} tenant` : undefined} />
    </div>
    <div className="mt-4"><Section title="Check-in terbaru">
      {rec.loading && !rec.data ? <Skeleton className="h-20" /> : !rec.data?.length ? <EmptyState text="Belum ada aktivitas check-in." /> :
        <ul className="divide-y divide-slate-100">{rec.data.map(r => <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"><span><b className="font-medium">{r.company_name}</b> <span className="text-slate-500">· {ACTIVITY_LABEL[r.activity_type] || r.activity_type}{r.new_count != null && r.activity_type !== 'scan_ulang' ? ` · ${r.new_count} orang` : ''} · {r.performed_by_name || '-'}</span></span><span className="text-xs text-slate-400">{fmtDateTime(r.created_at)}</span></li>)}</ul>}
    </Section></div>
  </>
}
