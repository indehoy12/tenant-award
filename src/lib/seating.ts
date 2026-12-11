import { useMemo } from 'react'
import { useCol } from './live'
import { callFn } from './api'
import { denahPos } from '../../shared/denah'
import type { AttendanceOverview, Representative } from './types'

export interface SeatTable { id: string; number: number; label: string | null; category: string | null; capacity: number; host: string | null; x: number | null; y: number | null }
export interface SeatAsg { id: string; table_no: number; seat_no: number; kind: 'assigned' | 'reserved'; tenant_id: string | null; company_name: string | null; representative_id: string | null; label: string | null }

export const seatFn = <T = { ok: boolean }>(body: Record<string, unknown>) => callFn<T>('seating', body)

/** "Meja 5" atau "Meja 5, 6" (nomor kursi internal tidak pernah ditampilkan). */
export function seatText(list: SeatAsg[] | undefined) {
  if (!list?.length) return ''
  return `Meja ${[...new Set(list.map(a => a.table_no))].sort((a, b) => a - b).join(', ')}`
}

/** Data seating langsung (realtime). Boleh dibaca semua staf.
 *  - Kursi "yatim" (tenant-nya sudah tidak ada / sudah dihapus) TIDAK dihitung dan tidak digambar di denah; daftarnya ada di `orphans`
 *    supaya admin bisa membersihkannya. Ini yang dulu membuat meja tampak terisi padahal data tenant kosong.
 *  - Nama pada kursi mengikuti nama perwakilan terkini (ganti nama saat check-in langsung tampil di denah). */
export function useSeating() {
  const t = useCol<SeatTable>('seating_tables'), a = useCol<SeatAsg>('seating_assignments'), ov = useCol<AttendanceOverview>('overview'), rp = useCol<Representative>('representatives')
  const loading = t.loading || a.loading, error = t.error || a.error
  return useMemo(() => {
    const tables = [...t.rows].sort((x, y) => x.number - y.number), by = new Map<number, Map<number, SeatAsg>>(), tenant = new Map<string, SeatAsg[]>()
    const alive = ov.loading || ov.error ? null : new Set(ov.rows.map(r => r.tenant_id))   // belum termuat: jangan menyembunyikan apa pun
    const names = rp.loading || rp.error ? null : new Map(rp.rows.map(r => [r.id, r.representative_name]))
    const asg: SeatAsg[] = [], orphans: SeatAsg[] = []
    for (const s0 of a.rows) {
      if (alive && s0.kind === 'assigned' && (!s0.tenant_id || !alive.has(s0.tenant_id))) { orphans.push(s0); continue }
      asg.push(names && s0.representative_id ? { ...s0, label: names.get(s0.representative_id) ?? null } : s0)
    }
    asg.forEach(s => { if (s.kind === 'reserved') return   // cadangan = belum ada orangnya, tidak dihitung terisi
      if (!by.has(s.table_no)) by.set(s.table_no, new Map()); by.get(s.table_no)!.set(s.seat_no, s); if (s.tenant_id) tenant.set(s.tenant_id, [...(tenant.get(s.tenant_id) || []), s]) })
    const seats = tables.reduce((n, x) => n + x.capacity, 0), reserved = asg.filter(s => s.kind === 'reserved').length, used = asg.length - reserved
    return { loading, error, tables, asg, by, tenant, orphans, stats: { tables: tables.length, seats, used, reserved, free: Math.max(0, seats - used) } }
  }, [t.rows, a.rows, ov.rows, ov.loading, ov.error, rp.rows, rp.loading, rp.error, loading, error])
}

/** Posisi meja (persen terhadap kanvas denah). Memakai X/Y yang tersimpan; bila kosong, meja 1–26 otomatis mengikuti denah EO.
 *  Meja lain tanpa posisi dikembalikan di `unplaced` (ditampilkan di bawah denah dan tetap bisa diklik). */
export function layout(tables: SeatTable[]) {
  const pos = new Map<string, { x: number; y: number }>(), unplaced: SeatTable[] = []
  for (const t of tables) {
    const p = t.x != null && t.y != null ? { x: t.x, y: t.y } : denahPos(t.number)
    if (p) pos.set(t.id, p); else unplaced.push(t)
  }
  return { pos, unplaced }
}
