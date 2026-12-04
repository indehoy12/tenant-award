import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Mail, MailX, MessageCircle, AlertOctagon, UserCheck, UserX, Users, UsersRound, CalendarDays, Clock, MapPin } from 'lucide-react'
import { useOverview, useRecentActivity, useStats } from '../lib/data'
import { useAuth } from '../lib/auth'
import { useEvent } from '../lib/event'
import { fmtDate, fmtShort, hhmm, num } from '../lib/utils'
import { Alert, EmptyState, PageHeader, Section, Skeleton, StatCard } from '../components/ui'

const TZ = 'Asia/Jakarta'
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })

function countdown(date?: string | null) {
  if (!date) return null
  const diff = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(dayKey.format(new Date()) + 'T00:00:00Z')) / 86400000)
  return diff > 0 ? `H-${diff}` : diff === 0 ? 'Hari ini' : 'Selesai'
}

const Progress = ({ label, value, total }: { label: string; value: number; total: number }) => {
  const pct = total ? Math.min(100, Math.round(value * 100 / total)) : 0
  return <div>
    <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium">{label}</span><span className="text-slate-500">{num(value)} dari {num(total)} · {pct}%</span></div>
    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>
  </div>
}

const Group = ({ title, children, cols = 'lg:grid-cols-4' }: { title: string; children: React.ReactNode; cols?: string }) => <div className="mt-5">
  <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
  <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${cols}`}>{children}</div>
</div>

export default function Dashboard() {
  const st = useStats(), ov = useOverview(), { event: ev } = useEvent()
  const act = useRecentActivity(ov.data), { role } = useAuth()
  const s = st.data, L = st.loading && !s
  const v = (x: number | null | undefined, suffix = '') => L ? <Skeleton className="mt-1 h-7 w-16" /> : `${num(x)}${suffix}`
  const cd = countdown(ev?.event_date)
  const recent = act.items
  const waiting = (ov.data || []).filter(r => !r.checked_in)
  const hours = useMemo(() => {
    const m = new Map<string, number>()
    ;(ov.data || []).forEach(r => { if (r.checked_in && r.checked_in_at) { const h = hourFmt.format(new Date(r.checked_in_at)).slice(0, 2); m.set(h, (m.get(h) || 0) + 1) } })
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [ov.data])
  const maxH = Math.max(1, ...hours.map(h => h[1]))
  const avg = s && s.tenants_present ? Math.round(s.representatives_present * 10 / s.tenants_present) / 10 : 0

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Ringkasan persiapan dan kehadiran acara (diperbarui otomatis)." />
      {st.error && <div className="mb-4"><Alert tone="error">{st.error}</Alert></div>}

      {ev && <div className="card flex flex-wrap items-center justify-between gap-4 border-brand-900 bg-brand-900 p-5 text-white">
        <div className="min-w-0">
          <div className="font-display text-xl">{ev.event_name}</div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-brand-100">
            {ev.event_date && <span className="inline-flex items-center gap-1.5"><CalendarDays size={15} />{fmtDate(ev.event_date)}</span>}
            {ev.start_time && <span className="inline-flex items-center gap-1.5"><Clock size={15} />{hhmm(ev.start_time)}{ev.end_time ? ` – ${hhmm(ev.end_time)}` : ''} WIB</span>}
            {ev.venue_name && <span className="inline-flex items-center gap-1.5"><MapPin size={15} />{ev.venue_name}</span>}
          </div>
        </div>
        {cd && <div className="rounded-lg bg-white/10 px-5 py-2 text-center"><div className="gold-text font-display text-2xl">{cd}</div><div className="text-xs text-brand-100">acara</div></div>}
      </div>}

      <Group title="Persiapan undangan" cols="lg:grid-cols-3">
        <StatCard label="Total tenant" value={v(s?.total_tenants)} icon={<Building2 size={20} />} />
        <StatCard label="Undangan dibuat" value={v(s?.invitations_created)} icon={<Mail size={20} />} tone="blue" />
        <StatCard label="Belum punya undangan" value={v(s?.tenants_without_invitation)} icon={<MailX size={20} />} tone="amber" />
        <StatCard label="Email diterima" value={v(s?.email_sent)} icon={<Mail size={20} />} tone="green" hint="Diterima penyedia, belum tentu dibaca" />
        <StatCard label="WhatsApp diterima" value={v(s?.whatsapp_sent)} icon={<MessageCircle size={20} />} tone="green" />
        <StatCard label="Gagal kirim" value={v(s?.invitations_failed)} icon={<AlertOctagon size={20} />} tone="red" />
      </Group>

      <Group title="Kehadiran">
        <StatCard label="Tenant sudah hadir" value={v(s?.tenants_present)} icon={<UserCheck size={20} />} tone="green" />
        <StatCard label="Tenant belum hadir" value={v(s?.tenants_absent)} icon={<UserX size={20} />} tone="amber" />
        <StatCard label="Orang hadir" value={v(s?.representatives_present)} icon={<Users size={20} />} />
        <StatCard label="Rata-rata per tenant" value={L ? <Skeleton className="mt-1 h-7 w-16" /> : String(avg).replace('.', ',')} icon={<UsersRound size={20} />} tone="indigo" hint="Orang hadir per tenant yang check-in" />
      </Group>

      {s && <div className="card mt-5 grid gap-5 p-4 sm:grid-cols-2">
        <Progress label="Undangan terkirim" value={s.invitations_sent ?? 0} total={s.total_tenants} />
        <Progress label="Kehadiran tenant" value={s.tenants_present} total={s.total_tenants} />
      </div>}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Section title={`Belum hadir${ov.data ? ` (${num(waiting.length)})` : ''}`} actions={<Link to="/app/registrasi/kehadiran" className="text-xs font-medium text-brand-600 hover:underline">Lihat data kehadiran</Link>}>
          {ov.loading && !ov.data ? <Skeleton className="h-20" /> : !ov.data?.length ? <EmptyState text="Belum ada tenant." />
            : !waiting.length ? <EmptyState text="Semua tenant sudah hadir." />
            : <><ul className="divide-y divide-slate-100">{waiting.slice(0, 8).map(r => <li key={r.tenant_id} className="flex items-baseline justify-between gap-2 py-2 text-sm"><span className="font-medium">{r.company_name}</span><span className="font-mono text-xs text-slate-400">{r.invitation_code || '-'}</span></li>)}</ul>
              {waiting.length > 8 && <p className="mt-2 text-xs text-slate-500">dan {num(waiting.length - 8)} tenant lainnya</p>}</>}
        </Section>
        <Section title="Check-in per jam">
          {ov.loading && !ov.data ? <Skeleton className="h-20" /> : !hours.length ? <EmptyState text="Belum ada check-in." />
            : <ul className="space-y-2">{hours.map(([h, n]) => <li key={h} className="flex items-center gap-3 text-sm"><span className="w-12 text-xs text-slate-500">{h}:00</span>
              <div className="h-5 flex-1 overflow-hidden rounded bg-slate-100"><div className="h-full rounded bg-brand-600" style={{ width: `${Math.round(n * 100 / maxH)}%` }} /></div><span className="w-8 text-right font-medium">{n}</span></li>)}</ul>}
        </Section>
      </div>

      <div className="mt-4"><Section title="Aktivitas terbaru" actions={role === 'superadmin' ? <Link to="/app/aktivitas/audit" className="text-xs font-medium text-brand-600 hover:underline">Lihat semua</Link> : undefined}>
        {act.loading && !recent.length ? <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-5" />)}</div>
          : !recent.length ? <EmptyState text="Belum ada aktivitas." />
          : <ul className="divide-y divide-slate-100">{recent.map(a => <li key={a.id} className="flex items-baseline justify-between gap-2 py-2 text-sm"><span className="text-slate-700">{a.text}</span><span className="text-xs text-slate-400">{fmtShort(a.at)}</span></li>)}</ul>}
      </Section></div>
    </>
  )
}
