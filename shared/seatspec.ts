// Format teks meja untuk import/ekspor: "Meja 3" atau "Meja 3; Meja 4" (satu tenant boleh di beberapa meja).
// Dipakai sama persis oleh browser (pratinjau) dan server (validasi ulang), sehingga hasilnya tidak bisa berbeda.
// Format lama ("Meja 3 · Kursi 1, 2", "M3-K1") tetap terbaca: nomor kursinya diabaikan, yang dipakai nomor mejanya.

/** Membaca teks meja menjadi daftar nomor meja unik (urutan dipertahankan). Contoh valid: "5", "Meja 5", "Meja 5; Meja 6", "Meja 5, 6". */
export function parseTableSpec(raw: unknown): { tables: number[]; error?: string } {
  const text = String(raw ?? '').trim()
  if (!text) return { tables: [] }
  const tables: number[] = []
  for (const part of text.split(/[;\n|]+/).map(s => s.trim()).filter(Boolean)) {
    // buang bagian kursi dari format lama: "Meja 3 · Kursi 1, 2" → "Meja 3", "M5-K1, M5-K2" → "M5, M5"
    const cleaned = part.replace(/\s*-\s*K\s*\d+/gi, '').replace(/\s*[·,:\-–—]?\s*(?:kursi|seat)\b.*$/i, '').trim()
    if (!/^(?:(?:meja|table|m)\s*)?\d{1,3}(?:\s*(?:,|&|dan)\s*(?:(?:meja|table|m)\s*)?\d{1,3})*\s*[·:\-–—]?$/i.test(cleaned))
      return { tables: [], error: `Format meja tidak dikenali: “${part}”. Contoh: Meja 3` }
    for (const m of cleaned.matchAll(/\d{1,3}/g)) {
      const n = +m[0]
      if (n < 1 || n > 200) return { tables: [], error: `Nomor meja harus 1–200 (“${part}”).` }
      if (!tables.includes(n)) tables.push(n)
    }
  }
  return { tables }
}

/** Kebalikan parseTableSpec: "Meja 3" atau "Meja 3, 4". */
export function formatTableSpec(list: number[]): string {
  const t = [...new Set(list)].sort((a, b) => a - b)
  return t.length ? `Meja ${t.join(', ')}` : ''
}
