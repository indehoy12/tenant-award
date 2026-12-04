import { useMemo } from 'react'
import { useCol } from './live'
import { callFn } from './api'

export interface SeatTable { id: string; number: number; label: string | null; category: string | null; capacity: number; host: string | null; x: number | null; y: number | null }
export interface SeatAsg { id: string; table_no: number; seat_no: number; kind: 'assigned' | 'reserved'; tenant_id: string | null; company_name: string | null; representative_id: string | null; label: string | null }

export const pad2 = (n: number) => String(n).padStart(2, '0')
export const seatId = (t: number, s: number) => `TABLE-${pad2(t)}-SEAT-${pad2(s)}`
export const seatFn = <T = { ok: boolean }>(body: Record<string, unknown>) => callFn<T>('seating', body)

/** "Meja 5 · Kursi 1, 2; Meja 6 · Kursi 3" */
export function seatText(list: SeatAsg[] | undefined) {
  if (!list?.length) return ''
  const by = new Map<number, number[]>(); list.forEach(a => by.set(a.table_no, [...(by.get(a.table_no) || []), a.seat_no]))
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([t, s]) => `Meja ${t} · Kursi ${s.sort((a, b) => a - b).join(', ')}`).join('; ')
}

/** Data seating langsung (realtime). Boleh dibaca semua staf. */
export function useSeating() {
  const t = useCol<SeatTable>('seating_tables'), a = useCol<SeatAsg>('seating_assignments')
  const loading = t.loading || a.loading, error = t.error || a.error
  return useMemo(() => {
    const tables = [...t.rows].sort((x, y) => x.number - y.number), by = new Map<number, Map<number, SeatAsg>>(), tenant = new Map<string, SeatAsg[]>()
    a.rows.forEach(s => { if (!by.has(s.table_no)) by.set(s.table_no, new Map()); by.get(s.table_no)!.set(s.seat_no, s); if (s.tenant_id) tenant.set(s.tenant_id, [...(tenant.get(s.tenant_id) || []), s]) })
    const seats = tables.reduce((n, x) => n + x.capacity, 0), reserved = a.rows.filter(s => s.kind === 'reserved').length, used = a.rows.length - reserved
    return { loading, error, tables, asg: a.rows, by, tenant, stats: { tables: tables.length, seats, used, reserved, free: Math.max(0, seats - used - reserved) } }
  }, [t.rows, a.rows, loading, error])
}

/** Posisi meja (persen terhadap kanvas). Meja tanpa posisi manual disusun rapi dalam grid di bawah panggung. */
export function layout(tables: SeatTable[]) {
  const n = tables.length, cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.5)))), rows = Math.max(1, Math.ceil(n / cols)), out = new Map<string, { x: number; y: number }>()
  tables.forEach((t, i) => out.set(t.id, t.x != null && t.y != null ? { x: t.x, y: t.y } : { x: ((i % cols) + 0.5) / cols * 92 + 4, y: 20 + ((Math.floor(i / cols) + 0.5) / rows) * 62 }))
  return out
}
