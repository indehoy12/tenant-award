// Pembaca XLSX/CSV bersama untuk halaman import (tenant & meja). Mencari baris judul otomatis di tiap sheet.
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
export const cellStr = (v: unknown): string => {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') { const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] }; return o.richText ? o.richText.map(r => r.text).join('') : String(o.text ?? o.result ?? '') }
  return String(v)
}
export interface SheetData { name: string; headers: string[]; rows: Record<string, string>[]; lines: number[] }
export const MAX_BYTES = 2 * 1024 * 1024

/** Membaca semua sheet yang punya baris judul. `isHead(cells)` menerima isi (ternormalisasi) satu baris dan menjawab apakah itu baris judul.
 *  Baris "TOTAL"/"JUMLAH" dan baris kosong dilewati. CSV dianggap satu sheet bernama "csv". */
export async function readSheets(f: File, isHead: (cells: string[]) => boolean): Promise<SheetData[]> {
  if (f.size > MAX_BYTES) throw new Error('Ukuran file maksimal 2 MB.')
  const ext = f.name.split('.').pop()?.toLowerCase()
  if (ext === 'csv') {
    const Papa = (await import('papaparse')).default
    const r = Papa.parse<Record<string, string>>(await f.text(), { header: true, skipEmptyLines: 'greedy' })
    return [{ name: 'csv', headers: r.meta.fields || [], rows: r.data, lines: r.data.map((_, i) => i + 2) }]
  }
  if (ext !== 'xlsx') throw new Error('Jenis file tidak didukung. Gunakan .xlsx atau .csv.')
  const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook()
  try { await wb.xlsx.load(await f.arrayBuffer()) } catch { throw new Error('File XLSX tidak bisa dibaca. Pastikan file tidak rusak dan bukan .xls lama.') }
  if (!wb.worksheets.length) throw new Error('File tidak berisi lembar kerja.')
  const out: SheetData[] = []
  for (const ws of wb.worksheets) {
    let hr = 0
    for (let n = 1; n <= Math.min(ws.rowCount, 20) && !hr; n++) { const cells: string[] = []; ws.getRow(n).eachCell({ includeEmpty: false }, c => { cells.push(norm(cellStr(c.value))) }); if (cells.length && isHead(cells)) hr = n }
    if (!hr) continue
    const heads: string[] = []; ws.getRow(hr).eachCell({ includeEmpty: true }, (c, i) => { heads[i] = cellStr(c.value).trim() })
    const rows: Record<string, string>[] = [], lines: number[] = []
    ws.eachRow((row, n) => {
      if (n <= hr) return
      const o: Record<string, string> = {}; heads.forEach((h, i) => { if (h) o[h] = cellStr(row.getCell(i).value).trim() })
      const first = Object.values(o).find(v => v)?.toUpperCase() || ''
      if (/^(TOTAL|JUMLAH)$/.test(first)) return
      rows.push(o); lines.push(n)
    })
    out.push({ name: ws.name, headers: heads.filter(Boolean), rows, lines })
  }
  return out
}

/** Nilai kolom menurut daftar nama alias (dibandingkan setelah dinormalisasi). */
export const pick = (row: Record<string, string>, aliases: string[]): string => {
  const h = Object.keys(row).find(c => aliases.includes(norm(c))); return h ? String(row[h] ?? '').trim() : ''
}
