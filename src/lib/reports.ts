import { readAll, joinTenants } from './data'
import { ACTIVITY_LABEL, REP_LABEL, fmtDate, hhmm, one } from './utils'
import { getDoc, doc } from 'firebase/firestore'
import { db } from './firebase'
import type { ActivityLog, EventSettings, Invitation, Profile, Representative, RepStatus, SendStatus, Tenant } from './types'

export type ReportId = 'ringkasan' | 'tenant' | 'kehadiran' | 'riwayat' | 'rekap'
export type Cell = string | number | Date | null
export interface ReportCol { header: string; key: string; width: number; type?: 'text' | 'int' | 'datetime' | 'link'; align?: 'left' | 'center' | 'right' }
export interface Report {
  id: ReportId; title: string; sheet: string; file: string; landscape: boolean
  kind: 'table' | 'kv'; columns: ReportCol[]; rows: Record<string, Cell>[]
  /** kolom numerik yang dijumlahkan pada baris total */
  totals?: string[]
}
export const REPORTS: { id: ReportId; title: string; desc: string; sheet: string }[] = [
  { id: 'ringkasan', sheet: 'Ringkasan Acara', title: 'Ringkasan Acara', desc: 'Informasi acara, total tenant, undangan, kehadiran, dan persentase.' },
  { id: 'tenant', sheet: 'Data Tenant', title: 'Data Seluruh Tenant', desc: 'Seluruh tenant beserta kontak, nama perwakilan, kode undangan, status undangan dan kehadiran.' },
  { id: 'kehadiran', sheet: 'Detail Kehadiran', title: 'Detail Kehadiran Tenant', desc: 'Nama perwakilan dan statusnya, jumlah nama/penyesuaian/akhir, waktu check-in, petugas.' },
  { id: 'riwayat', sheet: 'Riwayat Check-in', title: 'Riwayat Check-in', desc: 'Seluruh perubahan check-in dan nama perwakilan (sebelum → sesudah, alasan, petugas).' },
  { id: 'rekap', sheet: 'Rekap Perwakilan', title: 'Rekap Jumlah Perwakilan', desc: 'Jumlah nama, hadir, tidak hadir, penyesuaian, dan jumlah akhir per tenant.' },
]

interface TRow { id: string; company_name: string; contact_name: string | null; position?: string | null; company_email: string | null; whatsapp_number: string | null; deleted_at: string | null
  invitations: Pick<Invitation, 'id' | 'invitation_code' | 'email_status' | 'whatsapp_status' | 'is_active'>[]
  attendance: { checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number; souvenir_count?: number } | { checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number; souvenir_count?: number }[] | null
  tenant_representatives: { id: string; representative_name: string; attendance_status: RepStatus; created_at: string }[] }
interface CLog { id: string; tenant_id: string; activity_type: string; old_count: number | null; new_count: number | null; reason: string | null; performed_by: string | null; created_at: string }
interface RLog { id: string; tenant_id: string; activity_type: string; old_name: string | null; new_name: string | null; old_status: string | null; new_status: string | null; reason: string | null; performed_by: string | null; created_at: string }

export interface ReportContext { seats?: Map<string, string>; event: EventSettings | null; generatedAt: Date; /** tautan undangan per tenant (hanya diisi saat mengunduh) */ links?: Map<string, string>; tenants: TRow[]; clogs: CLog[]; rlogs: RLog[]; people: Map<string, string> }

function seatMap(asg: { tenant_id: string | null; table_no: number; seat_no: number }[]) {
  const by = new Map<string, number[]>(); asg.forEach(a => { if (a.tenant_id) by.set(a.tenant_id, [...(by.get(a.tenant_id) || []), a.table_no]) })
  return new Map([...by].map(([k, v]) => [k, `Meja ${[...new Set(v)].sort((x, y) => x - y).join(', ')}`]))
}
export async function loadReportContext(): Promise<ReportContext> {
  const [ev, tenants, invs, atts, reps, clogs, rlogs, users, asg] = await Promise.all([
    getDoc(doc(db, 'event', 'main')), readAll<Tenant>('tenants'), readAll<Invitation>('invitations'), readAll<{ id: string; tenant_id: string; checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number }>('attendance'),
    readAll<Representative>('representatives'), readAll<CLog>('checkin_logs'), readAll<RLog>('rep_logs'), readAll<Profile>('users'), readAll<{ tenant_id: string | null; table_no: number; seat_no: number }>('seating_assignments').catch(() => []),
  ])
  const byTime = <T extends { created_at: string }>(x: T[]) => x.sort((a, b) => a.created_at.localeCompare(b.created_at))
  return { event: ev.exists() ? ({ id: ev.id, ...ev.data() } as EventSettings) : null, generatedAt: new Date(), tenants: joinTenants(tenants, invs, atts, reps) as unknown as TRow[], clogs: byTime(clogs), rlogs: byTime(rlogs), people: new Map(users.map(p => [p.id, p.full_name])), seats: seatMap(asg) }
}

