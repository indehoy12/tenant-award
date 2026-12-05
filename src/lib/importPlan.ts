// Logika pratinjau import (murni, tanpa React) untuk file meja dan file data tamu. Dipakai halaman import dan bisa diuji langsung dengan file XLSX.
import { norm, pick, type SheetData } from './sheet'
import type { SeatTable } from './seating'
import type { Tenant } from './types'
import { validEmail, validWa, waNumber } from './utils'
import { parseSeatSpec, type SeatPos } from '../../shared/seatspec'
import { seatProblem, sid } from '../../shared/seatcheck'

/* ----------------------------------------------------------------- Meja */
export const TABLE_ALIAS = {
  number: ['nomormeja', 'nomeja', 'nomor', 'meja', 'no', 'table', 'tableno', 'number'],
  label: ['label', 'namameja', 'nama', 'posisi', 'posisididenah'],
  category: ['kategori', 'kelompok', 'category'],
  capacity: ['kapasitas', 'jumlahkursi', 'kapasitaskursi', 'kursipermeja', 'capacity'],   // "Kursi" polos TIDAK dipakai: di sheet seating itu nomor kursi, bukan kapasitas
  host: ['host'],
  x: ['posisix', 'x', 'xpersen'],
  y: ['posisiy', 'y', 'ypersen'],
}
export const isTableHead = (cells: string[]) => cells.some(c => TABLE_ALIAS.number.includes(c)) && cells.some(c => TABLE_ALIAS.capacity.includes(c))
export type TableState = 'new' | 'update' | 'same' | 'error'
export interface TableRow { line: number; number: number; label: string; category: string; capacity: number; host: string; x: string; y: string; state: TableState; reason?: string }

export function planTables(sh: SheetData, tables: SeatTable[], used: Map<number, Map<number, unknown>>): TableRow[] {
  const have = new Map(tables.map(t => [t.number, t])), seen = new Set<number>(), out: TableRow[] = []
  sh.rows.forEach((x, i) => {
    if (!Object.values(x).some(v => String(v).trim())) return
    const raw = pick(x, TABLE_ALIAS.number), number = Number(String(raw).replace(/\D/g, '')), capacity = Number(pick(x, TABLE_ALIAS.capacity).replace(',', '.'))
    const r: TableRow = { line: sh.lines[i] ?? i + 2, number, label: pick(x, TABLE_ALIAS.label), category: pick(x, TABLE_ALIAS.category), capacity, host: pick(x, TABLE_ALIAS.host), x: pick(x, TABLE_ALIAS.x).replace(',', '.'), y: pick(x, TABLE_ALIAS.y).replace(',', '.'), state: 'new' }
    const xy = (v: string) => v === '' || (Number.isFinite(+v) && +v >= 0 && +v <= 100)
    if (!raw || !Number.isInteger(number) || number < 1 || number > 200) { r.state = 'error'; r.reason = 'Nomor meja harus 1–200' }
    else if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) { r.state = 'error'; r.reason = 'Kapasitas harus 1–30' }
    else if (!xy(r.x) || !xy(r.y)) { r.state = 'error'; r.reason = 'Posisi X/Y harus 0–100 atau kosong' }
    else if ((r.x === '') !== (r.y === '')) { r.state = 'error'; r.reason = 'Isi X dan Y bersamaan (atau kosongkan keduanya)' }
    else if (seen.has(number)) { r.state = 'error'; r.reason = 'Nomor meja ganda di file' }
    else {
      seen.add(number)
      const t = have.get(number), top = Math.max(0, ...(used.get(number)?.keys() || []))
      if (t) {
        if (capacity < top) { r.state = 'error'; r.reason = `Kursi ${top} masih terisi; kapasitas minimal ${top}` }
        else {
          const same = (t.label || '') === r.label && (t.category || '') === r.category && t.capacity === capacity && (t.host || '') === r.host && (t.x == null ? '' : String(t.x)) === r.x && (t.y == null ? '' : String(t.y)) === r.y
          r.state = same ? 'same' : 'update'; r.reason = same ? 'Tidak ada perubahan' : 'Perbarui meja'
        }
      } else r.reason = 'Meja baru'
    }
    out.push(r)
  })
  return out
}

/* ----------------------------------------------------------------- Tenant + kursi + cadangan */
export const TENANT_ALIAS: Record<string, string[]> = {
  company: ['namaperusahaan', 'namatenant', 'namaperusahaantenant', 'perusahaan', 'tenant', 'company', 'companyname'],
  contact: ['namakontak', 'kontak', 'namapenerima', 'penerima', 'namapic', 'pic', 'contactname', 'contact'],
  position: ['jabatan', 'posisi', 'position', 'title', 'jabatanpenerima'],
  email: ['email', 'emailperusahaan', 'emailaddress', 'surel'],
  wa: ['whatsapp', 'nowhatsapp', 'nomorwhatsapp', 'wa', 'nowa', 'nohp', 'nomorhp', 'hp', 'telepon', 'phone'],
  address: ['alamat', 'alamatperusahaan', 'address'],
  reps: ['perwakilan', 'namaperwakilan', 'daftarperwakilan', 'representatives'],
  notes: ['catatan', 'catataninternal', 'notes', 'keterangan'],
  seats: ['mejakursi', 'mejadankursi', 'kursi', 'seat', 'seats', 'seating', 'alokasikursi', 'posisikursi'],
}
export const isCompanyHead = (cells: string[]) => cells.some(c => TENANT_ALIAS.company.includes(c))
export const isReserveHead = (cells: string[]) => cells.includes('meja') && cells.includes('kursi')

