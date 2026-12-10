// Fungsi murni yang dipakai bersama oleh frontend dan Netlify Functions.

/** Token QR: HMAC-SHA256 dalam base64url = 43 karakter. */
export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // tanpa 0/O/1/I/L agar mudah dibaca petugas
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/

export const isEmail = (v: string) => EMAIL_RE.test(v.trim())

/** Nomor HP Indonesia -> 628xxxxxxxxxx. Mengembalikan '' bila kosong. */
export function normalizePhone(n = ''): string {
  let d = String(n).replace(/\D/g, '')
  if (d.startsWith('620')) d = '62' + d.slice(3)
  return d.startsWith('0') ? '62' + d.slice(1) : d.startsWith('8') ? '62' + d : d
}
export const isPhone = (n: string) => /^628\d{8,11}$/.test(n)

/** Ukuran jersey Golf Networking (formulir konfirmasi, data tamu, laporan). */
export const JERSEY_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'] as const
export type JerseySize = (typeof JERSEY_SIZES)[number]
/** Merapikan isian bebas (mis. "xl", "2XL", "XXXL") menjadi salah satu ukuran baku; '' bila tidak dikenali. */
export function normalizeJersey(v: unknown): JerseySize | '' {
  const s = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const alias: Record<string, JerseySize> = { XXL: '2XL', XXXL: '3XL', XXXXL: '4XL', XXXXXL: '5XL' }
  const x = alias[s] || s
  return (JERSEY_SIZES as readonly string[]).includes(x) ? (x as JerseySize) : ''
}

export type ScanInput = { kind: 'token'; token: string } | { kind: 'code'; code: string } | { kind: 'empty' } | { kind: 'incomplete' }

/**
 * Menerjemahkan isi hasil scan / input manual:
 *  - token QR (43 karakter) atau tautan /undangan/<token>
 *  - kode undangan "TA-XXXX-XXXX" (boleh tanpa tanda hubung / tanpa "TA")
 */
export function parseScanInput(raw = ''): ScanInput {
  let s = String(raw).replace(/[\u0000-\u001f\u007f]/g, '').trim()
  if (!s) return { kind: 'empty' }
  const m = s.match(/\/undangan\/([A-Za-z0-9_-]+)/)
  if (m) s = m[1]
  s = s.replace(/[?#].*$/, '')
  if (TOKEN_RE.test(s)) return { kind: 'token', token: s }
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^TA(?=[A-Z0-9]{8}$)/, '')
  if (/^[A-Z0-9]{8}$/.test(c)) return { kind: 'code', code: `TA-${c.slice(0, 4)}-${c.slice(4)}` }
  return { kind: 'incomplete' }
}

export const REP_STATUS = ['terdaftar', 'hadir', 'tidak_hadir', 'digantikan'] as const
export type RepStatus = (typeof REP_STATUS)[number]
