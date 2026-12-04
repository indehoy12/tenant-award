// Hook data (realtime) dan penggabungan antar koleksi di browser. Pengganti query SQL/RPC pada versi Firebase.
import { useMemo } from 'react'
import { collection, getDocs } from 'firebase/firestore'
import { db } from './firebase'
import { useCol, useDocLive } from './live'
import { useAuth } from './auth'
import { DEFAULT_SETTINGS, type Settings } from './settings'
import type { AttendanceOverview, CheckinHistoryRow, DashboardStats, DistributionLog, Invitation, Profile, Representative, Tenant, TenantRow } from './types'

type AttDoc = NonNullable<Exclude<TenantRow['attendance'], unknown[]>>
const byName = (a: { company_name: string }, b: { company_name: string }) => a.company_name.localeCompare(b.company_name, 'id', { sensitivity: 'base' })
const noop = async () => {}
const ERR = 'Gagal memuat data. Periksa koneksi internet atau hak akses akun Anda.'

/** Menggabungkan tenant + undangan + kehadiran + perwakilan menjadi baris yang sama seperti hasil join SQL sebelumnya. */
export function joinTenants(tenants: Tenant[], invs: Invitation[], atts: (AttDoc & { tenant_id: string })[], reps: Representative[]): TenantRow[] {
  const invBy = new Map<string, Invitation[]>(), attBy = new Map(atts.map(a => [a.tenant_id, a])), repBy = new Map<string, Representative[]>()
  invs.forEach(i => invBy.set(i.tenant_id, [...(invBy.get(i.tenant_id) || []), i]))
  reps.forEach(r => repBy.set(r.tenant_id, [...(repBy.get(r.tenant_id) || []), r]))
  return tenants.filter(t => !t.deleted_at).sort(byName).map(t => ({
    ...t, invitations: invBy.get(t.id) || [], attendance: attBy.get(t.id) || null,
    tenant_representatives: (repBy.get(t.id) || []).sort((a, b) => a.created_at.localeCompare(b.created_at)),
  }))
}

/** Semua tenant lengkap dengan undangan, kehadiran, dan perwakilan (hanya Admin/Superadmin). Realtime: tidak perlu reload manual. */
export function useTenants() {
  const { role } = useAuth(), on = role === 'superadmin' || role === 'admin'
  const t = useCol<Tenant>('tenants', {}, on), i = useCol<Invitation>('invitations', {}, on), a = useCol<AttDoc & { tenant_id: string }>('attendance', {}, on), r = useCol<Representative>('representatives', {}, on)
  const loading = on && (t.loading || i.loading || a.loading || r.loading), error = t.error || i.error || a.error || r.error
  const data = useMemo(() => loading ? null : joinTenants(t.rows, i.rows, a.rows, r.rows), [loading, t.rows, i.rows, a.rows, r.rows])
  return { data, loading, error: error ? ERR : null, reload: noop }
}

/** Ringkasan kehadiran per tenant. Boleh dibaca semua staf (tanpa email/WhatsApp tenant). */
export function useOverview() {
  const o = useCol<AttendanceOverview>('overview')
  const data = useMemo(() => o.loading ? null : [...o.rows].sort(byName), [o.loading, o.rows])
  return { data, loading: o.loading, error: o.error ? ERR : null, reload: noop }
}

