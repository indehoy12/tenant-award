// Logika pratinjau import (murni, tanpa React) untuk file meja dan file data tamu (tenant → nomor meja). Dipakai halaman import dan bisa diuji langsung dengan file XLSX.
import { norm, pick, type SheetData } from './sheet'
import type { SeatTable } from './seating'
import type { Tenant } from './types'
import { validEmail, validWa, waNumber } from './utils'
import { parseTableSpec } from '../../shared/seatspec'
import { allocateSlots } from '../../shared/seatcheck'

/* ----------------------------------------------------------------- Meja */
export const TABLE_ALIAS = {
  number: ['nomormeja', 'nomeja', 'nomor', 'meja', 'no', 'table', 'tableno', 'number'],
  label: ['label', 'namameja', 'nama', 'posisi', 'posisididenah'],
  category: ['kategori', 'kelompok', 'category'],
  capacity: ['kapasitas', 'kapasitasorang', 'orangpermeja', 'jumlahorang', 'jumlahkursi', 'kapasitaskursi', 'kursipermeja', 'capacity'],   // "Kursi" polos TIDAK dipakai sebagai kapasitas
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
    else if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) { r.state = 'error'; r.reason = 'Kapasitas (orang) harus 1–30' }
    else if (!xy(r.x) || !xy(r.y)) { r.state = 'error'; r.reason = 'Posisi X/Y harus 0–100 atau kosong' }
    else if ((r.x === '') !== (r.y === '')) { r.state = 'error'; r.reason = 'Isi X dan Y bersamaan (atau kosongkan keduanya)' }
    else if (seen.has(number)) { r.state = 'error'; r.reason = 'Nomor meja ganda di file' }
    else {
      seen.add(number)
      const t = have.get(number), top = used.get(number)?.size || 0   // jumlah orang yang sudah ditempatkan di meja ini
      if (t) {
        if (capacity < top) { r.state = 'error'; r.reason = `Meja berisi ${top} orang; kapasitas minimal ${top}` }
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

/* ----------------------------------------------------------------- Tenant + meja + cadangan */
export const TENANT_ALIAS: Record<string, string[]> = {
  company: ['namaperusahaan', 'namatenant', 'namaperusahaantenant', 'perusahaan', 'tenant', 'company', 'companyname'],
  contact: ['namakontak', 'kontak', 'namapenerima', 'penerima', 'namapic', 'pic', 'contactname', 'contact'],
  position: ['jabatan', 'posisi', 'position', 'title', 'jabatanpenerima'],
  email: ['email', 'emailperusahaan', 'emailaddress', 'surel'],
  wa: ['whatsapp', 'nowhatsapp', 'nomorwhatsapp', 'wa', 'nowa', 'nohp', 'nomorhp', 'hp', 'telepon', 'phone'],
  address: ['alamat', 'alamatperusahaan', 'address'],
  reps: ['perwakilan', 'namaperwakilan', 'daftarperwakilan', 'representatives'],
  notes: ['catatan', 'catataninternal', 'notes', 'keterangan'],
  table: ['meja', 'nomormeja', 'nomeja', 'table', 'tables', 'alokasimeja', 'seating', 'mejakursi', 'mejadankursi'],   // dua terakhir: file/laporan lama; nomor kursinya diabaikan
}
const RESERVE_COUNT = ['jumlahcadangan', 'cadangan', 'jumlah', 'jumlahkursi', 'kursi']   // "kursi" = format lama (satu baris per kursi)
export const isCompanyHead = (cells: string[]) => cells.some(c => TENANT_ALIAS.company.includes(c))
export const isReserveHead = (cells: string[]) => cells.includes('meja') && cells.some(c => RESERVE_COUNT.includes(c))

export interface Parsed { line: number; company: string; contact: string; position: string; email: string; wa: string; address: string; notes: string; reps: string[]; table: string; placeCount: number; state: 'valid' | 'update' | 'error' | 'duplicate'; reason?: string }
export interface Reserve { line: number; table: number; count: number; state: 'valid' | 'skip' | 'error'; reason: string }
export interface SeatDoc { id: string; table_no?: number; tenant_id?: string | null; kind?: string }

/** Membagi sheet hasil bacaan menjadi sheet tenant (punya kolom Nama Perusahaan) dan sheet cadangan (kolom Meja + Jumlah Cadangan). */
export function splitSheets(sheets: SheetData[]) {
  const tenant = sheets.find(x => x.headers.some(h => TENANT_ALIAS.company.includes(norm(h))))
  const reserve = sheets.filter(x => x !== tenant && isReserveHead(x.headers.map(norm)))
  return { tenant, reserve }
}

export function planTenants(tsh: SheetData, rsh: SheetData[], ctx: { existing: Tenant[]; tables: SeatTable[]; seats: SeatDoc[]; repCount?: Map<string, number> }): { rows: Parsed[]; resv: Reserve[] } {
  const get = (x: Record<string, string>, k: string) => pick(x, TENANT_ALIAS[k])
  const have = new Map(ctx.existing.filter(t => !t.deleted_at).map(t => [t.company_name.trim().toLowerCase(), t])), seen = new Set<string>()
  // Pemeriksaan meja memakai aturan yang sama dengan server. Tempat sisa tenant yang sudah dihapus tetap dianggap terisi sampai dibersihkan.
  const caps = new Map(ctx.tables.map(t => [t.number, t.capacity])), taken = new Map<string, SeatDoc>(), claimed = new Set<string>(), seated = new Set<string>(), held = new Set<string>()
  for (const a of ctx.seats) { if (a.kind === 'reserved') held.add(a.id); else taken.set(a.id, a); if (a.tenant_id) seated.add(a.tenant_id) }
  const rows: Parsed[] = []
  tsh.rows.forEach((x, i) => {
    const company = get(x, 'company'); if (!company && !Object.values(x).some(v => String(v).trim())) return
    const sp = parseTableSpec(get(x, 'table'))
    const p: Parsed = { line: tsh.lines[i] ?? i + 2, company, contact: get(x, 'contact'), position: get(x, 'position'), email: get(x, 'email'), wa: waNumber(get(x, 'wa')), address: get(x, 'address'), notes: get(x, 'notes'), reps: get(x, 'reps').split(/[;\n|]/).map(s => s.trim()).filter(Boolean), table: get(x, 'table'), placeCount: 0, state: 'valid' }
    const skipped: string[] = []   // email/WA salah format dikosongkan, baris tetap diimport
    if (p.email && !validEmail(p.email)) { p.email = ''; skipped.push('email') }
    if (get(x, 'wa') && !validWa(p.wa)) { p.wa = ''; skipped.push('WhatsApp') }
    if (!company) { p.state = 'error'; p.reason = 'Nama perusahaan kosong' }
    else if (seen.has(company.toLowerCase())) { p.state = 'duplicate'; p.reason = 'Duplikat di dalam file' }
    else if (sp.error) { p.state = 'error'; p.reason = sp.error }
    else {
      const t = have.get(company.toLowerCase())
      seen.add(company.toLowerCase())
      if (t) {   // sudah ada di sistem: perbarui hanya bila file membawa kontak baru / berbeda (nilai kosong tidak menimpa) atau meja untuk tenant yang belum punya meja
        const ch = [p.contact && p.contact !== (t.contact_name || '') && 'penerima', p.position && p.position !== (t.position || '') && 'jabatan', p.email && p.email !== (t.company_email || '') && 'email', p.wa && p.wa !== (t.whatsapp_number || '') && 'WhatsApp', p.address && p.address !== (t.company_address || '') && 'alamat', p.notes && p.notes !== (t.notes || '') && 'catatan'].filter(Boolean)
        const wantSeat = sp.tables.length > 0 && !seated.has(t.id), need = Math.max(1, ctx.repCount?.get(t.id) ?? p.reps.length)
        const al = wantSeat ? allocateSlots(sp.tables, need, caps, taken, claimed, held) : null
        if (al?.error) { p.state = 'error'; p.reason = al.error }
        else if (ch.length || wantSeat) { p.state = 'update'; p.placeCount = wantSeat ? need : 0; p.reason = [ch.length && `Perbarui ${ch.join(', ')}`, wantSeat && `tempatkan di Meja ${sp.tables.join(', ')}`].filter(Boolean).join(' + ') }
        else { p.state = 'duplicate'; p.reason = sp.tables.length ? 'Sudah ada dan sudah punya meja' : 'Sudah ada, tidak ada perubahan' }
      } else if (sp.tables.length) {
        const need = Math.max(1, p.reps.length), al = allocateSlots(sp.tables, need, caps, taken, claimed, held)
        if (al.error) { p.state = 'error'; p.reason = al.error } else p.placeCount = need
      }
    }
    if (skipped.length) p.reason = [p.reason, `${skipped.join(' & ')} tidak valid, dikosongkan`].filter(Boolean).join(' · ')
    rows.push(p)
  })
  // Sheet "Cadangan": satu baris per meja (kolom Meja + Jumlah Cadangan). Jumlah = target cadangan di meja itu; yang sudah ada tidak ditambah dua kali.
  const resv: Reserve[] = [], byTable = new Map<number, { line: number; n: number }>()
  for (const sh of rsh) sh.rows.forEach((x, i) => {
    const meja = pick(x, ['meja', 'nomormeja', 'table']), jml = pick(x, ['jumlahcadangan', 'cadangan', 'jumlah', 'jumlahkursi']), lama = pick(x, ['kursi', 'nomorkursi', 'seat']); if (!meja && !jml && !lama) return   // 'lama' = format lama: nomor kursi diabaikan, tiap baris = 1 tempat
    const line = sh.lines[i] ?? i + 2, table = Number(meja.replace(/\D/g, '')), n = jml ? Number(jml.replace(',', '.')) : 1
    if (!Number.isInteger(table) || table < 1 || table > 200) { resv.push({ line, table: table || 0, count: 0, state: 'error', reason: 'Nomor meja harus 1–200' }); return }
    if (!Number.isInteger(n) || n < 1 || n > 30) { resv.push({ line, table, count: 0, state: 'error', reason: 'Jumlah cadangan harus 1–30' }); return }
    const prev = byTable.get(table); byTable.set(table, { line: prev?.line ?? line, n: (prev?.n || 0) + n })
  })
  for (const [table, { line, n }] of byTable) {
    const had = ctx.seats.filter(a => a.kind === 'reserved' && a.table_no === table).length, add = n - had
    if (add <= 0) { resv.push({ line, table, count: n, state: 'skip', reason: `Sudah ada ${had} cadangan` }); continue }
    const al = allocateSlots([table], add, caps, { has: (id: string) => taken.has(id) || held.has(id) }, claimed)
    resv.push({ line, table, count: n, state: al.error ? 'error' : 'valid', reason: al.error || `Siap (+${add} cadangan)` })
  }
  return { rows, resv }
}
