// Id dokumen kursi + pemeriksaan kursi (fungsi murni). Dipakai browser (pratinjau import) dan server (pemeriksaan akhir), jadi aturannya selalu sama.
import type { SeatPos } from './seatspec.ts'

export const pad = (n: number) => String(n).padStart(2, '0')
export const tid = (n: number) => `TABLE-${pad(n)}`
export const sid = (t: number, s: number) => `${tid(t)}-SEAT-${pad(s)}`

/** Memeriksa daftar kursi yang akan diisi. Mengembalikan teks galat pertama, atau null bila semuanya boleh.
 *  tables  = nomor meja → kapasitas
 *  taken   = id kursi yang sudah terisi di database (self = tenant pemilik yang boleh dilewati)
 *  claimed = id kursi yang sudah dipakai baris lain pada impor yang sama (diperbarui bila lolos) */
export function seatProblem(seats: SeatPos[], tables: Map<number, number>, taken: Map<string, { tenant_id?: string | null; kind?: string }>, claimed: Set<string>, self?: string): string | null {
  const fresh: string[] = []
  for (const s of seats) {
    const cap = tables.get(s.table)
    if (cap === undefined) return `Meja ${s.table} belum ada. Import data meja dulu.`
    if (s.seat > cap) return `Meja ${s.table} hanya punya ${cap} kursi (kursi ${s.seat} tidak ada).`
    const id = sid(s.table, s.seat), t = taken.get(id)
    if (t && !(self && t.tenant_id === self)) return `Kursi Meja ${s.table} · ${s.seat} sudah terisi${t.kind === 'reserved' ? ' (cadangan)' : ''}.`
    if (claimed.has(id)) return `Kursi Meja ${s.table} · ${s.seat} dipakai baris lain di file ini.`
    fresh.push(id)
  }
  fresh.forEach(id => claimed.add(id))
  return null
}