export interface Parsed { line: number; company: string; contact: string; position: string; email: string; wa: string; address: string; notes: string; reps: string[]; seats: string; seatCount: number; state: 'valid' | 'update' | 'error' | 'duplicate'; reason?: string }
export interface Reserve { line: number; table: number; seat: number; state: 'valid' | 'skip' | 'error'; reason: string }
export interface SeatDoc { id: string; tenant_id?: string | null; kind?: string }

/** Membagi sheet hasil bacaan menjadi sheet tenant (punya kolom Nama Perusahaan) dan sheet cadangan (kolom Meja + Kursi). */
export function splitSheets(sheets: SheetData[]) {
  const tenant = sheets.find(x => x.headers.some(h => TENANT_ALIAS.company.includes(norm(h))))
  const reserve = sheets.filter(x => x !== tenant && x.headers.map(norm).includes('meja') && x.headers.map(norm).includes('kursi'))
  return { tenant, reserve }
}

export function planTenants(tsh: SheetData, rsh: SheetData[], ctx: { existing: Tenant[]; tables: SeatTable[]; seats: SeatDoc[] }): { rows: Parsed[]; resv: Reserve[] } {
  const get = (x: Record<string, string>, k: string) => pick(x, TENANT_ALIAS[k])
  const have = new Map(ctx.existing.filter(t => !t.deleted_at).map(t => [t.company_name.trim().toLowerCase(), t])), seen = new Set<string>()
  // Pemeriksaan kursi memakai aturan yang sama dengan server. Kursi sisa tenant yang sudah dihapus tetap dianggap terisi sampai dibersihkan.
  const tables = new Map(ctx.tables.map(t => [t.number, t.capacity])), taken = new Map<string, SeatDoc>(), claimed = new Set<string>()
  for (const a of ctx.seats) taken.set(a.id, a)
  const rows: Parsed[] = []
  tsh.rows.forEach((x, i) => {
    const company = get(x, 'company'); if (!company && !Object.values(x).some(v => String(v).trim())) return
    const sp = parseSeatSpec(get(x, 'seats'))
    const p: Parsed = { line: tsh.lines[i] ?? i + 2, company, contact: get(x, 'contact'), position: get(x, 'position'), email: get(x, 'email'), wa: waNumber(get(x, 'wa')), address: get(x, 'address'), notes: get(x, 'notes'), reps: get(x, 'reps').split(/[;\n|]/).map(s => s.trim()).filter(Boolean), seats: get(x, 'seats'), seatCount: sp.seats.length, state: 'valid' }
    if (!company) { p.state = 'error'; p.reason = 'Nama perusahaan kosong' }
    else if (p.email && !validEmail(p.email)) { p.state = 'error'; p.reason = 'Format email tidak valid' }
    else if (get(x, 'wa') && !validWa(p.wa)) { p.state = 'error'; p.reason = 'Nomor WhatsApp bukan nomor HP valid (08… atau 628…)' }
    else if (seen.has(company.toLowerCase())) { p.state = 'duplicate'; p.reason = 'Duplikat di dalam file' }
    else if (sp.error) { p.state = 'error'; p.reason = sp.error }
    else {
      const t = have.get(company.toLowerCase())
      seen.add(company.toLowerCase())
      if (t) {   // sudah ada di sistem: perbarui hanya bila file membawa kontak baru / berbeda (nilai kosong tidak menimpa) atau kursi yang belum dipegang
        const ch = [p.contact && p.contact !== (t.contact_name || '') && 'penerima', p.position && p.position !== (t.position || '') && 'jabatan', p.email && p.email !== (t.company_email || '') && 'email', p.wa && p.wa !== (t.whatsapp_number || '') && 'WhatsApp', p.address && p.address !== (t.company_address || '') && 'alamat'].filter(Boolean)
        const add: SeatPos[] = sp.seats.filter(q => taken.get(sid(q.table, q.seat))?.tenant_id !== t.id)
        const bad = add.length ? seatProblem(add, tables, taken, claimed) : null
        if (bad) { p.state = 'error'; p.reason = bad }
        else if (ch.length || add.length) { p.state = 'update'; p.reason = [ch.length && `Perbarui ${ch.join(', ')}`, add.length && `tambah ${add.length} kursi`].filter(Boolean).join(' + ') }
        else { p.state = 'duplicate'; p.reason = 'Sudah ada, tidak ada perubahan' }
      } else {
        const bad = sp.seats.length ? seatProblem(sp.seats, tables, taken, claimed) : null
        if (bad) { p.state = 'error'; p.reason = bad }
      }
    }
    rows.push(p)
  })
  // Sheet "Cadangan": satu kursi per baris (kolom Meja + Kursi). Diperiksa setelah kursi tamu, memakai daftar kursi terpakai yang sama.
  const resv: Reserve[] = []
  for (const sh of rsh) sh.rows.forEach((x, i) => {
    const meja = pick(x, ['meja', 'nomormeja', 'table']), kursi = pick(x, ['kursi', 'nomorkursi', 'seat']); if (!meja && !kursi) return
    const line = sh.lines[i] ?? i + 2, table = Number(meja.replace(/\D/g, '')), sp = parseSeatSpec(`Meja ${table} · Kursi ${kursi}`)
    if (!table || !kursi || sp.error) { resv.push({ line, table, seat: 0, state: 'error', reason: sp.error || 'Meja / kursi kosong' }); return }
    for (const q of sp.seats) {
      if (taken.get(sid(q.table, q.seat))?.kind === 'reserved') { resv.push({ line, table: q.table, seat: q.seat, state: 'skip', reason: 'Sudah kursi cadangan' }); continue }
      const bad = seatProblem([q], tables, taken, claimed)
      resv.push({ line, table: q.table, seat: q.seat, state: bad ? 'error' : 'valid', reason: bad || 'Siap (cadangan)' })
    }
  })
  return { rows, resv }
}
