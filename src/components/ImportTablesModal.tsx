import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { seatFn, type SeatAsg, type SeatTable } from '../lib/seating'
import { readSheets } from '../lib/sheet'
import { isTableHead, planTables, type TableRow as Row, type TableState as State } from '../lib/importPlan'
import { downloadBlob } from '../lib/utils'
import { Alert, Badge, Modal, useUI } from './ui'

const HEAD = ['Nomor Meja', 'Label', 'Kategori', 'Kapasitas', 'Host', 'Posisi X (%)', 'Posisi Y (%)']

/** Unduh daftar meja saat ini (atau template kosong + contoh) dalam format yang sama dengan yang dibaca import. */
export async function downloadTables(tables: SeatTable[]) {
  const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Meja')
  const rows = tables.length ? tables.map(t => [t.number, t.label || '', t.category || '', t.capacity, t.host || '', t.x ?? '', t.y ?? '']) : [[1, 'Blok atas · tepi karpet, kolom 1', 'VIP Utama', 6, '', 86.4, 39.6]]
  ws.addRow(HEAD).font = { bold: true }; rows.forEach(r => ws.addRow(r)); ws.columns = [12, 40, 32, 11, 24, 13, 13].map(width => ({ width })); ws.views = [{ state: 'frozen', ySplit: 1 }]
  downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), tables.length ? 'daftar-meja.xlsx' : 'template-import-meja.xlsx')
}