const SEND: Record<SendStatus, [string, string]> = { belum: ['Belum dikirim', 'Belum dikirim'], diproses: ['Sedang diproses', 'Sedang diproses'], diterima: ['Diterima penyedia', 'Permintaan diterima API'], gagal: ['Gagal', 'Gagal'] }
const live = (c: ReportContext) => c.tenants.filter(t => !t.deleted_at)
const inv = (t: TRow) => t.invitations?.find(i => i.is_active) || null
const att = (t: TRow) => one(t.attendance)
const names = (t: TRow) => (t.tenant_representatives || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
const counts = (t: TRow) => {
  const rs = names(t), a = att(t), hadir = rs.filter(r => r.attendance_status === 'hadir').length
  return { nama: rs.filter(r => r.attendance_status !== 'digantikan').length, hadir, absen: rs.filter(r => r.attendance_status === 'tidak_hadir').length, adj: a?.adjusted_representative_count ?? 0, akhir: a ? a.representative_count + a.adjusted_representative_count : 0 }
}
const souvenirs = (t: TRow) => att(t)?.souvenir_count ?? 0
const invStatus = (t: TRow) => { const i = inv(t); return i ? `Email: ${SEND[i.email_status][0]}; WhatsApp: ${SEND[i.whatsapp_status][1]}` : 'Undangan belum dibuat' }
const eventTime = (e: EventSettings | null) => e?.start_time ? `Waktu acara ${hhmm(e.start_time)}${e.end_time ? ' – ' + hhmm(e.end_time) : ''} WIB` : '-'

/** Nomor meja terkecil dari teks "Meja 3, 4"; yang belum punya meja diletakkan paling bawah. */
const tableNo = (c: ReportContext, t: TRow) => Number(c.seats?.get(t.id)?.match(/\d+/)?.[0] ?? 999)
const checkinAt = (t: TRow) => att(t)?.checked_in_at || ''

export function buildReport(id: ReportId, c: ReportContext): Report {
  const T = live(c), e = c.event
  if (id === 'ringkasan') {
    const hadirT = T.filter(t => att(t)), reps = hadirT.reduce((s, t) => s + counts(t).akhir, 0), sent = T.filter(t => { const i = inv(t); return i && (i.email_status === 'diterima' || i.whatsapp_status === 'diterima') }).length
    const kv: [string, Cell][] = [
      ['Nama acara', [e?.event_name, e?.subtitle].filter(Boolean).join(' · ') || '-'], ['Deskripsi', e?.description || '-'], ['Tanggal acara', fmtDate(e?.event_date)], ['Waktu', eventTime(e)], ['Lokasi', e?.venue_name || '-'], ['Alamat lokasi', e?.venue_address || '-'],
      ['Total tenant', T.length], ['Total undangan dibuat', T.filter(inv).length], ['Undangan terkirim (diterima penyedia/API)', sent], ['Total tenant hadir', hadirT.length], ['Total tenant belum hadir', T.length - hadirT.length],
      ['Total perwakilan hadir (termasuk penyesuaian)', reps], ['Total souvenir diterima', hadirT.reduce((s, t) => s + souvenirs(t), 0)], ['Tenant yang menerima souvenir', hadirT.filter(t => souvenirs(t) > 0).length],
      ['Persentase kehadiran (%)', T.length ? Math.round(hadirT.length * 1000 / T.length) / 10 : 0], ['Waktu pembuatan laporan', c.generatedAt],
    ]
    return { id, title: 'Ringkasan Acara', sheet: 'Ringkasan Acara', file: 'ringkasan-acara', landscape: false, kind: 'kv',
      columns: [{ header: 'Keterangan', key: 'k', width: 46 }, { header: 'Nilai', key: 'v', width: 52, align: 'left' }], rows: kv.map(([k, v]) => ({ k, v })) }
  }
  if (id === 'tenant') return { id, title: 'Data Seluruh Tenant', sheet: 'Data Tenant', file: 'data-tenant', landscape: true, kind: 'table',
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'ID Tenant', key: 'id', width: 38 }, { header: 'Nama Perusahaan', key: 'company', width: 34 }, { header: 'Nama Penerima', key: 'contact', width: 24 }, { header: 'Jabatan', key: 'position', width: 24 }, { header: 'Nama Perwakilan', key: 'reps', width: 34 },
<<<<<<< HEAD
      { header: 'Email Perusahaan', key: 'email', width: 30 }, { header: 'Nomor WhatsApp', key: 'wa', width: 17 }, { header: 'Kode Undangan', key: 'code', width: 16 }, { header: 'Meja', key: 'seat', width: 16 }, ...(c.links ? [{ header: 'Tautan Undangan', key: 'link', width: 20, type: 'link' as const }] : []), { header: 'Status Undangan', key: 'inv', width: 46 }, { header: 'Status Kehadiran', key: 'att', width: 16, align: 'center' as const }, { header: 'Souvenir', key: 'sv', width: 11, type: 'int' as const, align: 'center' as const }],
    rows: [...T].sort((a, b) => tableNo(c, a) - tableNo(c, b) || a.company_name.localeCompare(b.company_name, 'id', { numeric: true })).map((t, i) => ({ no: i + 1, id: t.id, company: t.company_name, contact: t.contact_name || '', position: t.position || '', reps: names(t).filter(r => r.attendance_status !== 'digantikan').map(r => r.representative_name).join('\n'), email: t.company_email || '', wa: t.whatsapp_number || '', code: inv(t)?.invitation_code || '', seat: c.seats?.get(t.id) || '', link: c.links?.get(t.id) || '', inv: invStatus(t), att: att(t) ? 'Hadir' : 'Belum hadir', sv: souvenirs(t) })) }
  if (id === 'kehadiran') return { id, title: 'Detail Kehadiran Tenant', sheet: 'Detail Kehadiran', file: 'detail-kehadiran', landscape: true, kind: 'table', totals: ['nama', 'adj', 'akhir', 'sv'],
=======
      { header: 'Email Perusahaan', key: 'email', width: 30 }, { header: 'Nomor WhatsApp', key: 'wa', width: 17 }, { header: 'Kode Undangan', key: 'code', width: 16 }, { header: 'Meja', key: 'seat', width: 16 }, ...(c.links ? [{ header: 'Tautan Undangan', key: 'link', width: 20, type: 'link' as const }] : []), { header: 'Status Undangan', key: 'inv', width: 46 }, { header: 'Status Kehadiran', key: 'att', width: 16, align: 'center' as const }],
    rows: [...T].sort((a, b) => tableNo(c, a) - tableNo(c, b) || a.company_name.localeCompare(b.company_name, 'id', { numeric: true })).map((t, i) => ({ no: i + 1, id: t.id, company: t.company_name, contact: t.contact_name || '', position: t.position || '', reps: names(t).filter(r => r.attendance_status !== 'digantikan').map(r => r.representative_name).join('\n'), email: t.company_email || '', wa: t.whatsapp_number || '', code: inv(t)?.invitation_code || '', seat: c.seats?.get(t.id) || '', link: c.links?.get(t.id) || '', inv: invStatus(t), att: att(t) ? 'Hadir' : 'Belum hadir' })) }
  if (id === 'kehadiran') return { id, title: 'Detail Kehadiran Tenant', sheet: 'Detail Kehadiran', file: 'detail-kehadiran', landscape: true, kind: 'table', totals: ['nama', 'adj', 'akhir'],
>>>>>>> 32d1a9deb45f7a5c46b94cc72826964110951ce5
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 32 }, { header: 'Kode Undangan', key: 'code', width: 16 }, { header: 'Nama Perwakilan', key: 'names', width: 34 }, { header: 'Status Perwakilan', key: 'status', width: 18 },
      { header: 'Jumlah Nama', key: 'nama', width: 12, type: 'int', align: 'center' }, { header: 'Jumlah Penyesuaian', key: 'adj', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Akhir Tercatat', key: 'akhir', width: 14, type: 'int', align: 'center' },
      { header: 'Souvenir', key: 'sv', width: 11, type: 'int', align: 'center' },
      { header: 'Waktu Check-in', key: 'time', width: 18, type: 'datetime', align: 'center' }, { header: 'Petugas Registrasi', key: 'by', width: 22 }],
    rows: T.filter(att).sort((a, b) => checkinAt(a).localeCompare(checkinAt(b))).map((t, i) => { const k = counts(t), a = att(t)!, ns = names(t); return { no: i + 1, company: t.company_name, code: inv(t)?.invitation_code || '', names: ns.map(r => r.representative_name).join('\n'), status: ns.map(r => REP_LABEL[r.attendance_status]).join('\n'), nama: k.nama, adj: k.adj, akhir: k.akhir, sv: souvenirs(t), time: new Date(a.checked_in_at), by: (a.checked_in_by && c.people.get(a.checked_in_by)) || '' } }) }
  if (id === 'rekap') return { id, title: 'Rekap Jumlah Perwakilan', sheet: 'Rekap Perwakilan', file: 'rekap-perwakilan', landscape: true, kind: 'table', totals: ['nama', 'hadir', 'absen', 'adj', 'akhir', 'sv'],
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 36 }, { header: 'Jumlah Nama Perwakilan', key: 'nama', width: 14, type: 'int', align: 'center' }, { header: 'Perwakilan Hadir', key: 'hadir', width: 12, type: 'int', align: 'center' },
      { header: 'Perwakilan Tidak Hadir', key: 'absen', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Penyesuaian', key: 'adj', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Akhir Tercatat', key: 'akhir', width: 14, type: 'int', align: 'center' }, { header: 'Status Kehadiran Tenant', key: 'att', width: 18, align: 'center' }, { header: 'Souvenir', key: 'sv', width: 11, type: 'int', align: 'center' }],
    rows: T.map((t, i) => { const k = counts(t); return { no: i + 1, company: t.company_name, nama: k.nama, hadir: k.hadir, absen: k.absen, adj: k.adj, akhir: k.akhir, att: att(t) ? 'Hadir' : 'Belum hadir', sv: souvenirs(t) } }) }
  // riwayat: gabungan riwayat check-in dan riwayat perubahan nama, berurutan menurut waktu
  const tm = new Map(c.tenants.map(t => [t.id, t])), who = (id: string | null) => (id && c.people.get(id)) || ''
  const merged = [
    ...c.clogs.map(l => ({ at: l.created_at, t: tm.get(l.tenant_id), act: ACTIVITY_LABEL[l.activity_type] || l.activity_type, on: '', nn: '', oc: l.old_count, nc: l.new_count, reason: l.reason, by: l.performed_by })),
    ...c.rlogs.map(l => ({ at: l.created_at, t: tm.get(l.tenant_id), act: (ACTIVITY_LABEL[l.activity_type] || l.activity_type) + (l.activity_type === 'ubah_status' || l.activity_type === 'digantikan' ? ` (${REP_LABEL[l.old_status || ''] || '-'} → ${REP_LABEL[l.new_status || ''] || '-'})` : ''), on: l.old_name || '', nn: l.new_name || '', oc: null as number | null, nc: null as number | null, reason: l.reason, by: l.performed_by })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  return { id: 'riwayat', title: 'Riwayat Check-in', sheet: 'Riwayat Check-in', file: 'riwayat-checkin', landscape: true, kind: 'table',
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Waktu Aktivitas', key: 'time', width: 19, type: 'datetime', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 32 }, { header: 'Kode Undangan', key: 'code', width: 16 }, { header: 'Jenis Aktivitas', key: 'act', width: 30 },
      { header: 'Nama Sebelum Perubahan', key: 'on', width: 26 }, { header: 'Nama Setelah Perubahan', key: 'nn', width: 26 }, { header: 'Jumlah Sebelum', key: 'oc', width: 10, type: 'int', align: 'center' }, { header: 'Jumlah Sesudah', key: 'nc', width: 10, type: 'int', align: 'center' }, { header: 'Alasan Perubahan', key: 'reason', width: 34 }, { header: 'Petugas', key: 'by', width: 22 }],
    rows: merged.map((m, i) => ({ no: i + 1, time: new Date(m.at), company: m.t?.company_name || '(dihapus)', code: m.t ? inv(m.t)?.invitation_code || m.t.invitations?.[0]?.invitation_code || '' : '', act: m.act, on: m.on, nn: m.nn, oc: m.oc, nc: m.nc, reason: m.reason || '', by: who(m.by) })) }
}
export type { ActivityLog }
