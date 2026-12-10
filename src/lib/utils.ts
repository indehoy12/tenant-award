export { normalizePhone as waNumber, isPhone as validWa, isEmail as validEmail } from '../../shared/codes'

const TZ = 'Asia/Jakarta'
const DT = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const DT_SEC = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const D = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const T = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

export const fmtDateTime = (v?: string | null, sec = false) => v ? (sec ? DT_SEC : DT).format(new Date(v)).replace(/\./g, ':').replace(' pukul', '') : '-'
export const fmtDate = (v?: string | null) => v ? D.format(new Date(v + 'T00:00:00Z')) : '-'
export const fmtTime = (v?: string | null) => v ? T.format(new Date(v)).replace('.', ':') : '-'
export const hhmm = (v?: string | null) => v ? v.slice(0, 5) : ''
export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
export const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('id-ID')
export const one = <T,>(x: T | T[] | null | undefined): T | null => Array.isArray(x) ? (x[0] ?? null) : (x ?? null)
export const slug = (s: string) => String(s || 'file').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file'

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

/** CSV UTF-8 dengan BOM agar langsung terbaca benar di Excel. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]) {
  const q = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return '\ufeff' + [headers, ...rows].map(r => r.map(q).join(',')).join('\r\n')
}

export const ACTIVITY_LABEL: Record<string, string> = {
  check_in: 'Check-in', perubahan: 'Perubahan data', penyesuaian_jumlah: 'Penyesuaian jumlah', scan_ulang: 'Scan ulang',
  tambah: 'Tambah nama', hapus: 'Hapus nama', ganti_nama: 'Ganti nama', ubah_status: 'Ubah status', digantikan: 'Digantikan',
}
export const REP_LABEL: Record<string, string> = { terdaftar: 'Terdaftar', hadir: 'Hadir', tidak_hadir: 'Tidak hadir', digantikan: 'Digantikan' }
export const ROLE_LABEL: Record<string, string> = { superadmin: 'Superadmin', admin: 'Admin', petugas: 'Petugas Registrasi' }
export const ACCESS_LABEL: Record<string, string> = { all: 'Tenant Award + Golf', tenant: 'Tenant Award', golf: 'Golf' }
/** Nama peran yang menyebut acaranya, mis. "Admin Golf" atau "Petugas Registrasi Tenant Award". */
export const roleTitle = (role: string, access?: string) => role === 'superadmin' || !access || access === 'all' ? ROLE_LABEL[role] || role : `${ROLE_LABEL[role] || role} ${ACCESS_LABEL[access]}`

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const DM = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, day: 'numeric', month: 'short' })
/** Waktu ringkas: jam bila hari ini, selain itu tanggal + jam. */
export const fmtShort = (v?: string | null) => {
  if (!v) return '-'
  const d = new Date(v)
  return DAY.format(d) === DAY.format(new Date()) ? fmtTime(v) : `${DM.format(d)}, ${fmtTime(v)}`
}

