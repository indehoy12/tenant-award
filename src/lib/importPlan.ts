// Logika pratinjau import (murni, tanpa React) untuk file data tamu. Dipakai halaman import dan bisa diuji langsung dengan file XLSX.
import { norm, pick, type SheetData } from './sheet'
import type { Tenant } from './types'
import { validEmail, validWa, waNumber } from './utils'

/* ----------------------------------------------------------------- Tenant */
export const TENANT_ALIAS: Record<string, string[]> = {
  company: ['namaperusahaan', 'namatenant', 'namaperusahaantenant', 'perusahaan', 'instansiperusahaan', 'tenant', 'company', 'companyname'],
  contact: ['tamu', 'namakontak', 'kontak', 'namapenerima', 'penerima', 'namapic', 'pic', 'contactname', 'contact'],
  category: ['kategori', 'category', 'kelompok', 'jeniskategori'],
  position: ['jabatan', 'posisi', 'position', 'title', 'jabatanpenerima'],
  email: ['email', 'emailperusahaan', 'emailaddress', 'surel'],
  wa: ['whatsapp', 'nowhatsapp', 'nomorwhatsapp', 'wa', 'nowa', 'nohp', 'nomorhp', 'hp', 'telepon', 'phone'],
  address: ['alamat', 'alamatperusahaan', 'address'],
  reps: ['perwakilan', 'namaperwakilan', 'daftarperwakilan', 'representatives'],
  notes: ['catatan', 'catataninternal', 'notes', 'keterangan'],
}
export const isCompanyHead = (cells: string[]) => cells.some(c => TENANT_ALIAS.company.includes(c))

export interface Parsed { line: number; company: string; contact: string; position: string; category: string; email: string; wa: string; address: string; notes: string; reps: string[]; state: 'valid' | 'update' | 'error' | 'duplicate'; reason?: string }

/** Memilih sheet tenant (yang punya kolom Nama Perusahaan). */
export function splitSheets(sheets: SheetData[]) {
  return { tenant: sheets.find(x => x.headers.some(h => TENANT_ALIAS.company.includes(norm(h)))) }
}

export function planTenants(tsh: SheetData, ctx: { existing: Tenant[] }): { rows: Parsed[] } {
  const get = (x: Record<string, string>, k: string) => pick(x, TENANT_ALIAS[k])
  const have = new Map(ctx.existing.filter(t => !t.deleted_at).map(t => [t.company_name.trim().toLowerCase(), t])), seen = new Set<string>()
  const rows: Parsed[] = []
  tsh.rows.forEach((x, i) => {
    const company = get(x, 'company'); if (!company && !Object.values(x).some(v => String(v).trim())) return
    const p: Parsed = { line: tsh.lines[i] ?? i + 2, company, contact: get(x, 'contact'), position: get(x, 'position').startsWith('Perwakilan tenant') ? '' : get(x, 'position'), category: get(x, 'category'), email: get(x, 'email'), wa: waNumber(get(x, 'wa')), address: get(x, 'address'), notes: get(x, 'notes'), reps: (get(x, 'reps') || get(x, 'contact')).split(/[;\n|]/).map(s => s.trim()).filter(Boolean), state: 'valid' }
    if (!company) { p.state = 'error'; p.reason = 'Nama perusahaan kosong' }
    else if (p.email && !validEmail(p.email)) { p.state = 'error'; p.reason = 'Format email tidak valid' }
    else if (get(x, 'wa') && !validWa(p.wa)) { p.state = 'error'; p.reason = 'Nomor WhatsApp bukan nomor HP valid (08… atau 628…)' }
    else if (seen.has(company.toLowerCase())) { p.state = 'duplicate'; p.reason = 'Duplikat di dalam file' }
    else {
      const t = have.get(company.toLowerCase())
      seen.add(company.toLowerCase())
      if (t) {   // sudah ada di sistem: perbarui hanya bila file membawa kontak baru / berbeda (nilai kosong tidak menimpa) 
        const ch = [p.contact && p.contact !== (t.contact_name || '') && 'penerima', p.position && p.position !== (t.position || '') && 'jabatan', p.category && p.category !== (t.category || '') && 'kategori', p.email && p.email !== (t.company_email || '') && 'email', p.wa && p.wa !== (t.whatsapp_number || '') && 'WhatsApp', p.address && p.address !== (t.company_address || '') && 'alamat'].filter(Boolean)
        if (ch.length) { p.state = 'update'; p.reason = `Perbarui ${ch.join(', ')}` }
        else { p.state = 'duplicate'; p.reason = 'Sudah ada, tidak ada perubahan' }
      }
    }
    rows.push(p)
  })
  return { rows }
}
