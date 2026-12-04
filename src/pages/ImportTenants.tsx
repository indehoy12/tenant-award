import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { callFn } from '../lib/api'
import { useCol } from '../lib/live'
import type { Tenant } from '../lib/types'
import { downloadBlob, toCsv, validEmail, validWa, waNumber } from '../lib/utils'
import { Alert, Badge, PageHeader, Section, useUI } from '../components/ui'

const HEAD = ['Nama Perusahaan', 'Nama Kontak', 'Email', 'WhatsApp', 'Alamat', 'Perwakilan', 'Catatan']
const SAMPLE = ['PT Contoh Sejahtera', 'Budi Santoso', 'info@contoh.co.id', '081234567890', 'Jl. Merdeka No. 1, Jakarta', 'Andi; Citra', 'Tenant contoh']
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const ALIAS: Record<string, string[]> = {
  company: ['namaperusahaan', 'namatenant', 'namaperusahaantenant', 'perusahaan', 'tenant', 'company', 'companyname'],
  contact: ['namakontak', 'kontak', 'namapenerima', 'penerima', 'namapic', 'pic', 'contactname', 'contact'],
  email: ['email', 'emailperusahaan', 'emailaddress', 'surel'],
  wa: ['whatsapp', 'nowhatsapp', 'nomorwhatsapp', 'wa', 'nowa', 'nohp', 'nomorhp', 'hp', 'telepon', 'phone'],
  address: ['alamat', 'alamatperusahaan', 'address'],
  reps: ['perwakilan', 'namaperwakilan', 'daftarperwakilan', 'representatives'],
  notes: ['catatan', 'catataninternal', 'notes', 'keterangan'],
}
const MAX_BYTES = 2 * 1024 * 1024, MAX_ROWS = 1000

interface Parsed { line: number; company: string; contact: string; email: string; wa: string; address: string; notes: string; reps: string[]; state: 'valid' | 'error' | 'duplicate'; reason?: string }

const cellStr = (v: unknown): string => {
  if (v == null) return ''
  if (typeof v === 'object') { const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] }; return o.richText ? o.richText.map(r => r.text).join('') : String(o.text ?? o.result ?? '') }
  return String(v)
}

async function readFile(f: File): Promise<Record<string, string>[]> {
  if (f.size > MAX_BYTES) throw new Error('Ukuran file maksimal 2 MB.')
  const ext = f.name.split('.').pop()?.toLowerCase()
  if (ext === 'csv') {
    const Papa = (await import('papaparse')).default
    const r = Papa.parse<Record<string, string>>(await f.text(), { header: true, skipEmptyLines: 'greedy' })
    return r.data
  }
  if (ext === 'xlsx') {
    const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await f.arrayBuffer())
    const ws = wb.worksheets[0]; if (!ws) throw new Error('File tidak berisi lembar kerja.')
    const heads: string[] = []; ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { heads[i] = cellStr(c.value).trim() })
    const out: Record<string, string>[] = []
    ws.eachRow((row, n) => { if (n === 1) return; const o: Record<string, string> = {}; heads.forEach((h, i) => { if (h) o[h] = cellStr(row.getCell(i).value).trim() }); out.push(o) })
    return out
  }
  throw new Error('Jenis file tidak didukung. Gunakan .xlsx atau .csv.')
}

