import { useCallback, useEffect, useRef, useState } from 'react'
import { callFn } from './api'
import type { Tone } from '../components/ui'
import { JERSEY_SIZES } from '../../shared/codes'

/** Modul Golf berdiri sendiri: data, check-in, riwayat, dan distribusinya terpisah dari Tenant Award. */
export const GOLF_EVENT = { name: 'IBEX 2026 Executive Golf Networking', date: 'Sabtu, 12 Desember 2026', venue: 'Semarang Royal Golf', reg: '05.30 WIB' }

export type Rsvp = 'ikut' | 'tidak'
export type DistStatus = 'belum' | 'diproses' | 'diterima' | 'manual' | 'gagal'
export type SendStatus = 'belum' | 'diproses' | 'diterima' | 'gagal'
export interface GolfGuest {
  id: string; slug?: string; name: string; company?: string; position?: string; wa?: string; email?: string; notes?: string; jersey?: string
  rsvp?: Rsvp | null; rsvp_at?: string; source?: 'form' | 'admin' | 'import'; created_at?: string
  checked_in_at: string | null; checked_in_by?: string | null; checked_in_via?: string | null
  dist_status?: DistStatus; dist_channel?: string; dist_at?: string; dist_by?: string; dist_error?: string | null
  email_status?: SendStatus; email_error?: string | null; wa_status?: SendStatus; wa_error?: string | null
}
export interface GolfLog {
  id: string; type: string; guest_id: string | null; guest_name: string; company?: string; via?: string; channel?: string; status?: string
  reason?: string; note?: string; error?: string; to?: string; by: string; at: string
}
export type GuestInput = Pick<GolfGuest, 'name' | 'company' | 'position' | 'wa' | 'email' | 'notes' | 'rsvp' | 'jersey'>
export const EMPTY_GUEST: GuestInput = { name: '', company: '', position: '', wa: '', email: '', notes: '', rsvp: null, jersey: '' }

/** Kunci tautan: nama tamu (slug), mis. /golf/budi-santoso. Tamu yang belum punya slug memakai id lama. */
export const guestKey = (g: { id: string; slug?: string }) => g.slug || g.id
export const guestLink = (g: { id: string; slug?: string }) => `${location.origin}/golf/${guestKey(g)}`
export const confirmLink = () => `${location.origin}/golf/konfirmasi`
/** Status per saluran. Data lama (sebelum ada pengiriman email) hanya punya dist_status dari Fonnte, jadi dibaca sebagai status WhatsApp. */
export const emailOf = (g: GolfGuest): SendStatus => g.email_status || 'belum'
export const waOf = (g: GolfGuest): SendStatus => g.wa_status || (g.dist_channel === 'fonnte' && g.dist_status && g.dist_status !== 'manual' ? g.dist_status : 'belum')
/** Status undangan gabungan: terkirim bila email ATAU WhatsApp diterima penyedia, atau sudah dibagikan manual. */
export const distOf = (g: GolfGuest): DistStatus => {
  const e = emailOf(g), w = waOf(g)
  if (e === 'diterima' || w === 'diterima') return 'diterima'
  if (g.dist_status === 'manual') return 'manual'
  if (e === 'diproses' || w === 'diproses') return 'diproses'
  if (e === 'gagal' || w === 'gagal') return 'gagal'
  return 'belum'
}

