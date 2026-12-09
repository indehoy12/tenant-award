// Denah EO (Award Night IBEX 2026), mengikuti sheet "Denah Meja": panggung di KANAN, FOH di KIRI, karpet merah di tengah.
// 7 kolom meja (kolom 1 = terdekat panggung) × 4 baris (2 blok atas, karpet merah, 2 blok bawah). Satuan: persen kanvas.
export const DENAH_ASPECT = 2.05   // lebar : tinggi kanvas

/** Lebar sheet EO (satuan lebar kolom): FOH 12 + 7 kolom × 27 + Band/Panggung 16 = 217. Tinggi baris (pt): 112, 112, 22 (karpet), 112, 112 = 470. */
const W = 217, FOH = 12 / W * 100, COL = 27 / W * 100, STAGE_X = (12 + 7 * 27) / W * 100
const HEAD = 6                                       // pita judul kolom di atas
const ROW_TOP = [0, 112, 224, 246, 358, 470].map(v => v / 470)   // batas baris (pecahan tinggi): atas1 | atas2 | karpet | bawah1 | bawah2 | akhir
const yOf = (frac: number) => HEAD + (100 - HEAD) * frac

/** Meja → (kolom 1..7, baris 0..3). Baris 0 = atas sisi dinding, 1 = atas tepi karpet, 2 = bawah tepi karpet, 3 = bawah baris belakang. */
export const DENAH_SLOT: Record<number, { col: number; row: 0 | 1 | 2 | 3 }> = {
  3: { col: 1, row: 0 }, 7: { col: 2, row: 0 }, 11: { col: 3, row: 0 }, 15: { col: 4, row: 0 }, 19: { col: 5, row: 0 }, 22: { col: 6, row: 0 }, 24: { col: 7, row: 0 },
  1: { col: 1, row: 1 }, 5: { col: 2, row: 1 }, 9: { col: 3, row: 1 }, 13: { col: 4, row: 1 }, 17: { col: 5, row: 1 }, 21: { col: 6, row: 1 }, 23: { col: 7, row: 1 },
  2: { col: 1, row: 2 }, 6: { col: 2, row: 2 }, 10: { col: 3, row: 2 }, 14: { col: 4, row: 2 }, 18: { col: 5, row: 2 }, 25: { col: 7, row: 2 },
  4: { col: 1, row: 3 }, 8: { col: 2, row: 3 }, 12: { col: 3, row: 3 }, 16: { col: 4, row: 3 }, 20: { col: 5, row: 3 }, 26: { col: 7, row: 3 },
}
const colX = (col: number) => FOH + (7 - col) * COL + COL / 2
const rowY = (row: number) => { const a = [0, 1, 3, 4][row], b = [1, 2, 4, 5][row]; return yOf((ROW_TOP[a] + ROW_TOP[b]) / 2) }   // baris 0,1 = atas; 2,3 = bawah (karpet ada di antaranya)

const r1 = (n: number) => Math.round(n * 10) / 10
/** Posisi bawaan meja bernomor 1–26 sesuai denah EO; null bila nomor di luar denah (diposisikan manual lewat X/Y). */
export function denahPos(n: number): { x: number; y: number } | null {
  const s = DENAH_SLOT[n]; return s ? { x: r1(colX(s.col)), y: r1(rowY(s.row)) } : null
}

/** Elemen dekor kanvas (persen): panggung, band, FOH, karpet merah horizontal & vertikal, dan label kolom. */
export const DENAH_DECOR = {
  head: HEAD,
  foh: { x: 0.4, y: HEAD, w: FOH - 0.8, h: yOf(ROW_TOP[2]) - HEAD },
  stage: { x: STAGE_X + 0.4, y: HEAD + 11, w: 100 - STAGE_X - 0.8, h: 100 - HEAD - 11 },
  band: { x: STAGE_X + 0.4, y: HEAD, w: 100 - STAGE_X - 0.8, h: 10 },
  carpetH: { x: FOH, y: yOf(ROW_TOP[2]) + 0.4, w: STAGE_X - FOH, h: yOf(ROW_TOP[3]) - yOf(ROW_TOP[2]) - 0.8 },
  carpetV: { x: FOH + COL + 0.8, y: yOf(ROW_TOP[3]) + 0.4, w: COL - 1.6, h: 100 - yOf(ROW_TOP[3]) - 0.8 },
  cols: Array.from({ length: 7 }, (_, i) => ({ col: i + 1, x: colX(i + 1) })),
}

export type TableGroup = 'vip' | 'industri' | 'komersial' | 'lain'
/** Kelompok warna meja dari kategorinya, seperti legenda sheet EO: ungu = VIP/Direksi/Forkopimda/Juri, hijau toska = Industri & BPSP, biru = Komersial & Gedung Pengelola. */
export function tableGroup(category: string | null | undefined): TableGroup {
  const c = String(category || '').toLowerCase()
  if (/komersial|gedung|pengelola/.test(c)) return 'komersial'
  if (/vip|direksi|forkopimda|juri|bod/.test(c)) return 'vip'
  if (/industri|bpsp/.test(c)) return 'industri'
  return 'lain'
}
