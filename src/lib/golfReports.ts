import type { Cell } from './reports'
import type { SheetReport, WorkbookCtx } from './excel'
import type { EventSettings } from './types'
import { emailOf, waOf, GOLF_EVENT, RSVP_LABEL, VIA_LABEL, type GolfGuest, type SendStatus } from './golf'

/** Laporan Golf: dua sheet saja, yaitu Check-in Kehadiran dan Data Tamu. Bentuknya sama dengan laporan Tenant Award (dipakai bersama pembuat XLSX). */
export type GolfReportId = 'kehadiran' | 'tamu'
export const GOLF_REPORTS: { id: GolfReportId; sheet: string; title: string; desc: string }[] = [
  { id: 'kehadiran', sheet: 'Check-in Kehadiran', title: 'Check-in Kehadiran Golf', desc: 'Status hadir / belum hadir setiap tamu, waktu check-in (WIB), cara check-in, dan petugas.' },
  { id: 'tamu', sheet: 'Data Tamu', title: 'Data Tamu Golf', desc: 'Seluruh tamu beserta kontak, konfirmasi kehadiran, dan status undangan (email / WhatsApp).' },
]

/** Identitas acara untuk kepala sheet Excel. */
export const GOLF_CTX = (generatedAt = new Date()): WorkbookCtx => ({
  generatedAt, noLogo: true, system: 'Sumber Rejeki Tech · Golf Networking Registration', fallbackTitle: GOLF_EVENT.name,
  event: { id: 'golf', event_name: GOLF_EVENT.name, description: null, event_date: '2026-12-12', start_time: '05:30:00', end_time: null, venue_name: GOLF_EVENT.venue, venue_address: null, google_maps_url: null, logo_url: null, banner_url: null, subtitle: null, programme: [] } as EventSettings,
})

const SEND: Record<SendStatus, string> = { belum: 'Belum dikirim', diproses: 'Sedang diproses', diterima: 'Diterima penyedia', gagal: 'Gagal' }
const sendText = (g: GolfGuest) => {
  const e = emailOf(g), w = waOf(g), parts = [`Email: ${SEND[e]}`, `WhatsApp: ${SEND[w]}`]
  if (g.dist_status === 'manual' && e !== 'diterima' && w !== 'diterima') parts.push('dibagikan manual')
  return parts.join('; ')
}
const byName = (a: GolfGuest, b: GolfGuest) => a.name.localeCompare(b.name, 'id')

export function buildGolfReport(id: GolfReportId, guests: GolfGuest[]): SheetReport {
  const meta = GOLF_REPORTS.find(r => r.id === id)!
  if (id === 'kehadiran') {
    // Hadir (urut waktu check-in) → belum hadir → tidak ikut
    const rank = (g: GolfGuest) => g.checked_in_at ? 0 : g.rsvp === 'tidak' ? 2 : 1
    const list = guests.slice().sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? String(a.checked_in_at).localeCompare(String(b.checked_in_at)) : byName(a, b)))
    return { title: meta.title, sheet: meta.sheet, landscape: true, kind: 'table', totals: undefined,
      columns: [
        { header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Tamu', key: 'name', width: 30 }, { header: 'Perusahaan / Instansi', key: 'company', width: 28 }, { header: 'Jabatan', key: 'position', width: 24 }, { header: 'Ukuran Jersey', key: 'jersey', width: 14, align: 'center' },
        { header: 'Status Kehadiran', key: 'status', width: 18, align: 'center' }, { header: 'Waktu Check-in (WIB)', key: 'at', width: 22, type: 'datetime' }, { header: 'Cara Check-in', key: 'via', width: 18, align: 'center' }, { header: 'Petugas', key: 'by', width: 22 },
      ],
      rows: list.map((g, i): Record<string, Cell> => ({ no: i + 1, name: g.name, company: g.company || '', position: g.position || '', jersey: g.jersey || '', status: g.checked_in_at ? 'Hadir' : g.rsvp === 'tidak' ? 'Tidak ikut' : 'Belum hadir',
        at: g.checked_in_at ? new Date(g.checked_in_at) : null, via: g.checked_in_via ? VIA_LABEL[g.checked_in_via] || g.checked_in_via : '', by: g.checked_in_by || '' })) }
  }
  return { title: meta.title, sheet: meta.sheet, landscape: true, kind: 'table',
    columns: [
      { header: 'No', key: 'no', width: 6, type: 'int', align: 'center' }, { header: 'Nama Tamu', key: 'name', width: 30 }, { header: 'Perusahaan / Instansi', key: 'company', width: 28 }, { header: 'Jabatan', key: 'position', width: 24 }, { header: 'Ukuran Jersey', key: 'jersey', width: 14, align: 'center' },
      { header: 'WhatsApp', key: 'wa', width: 18 }, { header: 'Email', key: 'email', width: 30 }, { header: 'Konfirmasi', key: 'rsvp', width: 18, align: 'center' }, { header: 'Status Undangan', key: 'inv', width: 42 }, { header: 'Catatan', key: 'notes', width: 30 },
    ],
    rows: guests.slice().sort(byName).map((g, i): Record<string, Cell> => ({ no: i + 1, name: g.name, company: g.company || '', position: g.position || '', jersey: g.jersey || '', wa: g.wa || '', email: g.email || '', rsvp: g.rsvp ? RSVP_LABEL[g.rsvp] : 'Belum konfirmasi', inv: sendText(g), notes: g.notes || '' })) }
}
