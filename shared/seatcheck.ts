// Id dokumen penempatan + pemilihan tempat (fungsi murni). Dipakai browser (pratinjau import) dan server (pemeriksaan akhir), jadi aturannya selalu sama.
// Pengguna hanya mengenal NOMOR MEJA. Tiap orang tetap memakai satu "slot" internal (TABLE-05-SEAT-02) yang dipilih otomatis (slot kosong terkecil) dan tidak pernah ditampilkan.

export const pad = (n: number) => String(n).padStart(2, '0')
export const tid = (n: number) => `TABLE-${pad(n)}`
export const sid = (t: number, s: number) => `${tid(t)}-SEAT-${pad(s)}`
export interface Slot { table: number; seat: number }

/** Memilih `need` tempat kosong pada daftar meja (berurutan: meja pertama diisi dulu).
 *  caps    = nomor meja → kapasitas (orang)
 *  taken   = id slot yang sudah terisi di database (Map/Set)
 *  claimed = id slot yang sudah dipakai baris lain pada impor yang sama (diperbarui bila lolos)
 *  Mengembalikan { slots } bila cukup, atau { slots: [], error } bila meja belum ada / kapasitas tidak cukup. */
export function allocateSlots(tables: number[], need: number, caps: Map<number, number>, taken: { has(id: string): boolean }, claimed: Set<string>, held: { has(id: string): boolean } = new Set<string>()): { slots: Slot[]; error?: string } {
  const slots: Slot[] = []; let free = 0
  for (const t of tables) {
    const cap = caps.get(t)
    if (cap === undefined) return { slots: [], error: `Meja ${t} belum ada. Import data meja dulu.` }
    // Tempat cadangan dihitung kosong: boleh diisi tamu, tetapi dipakai paling akhir (setelah tempat yang benar-benar kosong).
    for (const useHeld of [false, true]) for (let s = 1; s <= cap; s++) {
      const id = sid(t, s); if (taken.has(id) || claimed.has(id) || held.has(id) !== useHeld) continue
      free++; if (slots.length < need) slots.push({ table: t, seat: s })
    }
  }
  if (slots.length < need) return { slots: [], error: tables.length === 1 ? `Meja ${tables[0]} penuh: butuh ${need} tempat, sisa ${free}.` : `Meja ${tables.join(', ')} tidak cukup: butuh ${need} tempat, sisa ${free}.` }
  slots.forEach(x => claimed.add(sid(x.table, x.seat)))
  return { slots }
}