export function ImportTablesModal({ tables, used, onClose }: { tables: SeatTable[]; used: Map<number, Map<number, SeatAsg>>; onClose: () => void }) {
  const ui = useUI(), input = useRef<HTMLInputElement>(null), [file, setFile] = useState(''), [rows, setRows] = useState<Row[] | null>(null), [err, setErr] = useState(''), [sync, setSync] = useState(false), [res, setRes] = useState<{ created: number; updated: number; removed: number; failed: { number: number; reason: string }[] } | null>(null)

  const parse = async (f: File) => {
    setErr(''); setRows(null); setRes(null); setSync(false); setFile(f.name)
    try {
      const sheets = await readSheets(f, isTableHead)
      const sh = sheets[0]; if (!sh) throw new Error('Kolom “Nomor Meja” dan “Kapasitas” tidak ditemukan. Gunakan template atau file meja dari menu ini.')
      if (!sh.rows.length) throw new Error('File kosong.')
      if (sh.rows.length > 300) throw new Error('Maksimal 300 meja per import.')
      const out = planTables(sh, tables, used)
      if (!out.length) throw new Error('Tidak ada baris data.')
      setRows(out)
    } catch (e) { setErr((e as Error).message) }
  }

  const todo = rows?.filter(r => r.state === 'new' || r.state === 'update') || []
  // "Samakan dengan file": meja yang tidak tercantum di file dihapus, hanya bila kosong. Diblokir bila ada baris error.
  const inFile = new Set(rows?.map(r => r.number)), extra = sync && rows ? tables.filter(t => !inFile.has(t.number)) : []
  const drop = extra.filter(t => !used.get(t.number)?.size), occupied = extra.filter(t => used.get(t.number)?.size)
  const blocked = sync && !!rows?.some(r => r.state === 'error')
  const go = async () => {
    if (!rows || blocked || (!todo.length && !drop.length)) return
    if (drop.length && !await ui.confirm({ title: 'Hapus meja yang tidak ada di file?', danger: true, okLabel: 'Lanjutkan', text: <>Meja {drop.map(t => t.number).join(', ')} akan dihapus.</> })) return
    const r = await ui.run(async () => {
      let created = 0, updated = 0; const failed: { number: number; reason: string }[] = rows.filter(x => x.state === 'error').map(x => ({ number: x.number || 0, reason: x.reason || '' }))
      for (let i = 0; i < todo.length; i += 30) {
        const part = todo.slice(i, i + 30)
        try {
          const o = await seatFn<{ created: number; updated: number; failed: { number: number; reason: string }[] }>({ action: 'table_import', file, rows: part.map(x => ({ number: x.number, label: x.label, category: x.category, capacity: x.capacity, host: x.host, x: x.x === '' ? null : +x.x, y: x.y === '' ? null : +x.y })) })
          created += o.created; updated += o.updated; failed.push(...o.failed)
        } catch (e) { part.forEach(x => failed.push({ number: x.number, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      let removed = 0
      for (const t of drop) {
        try { await seatFn({ action: 'table_delete', number: t.number }); removed++ }
        catch (e) { failed.push({ number: t.number, reason: (e as Error).message || 'Gagal dihapus' }) }
      }
      occupied.forEach(t => failed.push({ number: t.number, reason: 'Tidak ada di file tetapi masih berisi tamu. Import tenant (samakan dengan file), lalu ulangi import meja ini.' }))
      return { created, updated, removed, failed }
    }, { loading: 'Mengimport meja…' })
    if (r) { setRes(r); setRows(null) }
  }

  const tone = (s: State) => s === 'new' ? 'green' : s === 'update' ? 'indigo' : s === 'same' ? 'gray' : 'red'
  return <Modal size="xl" title="Import meja dari XLSX" onClose={onClose} footer={res ? <button className="btn btn-primary" onClick={onClose}>Selesai</button> : <><button className="btn btn-secondary" onClick={onClose}>Tutup</button><button className="btn btn-primary" disabled={blocked || (!todo.length && !drop.length)} onClick={() => void go()}>{drop.length ? `Hapus ${drop.length} · ` : ''}Proses {todo.length} meja</button></>}>
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Kolom: <b>Nomor Meja</b>, <b>Kapasitas</b> (jumlah orang per meja, wajib), Label, Kategori, Host, Posisi X (%), Posisi Y (%). Nomor yang sudah ada <b>diperbarui</b>, yang belum ada <b>dibuat</b>. Kosongkan X/Y untuk memakai posisi otomatis denah EO (meja 1–26). <b>Import meja dulu, baru import data tamu.</b></p>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void parse(f); e.target.value = '' }} />
        <button className="btn btn-primary" onClick={() => input.current?.click()}><Upload size={16} /> Pilih file…</button>
        <button className="btn btn-secondary" onClick={() => void downloadTables([])}><Download size={16} /> Template</button>
        {file && <span className="inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} /> {file}</span>}
      </div>
      {err && <Alert tone="error">{err}</Alert>}
      {rows && <>
        <div className="flex flex-wrap gap-2"><Badge tone="green">{rows.filter(r => r.state === 'new').length} baru</Badge><Badge tone="indigo">{rows.filter(r => r.state === 'update').length} diperbarui</Badge><Badge tone="gray">{rows.filter(r => r.state === 'same').length} tidak berubah</Badge><Badge tone="red">{rows.filter(r => r.state === 'error').length} error</Badge><Badge tone="blue">{rows.reduce((n, r) => n + (r.state === 'error' ? 0 : r.capacity), 0)} tempat</Badge></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sync} onChange={e => setSync(e.target.checked)} /><span><b>Samakan dengan file</b>: hapus meja kosong yang tidak ada di file.{sync && ` (${drop.length} dihapus${occupied.length ? `, ${occupied.length} masih berisi tamu` : ''})`}</span></label>
        {blocked && <Alert tone="error">Perbaiki dulu baris yang error sebelum menyamakan data.</Alert>}
        <div className="max-h-96 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Meja</th><th className="th">Label</th><th className="th">Kategori</th><th className="th">Kapasitas</th><th className="th">Host</th><th className="th">X, Y</th><th className="th">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.line} className={r.state === 'error' || r.state === 'same' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td font-medium">{r.number || '-'}</td><td className="td">{r.label}</td><td className="td">{r.category}</td><td className="td">{r.capacity || '-'}</td><td className="td">{r.host}</td><td className="td">{r.x !== '' ? `${r.x}, ${r.y}` : 'otomatis'}</td><td className="td"><Badge tone={tone(r.state)}>{r.reason}</Badge></td></tr>)}</tbody></table></div></>}
      {res && <div className="space-y-3">{res.removed > 0 && <Alert tone="success">{res.removed} meja yang tidak ada di file telah dihapus.</Alert>}<div className="grid grid-cols-3 gap-3 text-center"><div className="rounded-lg bg-emerald-50 p-3"><div className="text-2xl font-semibold text-emerald-700">{res.created}</div><div className="text-xs text-emerald-700">Meja baru</div></div><div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-semibold text-brand-700">{res.updated}</div><div className="text-xs text-brand-700">Diperbarui</div></div><div className="rounded-lg bg-rose-50 p-3"><div className="text-2xl font-semibold text-rose-700">{res.failed.length}</div><div className="text-xs text-rose-700">Gagal / dilewati</div></div></div>
        {res.failed.length > 0 && <ul className="max-h-48 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 text-sm">{res.failed.map((f, i) => <li key={i} className="px-3 py-1.5">Meja <b>{f.number || '?'}</b> — {f.reason}</li>)}</ul>}
        <Alert tone="success">Langkah berikutnya: buka <b>Import Tenant</b> dan unggah file data tamu, supaya tamu dan tempat cadangan langsung masuk ke meja yang sudah dibuat.</Alert></div>}
    </div>
  </Modal>
}
