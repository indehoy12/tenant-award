// Logika pencocokan hasil scan yang MURNI (tanpa Firebase), sehingga bisa diuji di Node terhadap fungsi hash server yang asli.
// Lihat scan.ts untuk penjelasan alur dan alasannya.
import { parseScanInput } from '../../shared/codes'
import type { AttendanceOverview } from './types'

export type OvRow = AttendanceOverview & { token_hash?: string | null }
export type LocalScan = { kind: 'empty' | 'incomplete' | 'miss' } | { kind: 'hit'; row: OvRow }

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
/** SHA-256 heksadesimal (sama dengan `hashToken` di server). null bila browser tidak menyediakan Web Crypto (mis. bukan HTTPS). */
export async function sha256Hex(text: string): Promise<string | null> {
  const s = globalThis.crypto?.subtle
  if (!s) return null
  return hex(await s.digest('SHA-256', new TextEncoder().encode(text)))
}

// Indeks dibuat sekali per versi data, jadi pencocokan berikutnya O(1). Di-cache menurut IDENTITAS array: setiap snapshot Firestore menghasilkan
// array baru (data tidak dimutasi di tempat), sehingga indeks otomatis dibangun ulang saat data berubah.
const idx = new WeakMap<OvRow[], { byHash: Map<string, OvRow>; byCode: Map<string, OvRow> }>()
function indexOf(rows: OvRow[]) {
  let x = idx.get(rows)
  if (!x) {
    x = { byHash: new Map(), byCode: new Map() }
    for (const r of rows) { if (r.token_hash) x.byHash.set(r.token_hash, r); if (r.invitation_code) x.byCode.set(r.invitation_code, r) }
    idx.set(rows, x)
  }
  return x
}

/** Mencocokkan isi scan / input manual dengan data tenant yang sudah ada di browser. */
export async function matchScan(raw: string, rows: OvRow[] | null): Promise<LocalScan> {
  const p = parseScanInput(raw)
  if (p.kind === 'empty' || p.kind === 'incomplete') return { kind: p.kind }
  if (!rows) return { kind: 'miss' }
  const ix = indexOf(rows)
  if (p.kind === 'code') { const r = ix.byCode.get(p.code); return r ? { kind: 'hit', row: r } : { kind: 'miss' } }
  const h = await sha256Hex(p.token), r = h ? ix.byHash.get(h) : undefined
  return r ? { kind: 'hit', row: r } : { kind: 'miss' }
}
