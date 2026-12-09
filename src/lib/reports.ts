import { readAll, joinTenants } from './data'
import { REP_LABEL, fmtDate, hhmm, one } from './utils'
import { getDoc, doc } from 'firebase/firestore'
import { db } from './firebase'
import type { ActivityLog, EventSettings, Invitation, Profile, Representative, RepStatus, Tenant } from './types'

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
  { id: 'tenant', sheet: 'Data Tenant', title: 'Data Seluruh Tenant', desc: 'Seluruh tenant beserta nama penerima, jabatan, dan status kehadiran.' },
  { id: 'kehadiran', sheet: 'Detail Kehadiran', title: 'Detail Kehadiran Tenant', desc: 'Nama perwakilan dan statusnya, jumlah nama/penyesuaian/akhir, waktu check-in, petugas.' },
  { id: 'riwayat', sheet: 'Riwayat Check-in', title: 'Riwayat Check-in', desc: 'Nama perwakilan yang hadir, jumlah hadir, dan waktu check-in tiap tenant.' },
  { id: 'rekap', sheet: 'Rekap Perwakilan', title: 'Rekap Jumlah Perwakilan', desc: 'Jumlah nama, hadir, tidak hadir, penyesuaian, dan jumlah akhir per tenant.' },
]

interface TRow { id: string; company_name: string; contact_name: string | null; position?: string | null; company_email: string | null; whatsapp_number: string | null; deleted_at: string | null
  invitations: Pick<Invitation, 'id' | 'invitation_code' | 'email_status' | 'whatsapp_status' | 'is_active'>[]
  attendance: { checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number } | { checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number }[] | null
  tenant_representatives: { id: string; representative_name: string; attendance_status: RepStatus; created_at: string }[] }

export interface ReportContext { event: EventSettings | null; generatedAt: Date; tenants: TRow[]; people: Map<string, string> }

export async function loadReportContext(): Promise<ReportContext> {
  const [ev, tenants, invs, atts, reps, users] = await Promise.all([
    getDoc(doc(db, 'event', 'main')), readAll<Tenant>('tenants'), readAll<Invitation>('invitations'), readAll<{ id: string; tenant_id: string; checked_in_at: string; checked_in_by: string | null; representative_count: number; adjusted_representative_count: number }>('attendance'),
    readAll<Representative>('representatives'), readAll<Profile>('users'),
  ])
  return { event: ev.exists() ? ({ id: ev.id, ...ev.data() } as EventSettings) : null, generatedAt: new Date(), tenants: joinTenants(tenants, invs, atts, reps) as unknown as TRow[], people: new Map(users.map(p => [p.id, p.full_name])) }
}

const live = (c: ReportContext) => c.tenants.filter(t => !t.deleted_at)
const inv = (t: TRow) => t.invitations?.find(i => i.is_active) || null
const att = (t: TRow) => one(t.attendance)
const names = (t: TRow) => (t.tenant_representatives || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at))
const counts = (t: TRow) => {
  const rs = names(t), a = att(t), hadir = rs.filter(r => r.attendance_status === 'hadir').length
  return { nama: rs.filter(r => r.attendance_status !== 'digantikan').length, hadir, absen: rs.filter(r => r.attendance_status === 'tidak_hadir').length, adj: a?.adjusted_representative_count ?? 0, akhir: a ? a.representative_count + a.adjusted_representative_count : 0 }
}
const eventTime = (e: EventSettings | null) => e?.start_time ? `Waktu acara ${hhmm(e.start_time)}${e.end_time ? ' – ' + hhmm(e.end_time) : ''} WIB` : '-'

