import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { callFn } from '../lib/api'
import { useCol } from '../lib/live'
import { readSheets } from '../lib/sheet'
import { isCompanyHead, planTenants, splitSheets, type Parsed } from '../lib/importPlan'
import type { Tenant } from '../lib/types'
import { downloadBlob, toCsv } from '../lib/utils'
import { Alert, Badge, PageHeader, Section, useUI } from '../components/ui'

const HEAD = ['Nama Perusahaan', 'Nama Kontak', 'Jabatan', 'Email', 'WhatsApp', 'Alamat', 'Perwakilan', 'Catatan']
const SAMPLE = ['PT Contoh Sejahtera', 'Budi Santoso', 'Direktur Operasional', 'info@contoh.co.id', '081234567890', 'Jl. Merdeka No. 1, Jakarta', 'Andi; Citra', 'Tenant contoh']
const MAX_ROWS = 1000

export default function ImportTenants() {
  const ui = useUI(), existing = useCol<Tenant>('tenants'), input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState(''), [sheet, setSheet] = useState(''), [rows, setRows] = useState<Parsed[] | null>(null), [err, setErr] = useState('')
  const [result, setResult] = useState<{ total: number; ok: number; updated: number; failed: { line: number; name: string; reason: string }[] } | null>(null)

  const parse = async (f: File) => {
    setErr(''); setRows(null); setResult(null); setFile(f.name); setSheet('')
    try {
      const { tenant: tsh } = splitSheets(await readSheets(f, cells => isCompanyHead(cells)))
      if (!tsh) throw new Error('Kolom "Nama Perusahaan" tidak ditemukan di sheet mana pun. Gunakan template atau sheet "Data Tenant" dari laporan.')
      setSheet(tsh.name === 'csv' ? '' : tsh.name)
      if (!tsh.rows.length) throw new Error('File kosong.')
      if (tsh.rows.length > MAX_ROWS) throw new Error(`Maksimal ${MAX_ROWS} baris per import.`)
      const plan = planTenants(tsh, { existing: existing.rows })
      if (!plan.rows.length) throw new Error('Tidak ada baris data.')
      setRows(plan.rows)
    } catch (e) { setErr((e as Error).message); void ui.error((e as Error).message, 'File tidak valid') }
  }

  const valid = rows?.filter(r => r.state === 'valid') || [], upd = rows?.filter(r => r.state === 'update') || [], todo = [...valid, ...upd]
  const doImport = async () => {
    if (!rows || !todo.length) return
    if (!await ui.confirm({ title: 'Konfirmasi import', text: <>{valid.length} tenant baru akan disimpan{upd.length ? <>, {upd.length} tenant yang sudah ada akan diperbarui</> : null}. {rows.length - todo.length} baris dilewati (tidak valid / tidak ada perubahan). Undangan, QR, dan riwayat check-in yang ada tidak disentuh.</>, okLabel: 'Import sekarang' })) return
    const res = await ui.run(async () => {
      let ok = 0, updated = 0; const failed = rows.filter(r => r.state !== 'valid' && r.state !== 'update').map(r => ({ line: r.line, name: r.company, reason: r.reason || '' }))
      for (let i = 0; i < todo.length; i += 25) {   // bertahap: 25 baris per permintaan ke server
        const part = todo.slice(i, i + 25)
        try {
          const r = await callFn<{ ok: number; updated?: number; failed: { line: number; name: string; reason: string }[] }>('tenants', { action: 'import_chunk', update_existing: true, rows: part.map(x => ({ line: x.line, company: x.company, contact: x.contact, position: x.position, email: x.email, wa: x.wa, address: x.address, notes: x.notes, reps: x.reps })) })
          ok += r.ok; updated += r.updated || 0; failed.push(...r.failed)
        } catch (e) { part.forEach(x => failed.push({ line: x.line, name: x.company, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      await callFn('tenants', { action: 'import_log', file, total: rows.length, success: ok + updated, failed: failed.length, details: failed.slice(0, 200) }).catch(() => {})
      return { total: rows.length, ok, updated, failed }
    }, { loading: 'Mengimport data tamu…' })
    if (res) { setResult(res); setRows(null) }
  }

  const tpl = async (kind: 'xlsx' | 'csv') => {
    if (kind === 'csv') return downloadBlob(new Blob([toCsv(HEAD, [SAMPLE])], { type: 'text/csv;charset=utf-8' }), 'template-import-tenant.csv')
    const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Tenant')
    ws.addRow(HEAD).font = { bold: true }; ws.addRow(SAMPLE); ws.columns = [30, 24, 26, 28, 18, 36, 30, 28].map(width => ({ width }))
    ws.getColumn(5).numFmt = '@'
    downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'template-import-tenant.xlsx')
  }

  return (
    <>
      <PageHeader title="Import Tenant" subtitle="Unggah file XLSX atau CSV, periksa pratinjau, lalu konfirmasi." actions={<>
        <button className="btn btn-secondary" onClick={() => void tpl('xlsx')}><Download size={16} /> Template XLSX</button>
        <button className="btn btn-secondary" onClick={() => void tpl('csv')}><Download size={16} /> Template CSV</button></>} />
      <div className="space-y-4">
        <Section title="1. Pilih file">
          <p className="mb-3 text-sm text-slate-600">Kolom: <b>Nama Perusahaan</b> (wajib), Nama Kontak, Jabatan, Email, WhatsApp (email &amp; WhatsApp opsional), Alamat, Perwakilan (pisahkan dengan <code>;</code>), Catatan Maksimal 2 MB / {MAX_ROWS} baris.</p>
          <p className="mb-3 text-sm text-slate-600">File <b>laporan</b> dari menu Laporan juga bisa diunggah langsung: sheet <b>Data Tenant</b> dibaca otomatis. Tenant baru <b>otomatis mendapat tautan undangan + QR Code</b>. Tenant yang sudah ada tidak diduplikasi; kontaknya diperbarui bila berbeda (aman diulang bila import terputus).</p>
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void parse(f); e.target.value = '' }} />
          <button className="btn btn-primary" onClick={() => input.current?.click()}><Upload size={16} /> Pilih file…</button>
          {file && <span className="ml-3 inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} /> {file}{sheet ? ` · sheet “${sheet}”` : ''}</span>}
          {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
        </Section>
        {rows && <Section title="2. Pratinjau dan validasi" actions={<div className="flex flex-wrap gap-2"><Badge tone="green">{valid.length} baru</Badge><Badge tone="indigo">{upd.length} diperbarui</Badge><Badge tone="amber">{rows.filter(r => r.state === 'duplicate').length} duplikat</Badge><Badge tone="red">{rows.filter(r => r.state === 'error').length} error</Badge></div>}>
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Perusahaan</th><th className="th">Kontak</th><th className="th">Jabatan</th><th className="th">Email</th><th className="th">WhatsApp</th><th className="th">Perwakilan</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.line} className={r.state === 'error' || r.state === 'duplicate' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td font-medium">{r.company || '-'}</td><td className="td">{r.contact}</td><td className="td">{r.position}</td><td className="td">{r.email}</td><td className="td">{r.wa}</td><td className="td">{r.reps.join(', ')}</td>
              <td className="td">{r.state === 'valid' ? <Badge tone="green">Siap (baru)</Badge> : <Badge tone={r.state === 'error' ? 'red' : r.state === 'update' ? 'indigo' : 'amber'}>{r.reason}</Badge>}</td></tr>)}</tbody></table></div>
          <div className="mt-4 flex justify-end"><button className="btn btn-primary" disabled={!todo.length} onClick={() => void doImport()}>Proses {todo.length} tenant</button></div>
        </Section>}
        {result && <Section title="3. Hasil import">
          <div className="mb-3 grid grid-cols-2 gap-3 text-center sm:grid-cols-3 lg:grid-cols-4"><div className="rounded-lg bg-slate-50 p-3"><div className="text-2xl font-semibold">{result.total}</div><div className="text-xs text-slate-500">Total baris</div></div>
            <div className="rounded-lg bg-emerald-50 p-3"><div className="text-2xl font-semibold text-emerald-700">{result.ok}</div><div className="text-xs text-emerald-700">Tenant baru</div></div>
            <div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-semibold text-brand-700">{result.updated}</div><div className="text-xs text-brand-700">Diperbarui</div></div>
            <div className="rounded-lg bg-rose-50 p-3"><div className="text-2xl font-semibold text-rose-700">{result.failed.length}</div><div className="text-xs text-rose-700">Gagal / dilewati</div></div></div>
          {result.failed.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 text-sm">{result.failed.map((f, i) => <li key={i} className="px-3 py-1.5">{f.line ? `Baris ${f.line} · ` : ''}<b>{f.name || '(kosong)'}</b> — {f.reason}</li>)}</ul>}
          <div className="mt-4 flex gap-2"><Link to="/app/tenant" className="btn btn-primary">Lihat Data Tenant</Link></div>
        </Section>}
      </div>
    </>
  )
}