export const RSVP_LABEL: Record<string, string> = { ikut: 'Ikut', tidak: 'Tidak ikut' }
export const DIST_LABEL: Record<DistStatus, [Tone, string]> = {
  belum: ['gray', 'Belum dikirim'], diproses: ['blue', 'Sedang diproses'], diterima: ['green', 'Terkirim'], manual: ['indigo', 'Dibagikan manual'], gagal: ['red', 'Gagal'],
}
export const CHANNEL_LABEL: Record<string, string> = { email: 'Email', fonnte: 'WhatsApp (Fonnte)', wa: 'WhatsApp manual', link: 'Salin tautan', pdf: 'Unduh PDF' }
export const VIA_LABEL: Record<string, string> = { kamera: 'Kamera', usb: 'Scanner USB', manual: 'Manual', daftar: 'Daftar kehadiran' }
export const LOG_LABEL: Record<string, [Tone, string]> = {
  check_in: ['green', 'Check-in'], scan_ulang: ['amber', 'Scan ulang'], scan_tidak_valid: ['red', 'QR tidak valid'], batal_hadir: ['red', 'Batal hadir'],
  tamu_ditambah: ['blue', 'Tamu ditambah'], tamu_diubah: ['blue', 'Data diubah'], tamu_dihapus: ['gray', 'Tamu dihapus'],
  undangan_email: ['indigo', 'Kirim email'], undangan_wa: ['indigo', 'Kirim WhatsApp'], undangan_manual: ['indigo', 'Undangan manual'],
}
export const CHECKIN_TYPES = ['check_in', 'scan_ulang', 'scan_tidak_valid', 'batal_hadir']
export const DIST_TYPES = ['undangan_email', 'undangan_wa', 'undangan_manual']

/** Memuat daftar dari fungsi `golf`, diperbarui otomatis (tanpa kedip) agar beberapa petugas melihat data yang sama. */
function usePolled<T>(action: string, pick: (r: any) => T, params: Record<string, unknown> = {}, every = 15000) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState<string | null>(null), [loading, setLoading] = useState(true)
  const alive = useRef(true), pickRef = useRef(pick), body = JSON.stringify(params)
  pickRef.current = pick
  const reload = useCallback(async () => {
    try { const r = await callFn('golf', { action, ...JSON.parse(body) }); if (alive.current) { setData(pickRef.current(r)); setError(null) } }
    catch (e) { if (alive.current) setError((e as Error).message || 'Gagal memuat data.') }
    finally { if (alive.current) setLoading(false) }
  }, [action, body])
  useEffect(() => {
    alive.current = true; void reload()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void reload() }, every)
    return () => { alive.current = false; window.clearInterval(t) }
  }, [reload, every])
  return { data, error, loading, reload }
}
export const useGolfGuests = () => usePolled<GolfGuest[]>('list', r => r.guests)
export const useGolfLogs = (limit = 300, every = 15000) => usePolled<GolfLog[]>('history', r => r.logs, { limit }, every)

/** Rekap ukuran jersey (untuk pemesanan): hanya tamu yang tidak menyatakan "tidak ikut". `belum` = ikut/belum konfirmasi tetapi ukuran belum diisi. */
export const jerseyRecap = (list: GolfGuest[]) => {
  const act = list.filter(g => g.rsvp !== 'tidak'), by = Object.fromEntries(JERSEY_SIZES.map(s => [s, 0])) as Record<string, number>
  act.forEach(g => { if (g.jersey && g.jersey in by) by[g.jersey]++ })
  return { by, total: JERSEY_SIZES.reduce((n, s) => n + by[s], 0), belum: act.filter(g => !g.jersey).length }
}

export const golfStats = (list: GolfGuest[]) => {
  const ikut = list.filter(g => g.rsvp === 'ikut').length, tidak = list.filter(g => g.rsvp === 'tidak').length
  const hadir = list.filter(g => g.checked_in_at).length, aktif = list.filter(g => g.rsvp !== 'tidak').length
  const terkirim = list.filter(g => ['diterima', 'manual'].includes(distOf(g))).length
  return { total: list.length, ikut, tidak, belumKonfirmasi: list.length - ikut - tidak, hadir, aktif, belumHadir: list.filter(g => !g.checked_in_at && g.rsvp !== 'tidak').length, terkirim, belumKirim: list.length - terkirim, gagal: list.filter(g => distOf(g) === 'gagal').length }
}

export const waText = (g: GolfGuest) => `Dear ${g.name}, you are cordially invited to ${GOLF_EVENT.name} - ${GOLF_EVENT.date}, ${GOLF_EVENT.venue}. Your personal invitation & QR code: ${guestLink(g)}`
export const waUrl = (g: GolfGuest) => `https://wa.me/${g.wa || ''}?text=${encodeURIComponent(waText(g))}`
