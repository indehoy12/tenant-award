import { useEffect, useState } from 'react'
import { callFn } from '../lib/api'

interface Guest { name: string; checked_in_at: string | null; checked_in_by?: string; rsvp?: string; company?: string }
const wib = (s: string) => new Date(s).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })

export default function GolfReport() {
  const [list, setList] = useState<Guest[] | null>(null), [err, setErr] = useState('')
  useEffect(() => { callFn('golf', { action: 'list' }).then(r => setList(r.guests)).catch(e => setErr(e.message)) }, [])
  if (!list) return <p>{err || 'Memuat…'}</p>
  const hadir = list.filter(g => g.checked_in_at).length
  const rows = list.map((g, i) => [i + 1, g.name, g.checked_in_at ? 'Hadir' : 'Belum hadir', g.checked_in_at ? wib(g.checked_in_at) : '', g.checked_in_by || '', g.rsvp === 'ikut' ? 'Ikut' : g.rsvp === 'tidak' ? 'Tidak ikut' : '', g.company || ''])
  const head = ['No', 'Nama Tamu', 'Status', 'Waktu Check-in (WIB)', 'Petugas', 'Konfirmasi', 'Perusahaan/Divisi']
  const download = async () => {
    try {
      const { default: ExcelJS } = await import('exceljs')
      const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Kehadiran Golf')
      ws.addRow(['IBEX 2026 Executive Golf Networking · Sabtu, 12 Desember 2026'])
      ws.addRow([`Diundang: ${list.length} · Hadir: ${hadir} · Belum hadir: ${list.length - hadir}`])
      ws.addRow([])
      ws.addRow(head).font = { bold: true }
      ws.addRows(rows)
      ;[6, 36, 14, 24, 24, 14, 30].forEach((w, i) => { ws.getColumn(i + 1).width = w })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()]))
      a.download = 'Laporan Golf IBEX 2026.xlsx'; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } catch (e) { setErr((e as Error).message) }
  }
  return <div className="space-y-4">
    <h1 className="text-xl font-semibold">Laporan Golf · 12 Des 2026</h1>
    <p>Diundang {list.length} · Hadir {hadir} · Belum hadir {list.length - hadir}</p>
    <button className="btn btn-primary" onClick={() => void download()}>Unduh Excel</button>
    {err && <p className="text-rose-600">{err}</p>}
    <div className="card overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr>{head.map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody className="divide-y">{rows.map(r => <tr key={r[0]}>{r.map((v, i) => <td key={i} className="p-2">{v}</td>)}</tr>)}</tbody>
    </table></div>
  </div>
}
