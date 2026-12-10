import { useMemo, useRef, useState } from 'react'
import { Download, Eraser, FileSpreadsheet, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { callFn } from '../lib/api'
import { useCol } from '../lib/live'
import { seatFn, useSeating } from '../lib/seating'
import { norm, readSheets, type SheetData } from '../lib/sheet'
import { isCompanyHead, isReserveHead, planTenants, splitSheets, TENANT_ALIAS } from '../lib/importPlan'
import { planSync, sentIds } from '../../shared/syncplan'
import type { AttendanceOverview, Invitation, Representative, Tenant } from '../lib/types'
import { downloadBlob, toCsv } from '../lib/utils'
import { Alert, Badge, PageHeader, Section, useUI } from '../components/ui'

const HEAD = ['Nama Perusahaan', 'Nama Kontak', 'Jabatan', 'Email', 'WhatsApp', 'Alamat', 'Perwakilan', 'Catatan', 'Meja']
const SAMPLE = ['PT Contoh Sejahtera', 'Budi Santoso', 'Direktur Operasional', 'info@contoh.co.id', '081234567890', 'Jl. Merdeka No. 1, Jakarta', 'Andi; Citra', 'Tenant contoh', 'Meja 1']
const MAX_ROWS = 1000

export default function ImportTenants() {
  const ui = useUI(), existing = useCol<Tenant>('tenants'), repsCol = useCol<Representative>('representatives'), seating = useSeating(), input = useRef<HTMLInputElement>(null)
  const overview = useCol<AttendanceOverview>('overview'), invs = useCol<Invitation>('invitations')
  const [keep, setKeep] = useState<Set<string>>(new Set())
  const [file, setFile] = useState(''), [sheet, setSheet] = useState(''), [data, setData] = useState<{ tsh: SheetData; rsh: SheetData[] } | null>(null), [sync, setSync] = useState(false), [err, setErr] = useState('')
  const [result, setResult] = useState<{ total: number; ok: number; updated: number; seated: number; reserved: number; removed: number; failed: { line: number; name: string; reason: string }[] } | null>(null)

  const parse = async (f: File) => {
    setErr(''); setData(null); setSync(false); setKeep(new Set()); setResult(null); setFile(f.name); setSheet('')
    try {
      const { tenant: tsh, reserve: rsh } = splitSheets(await readSheets(f, cells => isCompanyHead(cells) || isReserveHead(cells)))
      if (!tsh) throw new Error('Kolom "Nama Perusahaan" tidak ditemukan di sheet mana pun. Gunakan template atau sheet "Data Tenant" dari laporan.')
      setSheet(tsh.name === 'csv' ? '' : tsh.name)
      if (!tsh.rows.length) throw new Error('File kosong.')
      if (tsh.rows.length > MAX_ROWS) throw new Error(`Maksimal ${MAX_ROWS} baris per import.`)
      if (!tsh.rows.some(x => Object.values(x).some(v => String(v).trim()))) throw new Error('Tidak ada baris data.')
      setData({ tsh, rsh })
    } catch (e) { setErr((e as Error).message); void ui.error((e as Error).message, 'File tidak valid') }
  }

  // Pratinjau dihitung ulang saat mode "samakan" diubah atau data di sistem berubah.
  const view = useMemo(() => {
    if (!data) return null
    const ctx = { existing: existing.rows, tables: seating.tables, seats: [...seating.asg, ...seating.orphans] }   // penempatan sisa tenant terhapus (orphans) tetap dianggap terisi sampai dibersihkan
    const repCount = new Map<string, number>(); repsCol.rows.forEach(r => { if (r.attendance_status !== 'digantikan') repCount.set(r.tenant_id, (repCount.get(r.tenant_id) || 0) + 1) })
    const base = planTenants(data.tsh, data.rsh, { ...ctx, repCount })
    if (!sync) return { ...base, diff: null, input: null, sent: new Set<string>() }
    const input = {
      rows: base.rows.map(r => ({ company: r.company, table: r.table, reps: r.reps })),
      hasTable: data.tsh.headers.some(h => TENANT_ALIAS.table.includes(norm(h))),
      reserve: data.rsh.length ? base.resv.filter(r => r.state !== 'error').map(r => [r.table, r.count] as [number, number]) : null,
    }
    const sent = sentIds(invs.rows)
    const diff = planSync({ ...input, keep: new Set([...keep, ...sent]), tenants: ctx.existing.filter(t => !t.deleted_at), seats: ctx.seats, reps: repsCol.rows, checkedIn: new Set(overview.rows.filter(o => o.checked_in).map(o => o.tenant_id)) })
    const gone = new Set(diff.remove.map(t => t.id)), freed = new Set(diff.release)
    return { ...planTenants(data.tsh, data.rsh, { ...ctx, existing: ctx.existing.filter(t => !gone.has(t.id)), seats: ctx.seats.filter(a => !freed.has(a.id)), repCount: diff.repCount }), diff, input: { ...input, keep: [...keep] }, sent }
  }, [data, sync, keep, invs.rows, existing.rows, repsCol.rows, overview.rows, seating.tables, seating.asg, seating.orphans])
  const rows = view?.rows || null, resv = view?.resv || [], diff = view?.diff || null
  const loading = existing.loading || repsCol.loading || overview.loading || invs.loading || seating.loading
  const syncChanges = diff ? diff.remove.length + diff.release.length + diff.repAdd.length + diff.repDelete.length : 0
  const blocked = loading || (sync && (existing.error || repsCol.error || overview.error || invs.error || !!rows?.some(r => r.state === 'error') || resv.some(r => r.state === 'error')))

  const valid = rows?.filter(r => r.state === 'valid') || [], upd = rows?.filter(r => r.state === 'update') || [], todo = [...valid, ...upd], rvOk = resv.filter(r => r.state === 'valid')
  const seatsInFile = todo.reduce((n, r) => n + r.placeCount, 0), noTables = !seating.loading && !seating.tables.length && (rows?.some(r => r.table.trim()) || resv.length > 0)
  const doImport = async () => {
    if (!rows || !view || blocked || (!todo.length && !rvOk.length && !syncChanges)) return
    if (!await ui.confirm({ title: 'Konfirmasi import', danger: !!diff?.remove.length, text: <>{diff && <><b>{diff.remove.length} tenant yang tidak ada di file akan DIHAPUS</b> (undangan &amp; QR-nya tidak bisa dipakai lagi) dan {diff.release.length} penempatan dilepas/disusun ulang. </>}{valid.length} tenant baru akan disimpan{upd.length ? <>, {upd.length} tenant yang sudah ada akan diperbarui</> : null}. {seatsInFile > 0 && <>{seatsInFile} orang akan ditempatkan di meja dan </>}{rvOk.reduce((n, r) => n + r.count, 0)} tempat cadangan akan diperiksa/ditambahkan. {rows.length - todo.length} baris dilewati (tidak valid / tidak ada perubahan). {diff ? 'Undangan & QR tenant yang tetap ada, serta riwayat check-in, tidak disentuh.' : 'Undangan, QR, dan riwayat check-in yang ada tidak disentuh.'}</>, okLabel: 'Import sekarang' })) return
    const res = await ui.run(async () => {
      let ok = 0, updated = 0, seated = 0, reserved = 0; const failed = rows.filter(r => r.state !== 'valid' && r.state !== 'update').map(r => ({ line: r.line, name: r.company, reason: r.reason || '' }))
      // Harus berhasil dulu; bila gagal, import dibatalkan.
      const synced = view.input ? await callFn<{ removed: number }>('tenants', { action: 'import_sync', ...view.input }) : null
      for (let i = 0; i < todo.length; i += 25) {   // bertahap: 25 baris per permintaan ke server
        const part = todo.slice(i, i + 25)
        try {
          const r = await callFn<{ ok: number; updated?: number; seated?: number; failed: { line: number; name: string; reason: string }[] }>('tenants', { action: 'import_chunk', update_existing: true, rows: part.map(x => ({ line: x.line, company: x.company, contact: x.contact, position: x.position, email: x.email, wa: x.wa, address: x.address, notes: x.notes, reps: x.reps, table: x.table })) })
          ok += r.ok; updated += r.updated || 0; seated += r.seated || 0; failed.push(...r.failed)
        } catch (e) { part.forEach(x => failed.push({ line: x.line, name: x.company, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      for (let i = 0; i < rvOk.length; i += 100) {   // cadangan setelah tamu, supaya tamu yang gagal masuk tidak ikut tertimpa
        const part = rvOk.slice(i, i + 100)
        try { const r = await seatFn<{ ok: number; failed: { table: number; reason: string }[] }>({ action: 'reserve_import', rows: part.map(x => ({ table: x.table, count: x.count })) }); reserved += r.ok; r.failed.forEach(f => failed.push({ line: 0, name: `Cadangan Meja ${f.table}`, reason: f.reason })) }
        catch (e) { part.forEach(x => failed.push({ line: x.line, name: `Cadangan Meja ${x.table}`, reason: (e as Error).message || 'Gagal disimpan' })) }
      }
      resv.filter(r => r.state === 'error').forEach(r => failed.push({ line: r.line, name: `Cadangan Meja ${r.table || '?'}`, reason: r.reason }))
      await callFn('tenants', { action: 'import_log', file, total: rows.length + resv.length, success: ok + updated + reserved, failed: failed.length, details: failed.slice(0, 200) }).catch(() => {})
      return { total: rows.length, ok, updated, seated, reserved, failed, removed: synced?.removed || 0 }
    }, { loading: 'Mengimport data tamu…' })
    if (res) { setResult(res); setData(null) }
  }

  const cleanOrphans = async () => { if (await ui.confirm({ title: 'Bersihkan penempatan tanpa tenant?', danger: true, okLabel: 'Bersihkan', text: <>{seating.orphans.length} penempatan sisa tenant yang sudah dihapus akan dikosongkan permanen.</> })) await ui.run(() => seatFn({ action: 'cleanup' }), { loading: 'Membersihkan…', success: 'Penempatan tanpa tenant dibersihkan' }) }

  const tpl = async (kind: 'xlsx' | 'csv') => {
    if (kind === 'csv') return downloadBlob(new Blob([toCsv(HEAD, [SAMPLE])], { type: 'text/csv;charset=utf-8' }), 'template-import-tenant.csv')
    const ExcelJS = (await import('exceljs')).default, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Tenant')
    ws.addRow(HEAD).font = { bold: true }; ws.addRow(SAMPLE); ws.columns = [30, 24, 26, 28, 18, 36, 30, 28, 16].map(width => ({ width }))
    ws.getColumn(5).numFmt = '@'
    const rs = wb.addWorksheet('Cadangan'); rs.addRow(['Meja', 'Jumlah Cadangan', 'Keterangan']).font = { bold: true }; rs.addRow([1, 1, 'Tempat cadangan di Meja 1 (contoh)']); rs.columns = [10, 18, 36].map(width => ({ width }))
    downloadBlob(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'template-import-tenant.xlsx')
  }

  return (
    <>
      <PageHeader title="Import Tenant" subtitle="Unggah file XLSX atau CSV, periksa pratinjau, lalu konfirmasi." actions={<>
        <button className="btn btn-secondary" onClick={() => void tpl('xlsx')}><Download size={16} /> Template XLSX</button>
        <button className="btn btn-secondary" onClick={() => void tpl('csv')}><Download size={16} /> Template CSV</button></>} />
      <div className="space-y-4">
        {seating.orphans.length > 0 && <Alert tone="warning"><span className="flex flex-wrap items-center gap-3"><span className="min-w-0 flex-1"><b>{seating.orphans.length} penempatan</b> masih tercatat untuk tenant yang sudah dihapus dan akan membuat tempat di meja terbaca “terisi”. Bersihkan dulu sebelum import.</span><button className="btn btn-secondary btn-sm" onClick={() => void cleanOrphans()}><Eraser size={14} /> Bersihkan</button></span></Alert>}
        <Section title="1. Pilih file">
          <p className="mb-3 text-sm text-slate-600">Urutan kerja: <b>(1) import meja</b> di <Link className="font-medium text-brand-700 underline" to="/app/seating/meja">Seating › Manajemen Meja</Link>, lalu <b>(2) import file ini</b> agar tamu dan tempat cadangan langsung masuk ke mejanya.</p>
          <p className="mb-3 text-sm text-slate-600">Kolom: <b>Nama Perusahaan</b> (wajib), Nama Kontak, Jabatan, Email, WhatsApp (email &amp; WhatsApp opsional), Alamat, Perwakilan (pisahkan dengan <code>;</code>), Catatan, <b>Meja</b> (cukup nomornya, mis. <code>Meja 3</code> atau <code>3</code>; bila satu tenant dibagi ke beberapa meja: <code>Meja 3; Meja 4</code>). Setiap perwakilan mendapat satu tempat di meja itu (minimal satu tempat per tenant); nomor kursi tidak dipakai. Sheet <b>Cadangan</b> (kolom Meja, Jumlah Cadangan) menahan tempat cadangan di meja. Maksimal 2 MB / {MAX_ROWS} baris.</p>
          <p className="mb-3 text-sm text-slate-600">File <b>laporan</b> dari menu Laporan juga bisa diunggah langsung: sheet <b>Data Tenant</b> dibaca otomatis. Tenant baru <b>otomatis mendapat tautan undangan + QR Code</b>. Tenant yang sudah ada tidak diduplikasi; kontaknya diperbarui bila berbeda, dan mejanya diisi bila belum punya meja (aman diulang bila import terputus).</p>
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void parse(f); e.target.value = '' }} />
          <button className="btn btn-primary" onClick={() => input.current?.click()}><Upload size={16} /> Pilih file…</button>
          {file && <span className="ml-3 inline-flex items-center gap-1.5 text-sm text-slate-600"><FileSpreadsheet size={16} /> {file}{sheet ? ` · sheet “${sheet}”` : ''}</span>}
          {err && <div className="mt-3"><Alert tone="error">{err}</Alert></div>}
          {noTables && <div className="mt-3"><Alert tone="warning">Belum ada meja di sistem, jadi semua kolom meja akan ditolak. Import meja dulu di <Link className="font-medium underline" to="/app/seating/meja">Manajemen Meja</Link>, lalu unggah ulang file ini.</Alert></div>}
        </Section>
        {rows && <Section title="2. Pratinjau dan validasi" actions={<div className="flex flex-wrap gap-2"><Badge tone="green">{valid.length} baru</Badge><Badge tone="indigo">{upd.length} diperbarui</Badge><Badge tone="amber">{rows.filter(r => r.state === 'duplicate').length} duplikat</Badge><Badge tone="red">{rows.filter(r => r.state === 'error').length} error</Badge><Badge tone="blue">{seatsInFile} orang → meja</Badge><Badge tone="amber">{rvOk.length} meja cadangan</Badge></div>}>
          <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sync} onChange={e => setSync(e.target.checked)} />
            <span><b>Samakan dengan file</b>: tenant dan cadangan yang tidak ada di file dihapus, meja disesuaikan. Yang tidak berubah tidak disentuh. Pastikan file berisi <b>seluruh</b> data; nama perusahaan yang diganti dianggap tenant baru (QR baru).</span></label>
          {diff && <div className="mb-3 space-y-2">
            {blocked && !loading && <Alert tone="error">Perbaiki dulu baris yang error (atau muat ulang halaman bila data gagal dibaca) sebelum menyamakan data.</Alert>}
            <Alert tone="warning">{diff.remove.length} tenant dihapus · {diff.release.length} penempatan dilepas/disusun ulang · {diff.repAdd.length} perwakilan ditambah · {diff.repDelete.length} perwakilan dihapus{diff.kept.length ? ` · ${diff.kept.length} tidak ada di file tetapi dipertahankan` : ''}</Alert>
            {diff.remove.length + diff.kept.length > 0 && <details className="rounded-lg border border-rose-200 p-3 text-sm"><summary className="cursor-pointer font-medium text-rose-700">Tidak ada di file: {diff.remove.length} akan dihapus, {diff.kept.length} dipertahankan</summary>
              <p className="mt-2 text-slate-600">Hilangkan centang pada tenant yang barcodenya sudah Anda kirim sendiri (unduh/kirim manual tidak tercatat di sistem).</p>
              <ul className="mt-2 max-h-60 overflow-auto">{[...diff.remove, ...diff.kept].sort((a, z) => a.company_name.localeCompare(z.company_name)).map(t => { const locked = view!.sent.has(t.id) || (!keep.has(t.id) && diff.kept.some(k => k.id === t.id)); return <li key={t.id}><label className="flex gap-2 py-0.5"><input type="checkbox" disabled={locked} checked={diff.remove.some(r => r.id === t.id)} onChange={() => setKeep(old => { const n = new Set(old); if (!n.delete(t.id)) n.add(t.id); return n })} /> {t.company_name}{locked && <span className="text-slate-500">({view!.sent.has(t.id) ? 'sudah dikirim' : 'sudah check-in'})</span>}</label></li> })}</ul></details>}
          </div>}
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Perusahaan</th><th className="th">Kontak</th><th className="th">Jabatan</th><th className="th">Email</th><th className="th">WhatsApp</th><th className="th">Perwakilan</th><th className="th">Meja</th><th className="th">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map(r => <tr key={r.line} className={r.state === 'error' || r.state === 'duplicate' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td font-medium">{r.company || '-'}</td><td className="td">{r.contact}</td><td className="td">{r.position}</td><td className="td">{r.email}</td><td className="td">{r.wa}</td><td className="td">{r.reps.join(', ')}</td><td className="td whitespace-nowrap">{r.table}</td>
              <td className="td">{r.state === 'valid' ? <><Badge tone="green">Siap (baru)</Badge>{r.reason && <div className="text-xs text-amber-600">{r.reason}</div>}</> : <Badge tone={r.state === 'error' ? 'red' : r.state === 'update' ? 'indigo' : 'amber'}>{r.reason}</Badge>}</td></tr>)}</tbody></table></div>
          {resv.length > 0 && <div className="mt-4"><h3 className="mb-2 text-sm font-semibold">Tempat cadangan ({resv.length} meja)</h3>
            <div className="max-h-60 overflow-auto rounded-lg border border-slate-200"><table className="min-w-full text-sm"><thead className="sticky top-0 bg-slate-50"><tr><th className="th">Baris</th><th className="th">Meja</th><th className="th">Jumlah</th><th className="th">Status</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{resv.map((r, i) => <tr key={i} className={r.state !== 'valid' ? 'bg-slate-50 text-slate-500' : ''}><td className="td">{r.line}</td><td className="td">{r.table || '-'}</td><td className="td">{r.count || '-'}</td><td className="td"><Badge tone={r.state === 'valid' ? 'amber' : r.state === 'skip' ? 'gray' : 'red'}>{r.reason}</Badge></td></tr>)}</tbody></table></div></div>}
          <div className="mt-4 flex justify-end"><button className="btn btn-primary" disabled={blocked || (!todo.length && !rvOk.length && !syncChanges)} onClick={() => void doImport()}>{diff?.remove.length ? `Hapus ${diff.remove.length} · ` : ''}Proses {todo.length} tenant{rvOk.length ? ` + cadangan ${rvOk.length} meja` : ''}</button></div>
        </Section>}
        {result && <Section title="3. Hasil import">
          <div className="mb-3 grid grid-cols-2 gap-3 text-center sm:grid-cols-3 lg:grid-cols-6"><div className="rounded-lg bg-slate-50 p-3"><div className="text-2xl font-semibold">{result.total}</div><div className="text-xs text-slate-500">Total baris</div></div>
            <div className="rounded-lg bg-emerald-50 p-3"><div className="text-2xl font-semibold text-emerald-700">{result.ok}</div><div className="text-xs text-emerald-700">Tenant baru</div></div>
            <div className="rounded-lg bg-brand-50 p-3"><div className="text-2xl font-semibold text-brand-700">{result.updated}</div><div className="text-xs text-brand-700">Diperbarui</div></div>
            <div className="rounded-lg bg-sky-50 p-3"><div className="text-2xl font-semibold text-sky-700">{result.seated}</div><div className="text-xs text-sky-700">Orang ditempatkan</div></div>
            <div className="rounded-lg bg-amber-50 p-3"><div className="text-2xl font-semibold text-amber-700">{result.reserved}</div><div className="text-xs text-amber-700">Tempat cadangan</div></div>
            <div className="rounded-lg bg-rose-50 p-3"><div className="text-2xl font-semibold text-rose-700">{result.failed.length}</div><div className="text-xs text-rose-700">Gagal / dilewati</div></div></div>
          {result.removed > 0 && <p className="mb-3 text-sm text-rose-700">{result.removed} tenant yang tidak ada di file telah dihapus.</p>}
          {result.failed.length > 0 && <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 text-sm">{result.failed.map((f, i) => <li key={i} className="px-3 py-1.5">{f.line ? `Baris ${f.line} · ` : ''}<b>{f.name || '(kosong)'}</b> — {f.reason}</li>)}</ul>}
          <div className="mt-4 flex gap-2"><Link to="/app/tenant" className="btn btn-primary">Lihat Data Tenant</Link><Link to="/app/seating" className="btn btn-secondary">Lihat Denah</Link></div>
        </Section>}
      </div>
    </>
  )
}
