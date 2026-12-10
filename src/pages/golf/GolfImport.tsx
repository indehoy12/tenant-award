import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { callFn } from '../../lib/api'
import { norm, pick, readSheets, type SheetData } from '../../lib/sheet'
import { downloadBlob, toCsv, validEmail, validWa, waNumber } from '../../lib/utils'
import { normalizeJersey } from '../../../shared/codes'
import type { GolfGuest } from '../../lib/golf'
import { Alert, Badge, Modal, useUI } from '../../components/ui'

const MAX_ROWS = 600
const HEAD = ['Nama Tamu', 'Perusahaan / Instansi', 'Jabatan', 'WhatsApp', 'Email', 'Ukuran Jersey']
const SAMPLE = ['Budi Santoso', 'PT Maju Jaya', 'Direktur', '081234567890', 'budi@majujaya.co.id', 'L']
const ALIAS = {
  name: ['namatamu', 'nama', 'namalengkap', 'name', 'guest', 'guestname', 'fullname'],
  company: ['perusahaaninstansi', 'perusahaan', 'instansi', 'namaperusahaan', 'organisasi', 'company', 'organization'],
  position: ['jabatan', 'posisi', 'position', 'title'],
  wa: ['whatsapp', 'nowhatsapp', 'nomorwhatsapp', 'wa', 'nowa', 'nohp', 'nomorhp', 'hp', 'telepon', 'phone'],
  email: ['email', 'emailaddress', 'surel'],
  notes: ['catatan', 'notes', 'keterangan'],
  jersey: ['ukuranjersey', 'jersey', 'ukuran', 'size', 'jerseysize', 'ukuranbaju'],
}
const isHead = (cells: string[]) => cells.some(c => ALIAS.name.includes(c))

interface Row { line: number; name: string; company: string; position: string; wa: string; email: string; notes: string; jersey: string; state: 'valid' | 'duplicate' | 'error'; reason: string }

/** Memilih sheet daftar tamu: sheet bernama "Data Tamu" lebih dulu (mis. dari file Laporan), bila tidak ada pakai sheet pertama yang punya kolom nama. */
const pickSheet = (sheets: SheetData[]) => sheets.find(s => norm(s.name) === 'datatamu') || sheets.find(s => norm(s.name) === 'tamu') || sheets[0]

export function plan(sh: SheetData, existing: GolfGuest[]): Row[] {
  const have = new Set(existing.map(g => g.name.trim().toLowerCase())), seen = new Set<string>(), out: Row[] = []
  sh.rows.forEach((x, i) => {
    if (!Object.values(x).some(v => String(v).trim())) return
    const name = pick(x, ALIAS.name).replace(/\s+/g, ' '), rawWa = pick(x, ALIAS.wa), wa = waNumber(rawWa), rawEmail = pick(x, ALIAS.email)
    const r: Row = { line: sh.lines[i] ?? i + 2, name, company: pick(x, ALIAS.company), position: pick(x, ALIAS.position), wa, email: rawEmail, notes: pick(x, ALIAS.notes), jersey: '', state: 'valid', reason: '' }
    const rawJersey = pick(x, ALIAS.jersey); r.jersey = normalizeJersey(rawJersey)
    const dropped: string[] = []   // kontak salah format dikosongkan, tamu tetap diimport
    if (rawEmail && !validEmail(rawEmail)) { r.email = ''; dropped.push('email') }
    if (rawWa && !validWa(wa)) { r.wa = ''; dropped.push('WhatsApp') }
    if (rawJersey && !r.jersey) dropped.push('ukuran jersey')
    if (!name) { r.state = 'error'; r.reason = 'Nama kosong' }
    else if (have.has(name.toLowerCase())) { r.state = 'duplicate'; r.reason = 'Sudah ada di daftar tamu' }
    else if (seen.has(name.toLowerCase())) { r.state = 'duplicate'; r.reason = 'Duplikat di dalam file' }
    else { seen.add(name.toLowerCase()); r.reason = dropped.length ? `${dropped.join(' & ')} tidak valid, dikosongkan` : '' }
    out.push(r)
  })
  return out
}

async function downloadTemplate(kind: 'xlsx' | 'csv') {
  if (kind === 'csv') return downloadBlob(new Blob([toCsv(HEAD, [SAMPLE])], { type: 'text/csv;charset=utf-8' }), 'template-import-tamu-golf.csv')
  const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Data Tamu')
  ws.addRow(HEAD).font = { bold: true }; ws.addRow(SAMPLE); ws.columns = [30, 30, 24, 18, 30, 16].map(width => ({ width }))
  ws.getColumn(4).numFmt = '@'   // nomor WhatsApp sebagai teks agar angka 0 di depan tidak hilang
  downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'template-import-tamu-golf.xlsx')
}

