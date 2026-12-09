export interface SeatRef { table: number; seat: number }
/** Satu baris per meja: ["Table 5 · Seat 1, 2", "Table 6 · Seat 3"]. Dipakai sama persis oleh PDF dan halaman web. */
export const seatLines = (l: SeatRef[] | null | undefined): string[] => {
  const tables = [...new Set((l || []).map(x => x.table))].sort((a, b) => a - b)
  return tables.map(t => `Table ${t} · Seat ${(l || []).filter(x => x.table === t).map(x => x.seat).sort((a, b) => a - b).join(', ')}`)
}
