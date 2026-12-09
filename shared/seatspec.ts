// Format teks kursi untuk import/ekspor: "Meja 3 · Kursi 1, 2, 3; Meja 4 · Kursi 1".
// Dipakai sama persis oleh browser (pratinjau) dan server (validasi ulang), sehingga hasilnya tidak bisa berbeda.
export interface SeatPos { table: number; seat: number }

/** Membaca teks kursi. Menerima pemisah ; atau baris baru antar-meja, dan "Meja 5 · Kursi 1,2", "Meja 5: 1-3", "M5-K2", "5/2". */
export function parseSeatSpec(raw: unknown): { seats: SeatPos[]; error?: string } {
  const text = String(raw ?? '').trim()
  if (!text) return { seats: [] }
  const seats: SeatPos[] = [], seen = new Set<string>()
  // Format ringkas laporan: "M5-K1, M5-K2, M6-K3" (dipisahkan koma)
  if (/^(\s*M\s*\d{1,3}\s*-\s*K\s*\d{1,2}\s*[,;|\n]?)+$/i.test(text)) {
    for (const m of text.matchAll(/M\s*(\d{1,3})\s*-\s*K\s*(\d{1,2})/gi)) {
      const table = +m[1], seat = +m[2], k = `${table}-${seat}`
      if (table < 1 || table > 200 || seat < 1 || seat > 30) return { seats: [], error: `Meja/kursi di luar batas: “${m[0]}”.` }
      if (seen.has(k)) return { seats: [], error: `Kursi Meja ${table} · ${seat} ditulis dua kali.` }
      seen.add(k); seats.push({ table, seat })
    }
    return { seats }
  }
  for (const part of text.split(/[;\n|]+/).map(s => s.trim()).filter(Boolean)) {
    const short = part.match(/^M\s*(\d{1,3})\s*[-/.]\s*K\s*(\d{1,2})$/i) || part.match(/^(\d{1,3})\s*\/\s*(\d{1,2})$/)
    let table: number, nums: string
    if (short) { table = +short[1]; nums = short[2] }
    else {
      const m = part.match(/^(?:meja|table|m)?\s*(\d{1,3})\s*(?:[·:\-–—,]\s*)?(?:kursi|seat|k)?\s*[:\-–—]?\s*([\d\s,\-–]+)$/i)
      if (!m) return { seats: [], error: `Format kursi tidak dikenali: “${part}”. Contoh: Meja 3 · Kursi 1, 2, 3` }
      table = +m[1]; nums = m[2]
    }
    for (const tok of nums.split(/[,\s]+/).filter(Boolean)) {
      const r = tok.match(/^(\d{1,2})(?:[-–](\d{1,2}))?$/)
      if (!r) return { seats: [], error: `Nomor kursi tidak valid: “${tok}” pada “${part}”.` }
      const a = +r[1], b = r[2] ? +r[2] : a
      if (a < 1 || b < a || b > 30) return { seats: [], error: `Nomor kursi harus 1–30 (“${tok}” pada “${part}”).` }
      for (let s = a; s <= b; s++) {
        const k = `${table}-${s}`; if (seen.has(k)) return { seats: [], error: `Kursi Meja ${table} · ${s} ditulis dua kali.` }
        seen.add(k); seats.push({ table, seat: s })
      }
    }
    if (table < 1 || table > 200) return { seats: [], error: `Nomor meja harus 1–200 (“${part}”).` }
  }
  return { seats }
}

/** Kebalikan parseSeatSpec: satu bagian per meja, urutan kursi dipertahankan. */
export function formatSeatSpec(list: SeatPos[]): string {
  const by = new Map<number, number[]>(); for (const x of list) by.set(x.table, [...(by.get(x.table) || []), x.seat])
  return [...by].map(([t, s]) => `Meja ${t} · Kursi ${s.join(', ')}`).join('; ')
}