export function GolfImportModal({ existing, onClose, onSaved }: { existing: GolfGuest[]; onClose: () => void; onSaved: () => void }) {
  const ui = useUI(), input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState(''), [rows, setRows] = useState<Row[] | null>(null), [err, setErr] = useState('')
  const [result, setResult] = useState<{ added: number; failed: { line: number; name: string; reason: string }[] } | null>(null)

  const parse = async (f: File) => {
    setErr(''); setRows(null); setResult(null); setFile(f.name)
    try {
      const sh = pickSheet(await readSheets(f, isHead))
      if (!sh) throw new Error('Kolom "Nama Tamu" tidak ditemukan. Gunakan template yang bisa diunduh di atas, atau sheet "Data Tamu" dari Laporan Golf.')
      const plan_ = plan(sh, existing)
      if (!plan_.length) throw new Error('File kosong atau tidak ada baris data.')
      if (plan_.length > MAX_ROWS) throw new Error(`Maksimal ${MAX_ROWS} baris per import.`)
      setRows(plan_)
    } catch (e) { setErr((e as Error).message); void ui.error((e as Error).message, 'File tidak valid') }
  }
  const todo = rows?.filter(r => r.state === 'valid') || []
  const save = async () => {
    if (!todo.length) return
    const res = await ui.run(async () => {
      let added = 0; const failed = (rows || []).filter(r => r.state !== 'valid').map(r => ({ line: r.line, name: r.name, reason: r.reason }))
      for (let i = 0; i < todo.length; i += 100) {   // bertahap: 100 baris per permintaan
        const part = todo.slice(i, i + 100)
        try {
          const r = await callFn<{ added: number; failed: { line: number; name: string; reason: string }[] }>('golf', { action: 'import_rows', rows: part.map(x => ({ line: x.line, name: x.name, company: x.company, position: x.position, wa: x.wa, email: x.email, notes: x.notes, jersey: x.jersey })) })
          added += r.added; failed.push(...r.failed)
        } catch (e) { part.forEach(x => failed.push({ line: x.line, name: x.name, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      return { added, failed }
    }, { loading: 'Mengimport data tamu…' })
    if (res) { setResult(res); setRows(null); onSaved() }
  }

  return <Modal title="Import tamu dari Excel" size="xl" onClose={onClose} footer={result
    ? <button className="btn btn-primary" onClick={onClose}>Selesai</button>
    : <><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" disabled={!todo.length} onClick={() => void save()}>Import {todo.length || ''} tamu</button></>}>
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Unggah file <b>XLSX</b> atau <b>CSV</b>, periksa pratinjau, lalu konfirmasi. Kolom: <b>Nama Tamu</b> (wajib), Perusahaan / Instansi, Jabatan, WhatsApp, Email, Ukuran Jersey (XXS sampai 5XL; semuanya opsional kecuali nama). Nama yang sudah ada otomatis dilewati. File dari <b>Laporan Golf</b> (sheet “Data Tamu”) juga bisa diunggah langsung. Maksimal 2 MB / {MAX_ROWS} baris.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-secondary btn-sm" onClick={() => void downloadTemplate('xlsx')}><Download size={14} /> Template XLSX</button>
        <button className="btn btn-secondary btn-sm" onClick={() => void downloadTemplate('csv')}><Download size={14} /> Template CSV</button>
        <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void parse(f); e.target.value = '' }} />
        <button className="btn btn-primary btn-sm" onClick={() => input.current?.click()}><Upload size={14} /> Pilih file…</button>
        {file && <span className="inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} /> {file}</span>}
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {rows && <>
        <div className="flex flex-wrap gap-2"><Badge tone="green">{todo.length} baru</Badge><Badge tone="amber">{rows.filter(r => r.state === 'duplicate').length} dilewati (duplikat)</Badge><Badge tone="red">{rows.filter(r => r.state === 'error').length} error</Badge></div>
        <div className="max-h-80 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Nama</th><th className="th">Perusahaan</th><th className="th">Jabatan</th><th className="th">WhatsApp</th><th className="th">Email</th><th className="th">Jersey</th><th className="th">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.line} className={r.state !== 'valid' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td font-medium">{r.name || '-'}</td><td className="td">{r.company}</td><td className="td">{r.position}</td><td className="td">{r.wa}</td><td className="td">{r.email}</td><td className="td">{r.jersey}</td>
            <td className="td">{r.state === 'valid' ? <><Badge tone="green">Siap</Badge>{r.reason && <div className="text-xs text-amber-600">{r.reason}</div>}</> : <Badge tone={r.state === 'error' ? 'red' : 'amber'}>{r.reason}</Badge>}</td></tr>)}</tbody></table></div></>}
      {result && <div className="space-y-2">
        <Alert tone={result.added ? 'success' : 'warning'}><b>{result.added} tamu ditambahkan</b>{result.failed.length ? ` · ${result.failed.length} dilewati / gagal` : ''}</Alert>
        {result.failed.length > 0 && <ul className="max-h-48 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 text-sm">{result.failed.map((f, i) => <li key={i} className="px-3 py-1.5">{f.line ? `Baris ${f.line} · ` : ''}<b>{f.name || '(kosong)'}</b> — {f.reason}</li>)}</ul>}</div>}
    </div>
  </Modal>
}