/** Statistik dashboard (pengganti RPC dashboard_stats). Angka undangan hanya tersedia untuk Admin/Superadmin. */
export function useStats() {
  const { role } = useAuth(), adm = role === 'superadmin' || role === 'admin'
  const o = useCol<AttendanceOverview>('overview'), inv = useCol<Invitation>('invitations', {}, adm)
  const loading = o.loading || (adm && inv.loading)
  const data = useMemo<DashboardStats | null>(() => {
    if (loading) return null
    const tt = o.rows.length, present = o.rows.filter(r => r.checked_in), reps = present.reduce((s, r) => s + r.final_count, 0)
    let created: number | null = null, sent: number | null = null, failed: number | null = null, emailOk: number | null = null, waOk: number | null = null, noInv: number | null = null
    if (adm) {
      const act = inv.rows.filter(i => i.is_active), ok = (i: Invitation) => i.email_status === 'diterima' || i.whatsapp_status === 'diterima'
      created = act.length; noInv = Math.max(0, tt - act.length); emailOk = act.filter(i => i.email_status === 'diterima').length; waOk = act.filter(i => i.whatsapp_status === 'diterima').length; sent = act.filter(ok).length; failed = act.filter(i => (i.email_status === 'gagal' || i.whatsapp_status === 'gagal') && !ok(i)).length
    }
    return { total_tenants: tt, invitations_created: created, invitations_sent: sent, invitations_failed: failed, tenants_present: present.length, tenants_absent: tt - present.length,
      representatives_present: reps, attendance_percent: tt ? Math.round(present.length * 1000 / tt) / 10 : 0,
      email_sent: emailOk, whatsapp_sent: waOk, tenants_without_invitation: noInv }
  }, [loading, adm, o.rows, inv.rows])
  return { data, loading, error: o.error || inv.error ? ERR : null, reload: noop }
}

/** Riwayat check-in terbaru (nama tenant/petugas sudah tersimpan pada tiap catatan). */
export function useCheckinHistory(max: number) {
  const l = useCol<CheckinHistoryRow>('checkin_logs', { order: 'created_at', max })
  return { data: l.loading ? null : l.rows, loading: l.loading, error: l.error ? ERR : null, reload: noop }
}

export function useUsers() {
  const { role } = useAuth(), on = role === 'superadmin' || role === 'admin', u = useCol<Profile>('users', {}, on)
  const data = useMemo(() => u.loading ? null : [...u.rows].sort((a, b) => a.created_at.localeCompare(b.created_at)), [u.loading, u.rows])
  return { data, loading: u.loading, error: u.error ? ERR : null, reload: noop }
}

export function useSettings() {
  const d = useDocLive<Partial<Settings>>('settings', 'main')
  const data = useMemo<Settings | null>(() => d.loading ? null : ({ ...DEFAULT_SETTINGS, ...(d.data || {}) }) as Settings, [d.loading, d.data])
  return { data, loading: d.loading, error: d.error ? ERR : null, reload: noop }
}

/** Pembacaan satu kali seluruh koleksi (untuk laporan). */
export async function readAll<T>(name: string): Promise<T[]> {
  return (await getDocs(collection(db, name))).docs.map(d => ({ id: d.id, ...d.data() }) as T)
}

/** Aktivitas terbaru yang ringkas dan REALTIME (dari catatan check-in dan pengiriman undangan), tanpa memanggil server. */
export function useRecentActivity(overview: AttendanceOverview[] | null, max = 6) {
  const { role } = useAuth(), adm = role === 'superadmin' || role === 'admin'
  const c = useCol<CheckinHistoryRow>('checkin_logs', { order: 'created_at', max: 20 }), d = useCol<DistributionLog>('distribution_logs', { order: 'created_at', max: 20 }, adm)
  const items = useMemo(() => {
    const name = new Map((overview || []).map(o => [o.tenant_id, o.company_name]))
    const out: { id: string; text: string; at: string }[] = []
    for (const r of c.rows) {
      if (r.activity_type === 'check_in') out.push({ id: r.id, at: r.created_at, text: `${r.company_name} check-in${r.new_count != null ? ` · ${r.new_count} orang` : ''}` })
      else if (r.activity_type === 'perubahan' || r.activity_type === 'penyesuaian_jumlah') out.push({ id: r.id, at: r.created_at, text: `${r.company_name}: data kehadiran diperbarui` })
    }
    for (const r of d.rows) {
      const ch = r.channel === 'email' ? 'Email' : 'WhatsApp', n = name.get(r.tenant_id) || 'tenant'
      if (r.status === 'diterima') out.push({ id: r.id, at: r.created_at, text: `${ch} undangan terkirim ke ${n}` })
      else if (r.status === 'gagal') out.push({ id: r.id, at: r.created_at, text: `${ch} undangan ke ${n} gagal` })
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, max)
  }, [c.rows, d.rows, overview, max])
  return { items, loading: c.loading || (adm && d.loading) }
}