export default function ImportTenants() {
  const ui = useUI(), existing = useCol<Tenant>('tenants'), input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState(''), [rows, setRows] = useState<Parsed[] | null>(null), [err, setErr] = useState(''), [result, setResult] = useState<{ total: number; ok: number; failed: { line: number; name: string; reason: string }[] } | null>(null)

  const parse = async (f: File) => {
    setErr(''); setRows(null); setResult(null); setFile(f.name)
    try {
      const raw = await readFile(f)
      if (!raw.length) throw new Error('File kosong.')
      if (raw.length > MAX_ROWS) throw new Error(`Maksimal ${MAX_ROWS} baris per import.`)
      const heads = new Set(Object.keys(raw[0]).map(norm))
      if (!ALIAS.company.some(a => heads.has(a))) throw new Error('Kolom "Nama Perusahaan" tidak ditemukan pada baris pertama. Gunakan template.')
      const get = (x: Record<string, string>, k: string) => { const h = Object.keys(x).find(c => ALIAS[k].includes(norm(c))); return h ? String(x[h] ?? '').trim() : '' }
      const seen = new Set(existing.rows.filter(t => !t.deleted_at).map(t => t.company_name.trim().toLowerCase()))
      const parsed: Parsed[] = []
      raw.forEach((x, i) => {
        const company = get(x, 'company'); if (!company && !Object.values(x).some(v => String(v).trim())) return
        const p: Parsed = { line: i + 2, company, contact: get(x, 'contact'), email: get(x, 'email'), wa: waNumber(get(x, 'wa')), address: get(x, 'address'), notes: get(x, 'notes'), reps: get(x, 'reps').split(/[;\n|]/).map(s => s.trim()).filter(Boolean), state: 'valid' }
        if (!company) { p.state = 'error'; p.reason = 'Nama perusahaan kosong' }
        else if (p.email && !validEmail(p.email)) { p.state = 'error'; p.reason = 'Format email tidak valid' }
        else if (get(x, 'wa') && !validWa(p.wa)) { p.state = 'error'; p.reason = 'Nomor WhatsApp bukan nomor HP valid (08… atau 628…)' }
        else if (seen.has(company.toLowerCase())) { p.state = 'duplicate'; p.reason = 'Duplikat (nama sudah ada di sistem atau di file)' }
        else seen.add(company.toLowerCase())
        parsed.push(p)
      })
      if (!parsed.length) throw new Error('Tidak ada baris data.')
      setRows(parsed)
    } catch (e) { setErr((e as Error).message); void ui.error((e as Error).message, 'File tidak valid') }
  }

  const valid = rows?.filter(r => r.state === 'valid') || []
  const doImport = async () => {
    if (!rows || !valid.length) return
    if (!await ui.confirm({ title: 'Konfirmasi import', text: <>{valid.length} tenant akan disimpan. {rows.length - valid.length} baris dilewati (data tidak valid / duplikat).</>, okLabel: 'Import sekarang' })) return
    const res = await ui.run(async () => {
      let ok = 0; const failed = rows.filter(r => r.state !== 'valid').map(r => ({ line: r.line, name: r.company, reason: r.reason || '' }))
      for (let i = 0; i < valid.length; i += 25) {   // bertahap: 25 baris per permintaan ke server
        const part = valid.slice(i, i + 25)
        try {
          const r = await callFn<{ ok: number; failed: { line: number; name: string; reason: string }[] }>('tenants', { action: 'import_chunk', rows: part.map(x => ({ line: x.line, company: x.company, contact: x.contact, email: x.email, wa: x.wa, address: x.address, notes: x.notes, reps: x.reps })) })
          ok += r.ok; failed.push(...r.failed)
        } catch (e) { part.forEach(x => failed.push({ line: x.line, name: x.company, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      await callFn('tenants', { action: 'import_log', file, total: rows.length, success: ok, failed: failed.length, details: failed.slice(0, 200) }).catch(() => {})
      return { total: rows.length, ok, failed }
    }, { loading: 'Mengimport tenant…' })
    if (res) { setResult(res); setRows(null) }
  }

  const tpl = async (kind: 'xlsx' | 'csv') => {
    if (kind === 'csv') return downloadBlob(new Blob([toCsv(HEAD, [SAMPLE])], { type: 'text/csv;charset=utf-8' }), 'template-import-tenant.csv')
    const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Tenant')
    ws.addRow(HEAD).font = { bold: true }; ws.addRow(SAMPLE); ws.columns = [30, 24, 28, 18, 36, 30, 28].map(width => ({ width }))
    ws.getColumn(4).numFmt = '@'
    downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'template-import-tenant.xlsx')
  }

  return (
    <>
      <PageHeader title="Import Tenant" subtitle="Unggah file XLSX atau CSV, periksa pratinjau, lalu konfirmasi." actions={<>
        <button className="btn btn-secondary" onClick={() => void tpl('xlsx')}><Download size={16} /> Template XLSX</button>
        <button className="btn btn-secondary" onClick={() => void tpl('csv')}><Download size={16} /> Template CSV</button></>} />
      <div className="space-y-4">
        <Section title="1. Pilih file">
          <p className="mb-3 text-sm text-slate-600">Kolom: <b>Nama Perusahaan</b> (wajib), Nama Kontak, Email, WhatsApp, Alamat, Perwakilan (pisahkan dengan <code>;</code>), Catatan. Email dan WhatsApp diambil apa adanya dari file. Maksimal 2 MB / {MAX_ROWS} baris.</p>
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void parse(f); e.target.value = '' }} />
          <button className="btn btn-primary" onClick={() => input.current?.click()}><Upload size={16} /> Pilih file…</button>
          {file && <span className="ml-3 inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} /> {file}</span>}
          {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
        </Section>
        {rows && <Section title="2. Pratinjau dan validasi" actions={<div className="flex gap-2"><Badge tone="green">{valid.length} valid</Badge><Badge tone="amber">{rows.filter(r => r.state === 'duplicate').length} duplikat</Badge><Badge tone="red">{rows.filter(r => r.state === 'error').length} error</Badge></div>}>
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Perusahaan</th><th className="th">Kontak</th><th className="th">Email</th><th className="th">WhatsApp</th><th className="th">Perwakilan</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.line} className={r.state !== 'valid' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td font-medium">{r.company || '-'}</td><td className="td">{r.contact}</td><td className="td">{r.email}</td><td className="td">{r.wa}</td><td className="td">{r.reps.join(', ')}</td>
              <td className="td">{r.state === 'valid' ? <Badge tone="green">Siap</Badge> : <Badge tone={r.state === 'error' ? 'red' : 'amber'}>{r.reason}</Badge>}</td></tr>)}</tbody></table></div>
          <div className="mt-4 flex justify-end"><button className="btn btn-primary" disabled={!valid.length} onClick={() => void doImport()}>Import {valid.length} tenant</button></div>
        </Section>}
        {result && <Section title="3. Hasil import">
          <div className="mb-3 grid grid-cols-3 gap-3 text-center"><div className="rounded-lg bg-slate-50 p-3"><div className="text-2xl font-semibold">{result.total}</div><div className="text-xs text-slate-500">Total baris</div></div>
            <div className="rounded-lg bg-emerald-50 p-3"><div className="text-2xl font-semibold text-emerald-700">{result.ok}</div><div className="text-xs text-emerald-700">Berhasil</div></div>
            <div className="rounded-lg bg-rose-50 p-3"><div className="text-2xl font-semibold text-rose-700">{result.failed.length}</div><div className="text-xs text-rose-700">Gagal / dilewati</div></div></div>
          {result.failed.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 text-sm">{result.failed.map((f, i) => <li key={i} className="px-3 py-1.5">Baris {f.line} · <b>{f.name || '(kosong)'}</b> — {f.reason}</li>)}</ul>}
          <div className="mt-4"><Link to="/app/tenant" className="btn btn-primary">Lihat Data Tenant</Link></div>
        </Section>}
      </div>
    </>
  )
}