export function buildReport(id: ReportId, c: ReportContext): Report {
  const T = live(c), e = c.event
  if (id === 'ringkasan') {
    const hadirT = T.filter(t => att(t)), reps = hadirT.reduce((s, t) => s + counts(t).akhir, 0), sent = T.filter(t => { const i = inv(t); return i && (i.email_status === 'diterima' || i.whatsapp_status === 'diterima') }).length
    const kv: [string, Cell][] = [
      ['Nama acara', [e?.event_name, e?.subtitle].filter(Boolean).join(' · ') || '-'], ['Deskripsi', e?.description || '-'], ['Tanggal acara', fmtDate(e?.event_date)], ['Waktu', eventTime(e)], ['Lokasi', e?.venue_name || '-'], ['Alamat lokasi', e?.venue_address || '-'],
      ['Total tenant', T.length], ['Total undangan dibuat', T.filter(inv).length], ['Undangan terkirim (diterima penyedia/API)', sent], ['Total tenant hadir', hadirT.length], ['Total tenant belum hadir', T.length - hadirT.length],
      ['Total perwakilan hadir (termasuk penyesuaian)', reps], ['Persentase kehadiran (%)', T.length ? Math.round(hadirT.length * 1000 / T.length) / 10 : 0], ['Waktu pembuatan laporan', c.generatedAt],
    ]
    return { id, title: 'Ringkasan Acara', sheet: 'Ringkasan Acara', file: 'ringkasan-acara', landscape: false, kind: 'kv',
      columns: [{ header: 'Keterangan', key: 'k', width: 46 }, { header: 'Nilai', key: 'v', width: 52, align: 'left' }], rows: kv.map(([k, v]) => ({ k, v })) }
  }
  if (id === 'tenant') return { id, title: 'Data Seluruh Tenant', sheet: 'Data Tenant', file: 'data-tenant', landscape: true, kind: 'table',
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'ID Tenant', key: 'id', width: 38 }, { header: 'Nama Perusahaan', key: 'company', width: 34 }, { header: 'Nama Penerima', key: 'contact', width: 24 }, { header: 'Jabatan', key: 'position', width: 24 },
      { header: 'Status Kehadiran', key: 'att', width: 16, align: 'center' as const }],
    rows: T.map((t, i) => ({ no: i + 1, id: t.id, company: t.company_name, contact: t.contact_name || '', position: t.position || '', att: att(t) ? 'Hadir' : 'Belum hadir' })) }
  if (id === 'kehadiran') return { id, title: 'Detail Kehadiran Tenant', sheet: 'Detail Kehadiran', file: 'detail-kehadiran', landscape: true, kind: 'table', totals: ['nama', 'adj', 'akhir'],
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 32 }, { header: 'Nama Perwakilan', key: 'names', width: 34 }, { header: 'Status Perwakilan', key: 'status', width: 18 },
      { header: 'Jumlah Nama', key: 'nama', width: 12, type: 'int', align: 'center' }, { header: 'Jumlah Penyesuaian', key: 'adj', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Akhir Tercatat', key: 'akhir', width: 14, type: 'int', align: 'center' },
      { header: 'Waktu Check-in', key: 'time', width: 18, type: 'datetime', align: 'center' }, { header: 'Petugas Registrasi', key: 'by', width: 22 }],
    rows: T.filter(att).map((t, i) => { const k = counts(t), a = att(t)!, ns = names(t); return { no: i + 1, company: t.company_name, names: ns.map(r => r.representative_name).join('\n'), status: ns.map(r => REP_LABEL[r.attendance_status]).join('\n'), nama: k.nama, adj: k.adj, akhir: k.akhir, time: new Date(a.checked_in_at), by: (a.checked_in_by && c.people.get(a.checked_in_by)) || '' } }) }
  if (id === 'rekap') return { id, title: 'Rekap Jumlah Perwakilan', sheet: 'Rekap Perwakilan', file: 'rekap-perwakilan', landscape: true, kind: 'table', totals: ['nama', 'hadir', 'absen', 'adj', 'akhir'],
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 36 }, { header: 'Jumlah Nama Perwakilan', key: 'nama', width: 14, type: 'int', align: 'center' }, { header: 'Perwakilan Hadir', key: 'hadir', width: 12, type: 'int', align: 'center' },
      { header: 'Perwakilan Tidak Hadir', key: 'absen', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Penyesuaian', key: 'adj', width: 14, type: 'int', align: 'center' }, { header: 'Jumlah Akhir Tercatat', key: 'akhir', width: 14, type: 'int', align: 'center' }, { header: 'Status Kehadiran Tenant', key: 'att', width: 18, align: 'center' }],
    rows: T.map((t, i) => { const k = counts(t); return { no: i + 1, company: t.company_name, nama: k.nama, hadir: k.hadir, absen: k.absen, adj: k.adj, akhir: k.akhir, att: att(t) ? 'Hadir' : 'Belum hadir' } }) }
  // riwayat: satu baris per tenant yang sudah check-in, berurutan menurut waktu check-in
  const rows = T.filter(att).map(t => ({ t, a: att(t)! })).sort((x, y) => x.a.checked_in_at.localeCompare(y.a.checked_in_at))
  return { id: 'riwayat', title: 'Riwayat Check-in', sheet: 'Riwayat Check-in', file: 'riwayat-checkin', landscape: true, kind: 'table',
    columns: [{ header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Perusahaan', key: 'company', width: 34 }, { header: 'Nama yang Hadir', key: 'nn', width: 34 },
      { header: 'Jumlah Hadir', key: 'nc', width: 12, type: 'int', align: 'center' }, { header: 'Waktu Check-in', key: 'time', width: 19, type: 'datetime', align: 'center' }],
    rows: rows.map(({ t, a }, i) => ({ no: i + 1, company: t.company_name, nn: names(t).filter(r => r.attendance_status === 'hadir').map(r => r.representative_name).join('\n'), nc: counts(t).akhir, time: new Date(a.checked_in_at) })) }
}
export type { ActivityLog }
