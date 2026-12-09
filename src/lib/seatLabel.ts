export interface SeatRef { table: number }
/** Satu baris per meja: ["Table 5", "Table 6"]. Dipakai sama persis oleh PDF dan halaman web. */
export const seatLines = (l: SeatRef[] | null | undefined): string[] =>
  [...new Set((l || []).map(x => x.table))].sort((a, b) => a - b).map(t => `Table ${t}`)
