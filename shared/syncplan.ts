// Mode "samakan dengan file": file import dianggap data terbaru. Fungsi murni, dipakai browser (pratinjau) dan server (pelaksanaan), jadi hasilnya sama.
// Yang tidak berubah tidak disentuh (kode undangan & QR tetap). Tenant yang sudah check-in tidak pernah dihapus atau dipindahkan.
// Tenant yang undangannya sudah dikirim, atau yang dipilih untuk dipertahankan (keep), tidak pernah dihapus.
import { parseTableSpec } from './seatspec.ts'

export interface SyncRow { company: string; table?: string; reps?: string[] }
export interface SyncTenant { id: string; company_name: string }
export interface SyncSeat { id: string; table_no?: number; tenant_id?: string | null; kind?: string }
export interface SyncRep { id: string; tenant_id: string; representative_name: string; attendance_status: string }
export interface SyncInput {
  rows: SyncRow[]; tenants: SyncTenant[]; seats: SyncSeat[]; reps: SyncRep[]; checkedIn: Set<string>; keep: Set<string>
  hasTable: boolean                       // file punya kolom Meja
  reserve: [number, number][] | null      // [meja, jumlah cadangan]; null = file tanpa sheet Cadangan
}

const key = (s: string) => s.trim().toLowerCase()

/** Undangan sudah (atau sedang) terkirim lewat sistem. */
export const sentIds = (inv: { tenant_id: string; is_active?: boolean; email_status?: string; whatsapp_status?: string }[]) =>
  new Set(inv.filter(i => i.is_active && [i.email_status, i.whatsapp_status].some(v => v === 'diterima' || v === 'diproses')).map(i => i.tenant_id))

export function planSync(x: SyncInput) {
  const file = new Map<string, SyncRow>()
  for (const r of x.rows) { const k = key(String(r.company || '')); if (k && !file.has(k)) file.set(k, r) }
  const remove: SyncTenant[] = [], kept: SyncTenant[] = [], release: string[] = [], repDelete: SyncRep[] = []
  const repAdd: { tenant_id: string; name: string }[] = [], repCount = new Map<string, number>(), alive = new Set<string>()
  for (const t of x.tenants) {
    alive.add(t.id)
    const row = file.get(key(t.company_name)), mine = x.seats.filter(s => s.tenant_id === t.id)
    const reps = x.reps.filter(r => r.tenant_id === t.id && r.attendance_status !== 'digantikan')
    repCount.set(t.id, reps.length)
    if (x.checkedIn.has(t.id)) { if (!row) kept.push(t); continue }
    if (!row && x.keep.has(t.id)) { kept.push(t); continue }
    if (!row) { remove.push(t); release.push(...mine.map(s => s.id)); continue }
    // Perwakilan hanya disamakan bila kolomnya diisi (kosong = biarkan).
    let changed = false, count = reps.length
    const names = new Map((row.reps || []).map(n => n.trim()).filter(Boolean).map(n => [key(n), n.slice(0, 150)]))
    if (names.size) {
      const have = new Set(reps.map(r => key(r.representative_name)))
      for (const r of reps) if (!names.has(key(r.representative_name)) && r.attendance_status === 'terdaftar') { repDelete.push(r); count--; changed = true }
      for (const [k, name] of names) if (!have.has(k)) { repAdd.push({ tenant_id: t.id, name }); count++; changed = true }
      repCount.set(t.id, count)
    }
    const want = parseTableSpec(row.table)
    if (!x.hasTable || want.error || !mine.length) continue
    const moved = !want.tables.length || mine.some(s => !want.tables.includes(s.table_no!)) || mine.length !== Math.max(1, count)
    if (moved || changed) release.push(...mine.map(s => s.id))
  }
  // Sisa penempatan milik tenant yang sudah tidak ada.
  release.push(...x.seats.filter(s => s.kind === 'assigned' && (!s.tenant_id || !alive.has(s.tenant_id))).map(s => s.id))
  if (x.reserve) {
    const target = new Map(x.reserve), used = new Map<number, number>()
    for (const s of [...x.seats].filter(s => s.kind === 'reserved').sort((a, z) => a.id.localeCompare(z.id))) {
      const n = (used.get(s.table_no!) || 0) + 1; used.set(s.table_no!, n)
      if (n > (target.get(s.table_no!) || 0)) release.push(s.id)
    }
  }
  return { remove, kept, release, repAdd, repDelete, repCount }
}
