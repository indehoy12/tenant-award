import { useEffect, useState } from 'react'
import { Download, FileText, FolderArchive, Link2, QrCode } from 'lucide-react'
import QRCode from 'qrcode'
import { callFn } from '../../lib/api'
import { downloadBlob, slug } from '../../lib/utils'
import { downloadGolf, golfPdf } from '../../lib/golfPdf'
import { guestKey, guestLink, useGolfGuests, type GolfGuest } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Modal, PageHeader, useUI } from '../../components/ui'

const qrPng = (g: GolfGuest) => QRCode.toDataURL(guestLink(g), { width: 700, margin: 2, errorCorrectionLevel: 'M' })

function QrModal({ g, onClose }: { g: GolfGuest; onClose: () => void }) {
  const ui = useUI(), [img, setImg] = useState('')
  useEffect(() => { void qrPng(g).then(setImg) }, [g])
  const copy = async () => { try { await navigator.clipboard.writeText(guestLink(g)); void ui.success('Tautan disalin', guestLink(g)) } catch { void ui.error('Tidak bisa menyalin otomatis.') } }
  return <Modal title={`QR · ${g.name}`} size="sm" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={() => void copy()}><Link2 size={16} /> Salin tautan</button>
    <button className="btn btn-primary" disabled={!img} onClick={async () => downloadBlob(await (await fetch(img)).blob(), `QR-Golf-${slug(g.name)}.png`)}><Download size={16} /> Unduh PNG</button></>}>
    <div className="flex flex-col items-center gap-2">{img ? <img src={img} alt="QR undangan golf" className="h-64 w-64 rounded-lg border border-slate-200" /> : <div className="skel h-64 w-64" />}
      <div className="text-center text-sm"><b>{g.name}</b>{(g.position || g.company) && <div className="text-xs text-slate-500">{[g.position, g.company].filter(Boolean).join(' · ')}</div>}</div>
      <a className="break-all text-center text-xs text-brand-700 underline" href={guestLink(g)} target="_blank" rel="noreferrer">{guestLink(g)}</a></div>
  </Modal>
}

export default function GolfInvitations() {
  const ui = useUI(), q = useGolfGuests(), [qr, setQr] = useState<GolfGuest | null>(null), [f, setF] = useState('')
  const rows = q.data || []
  const mark = (g: GolfGuest, channel: 'link' | 'pdf') => void callFn('golf', { action: 'mark_sent', id: g.id, channel }).then(() => q.reload()).catch(() => {})
  const pdf = async (g: GolfGuest) => { if (await ui.run(async () => { await downloadGolf(guestKey(g), g.name); return true }, { loading: 'Membuat PDF…', success: 'PDF undangan diunduh' })) mark(g, 'pdf') }
  const zip = async () => {
    const list = rows.filter(r => r.rsvp !== 'tidak'); if (!list.length) return void ui.error('Belum ada undangan untuk diunduh.')
    await ui.run(async () => {
      const JSZip = (await import('jszip')).default, z = new JSZip(), used = new Set<string>()
      for (const g of list) { let n = `Undangan Golf IBEX - ${slug(g.name)}.pdf`; if (used.has(n)) n = n.replace('.pdf', `-${g.id.slice(0, 4)}.pdf`); used.add(n); z.file(n, await golfPdf(guestKey(g), g.name)) }
      downloadBlob(await z.generateAsync({ type: 'blob' }), 'undangan-golf-pdf.zip'); return true
    }, { loading: `Membuat ${list.length} PDF…`, success: 'ZIP PDF undangan diunduh' })
  }
  const copy = async (g: GolfGuest) => { try { await navigator.clipboard.writeText(guestLink(g)); void ui.success('Tautan disalin', guestLink(g)); mark(g, 'link') } catch { void ui.error('Tidak bisa menyalin otomatis.') } }
  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Tamu', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{[r.position, r.company].filter(Boolean).join(' · ') || '-'}</div></> },
        { key: 'l', header: 'Tautan undangan', render: r => <span className="block max-w-[260px] truncate text-xs text-slate-500">{guestLink(r).replace(location.origin, '')}</span> },
  ]
  return <>
    <PageHeader title="Link & QR Code Golf" subtitle="Setiap tamu punya satu tautan undangan dan satu QR unik. Pengiriman ke tamu dilakukan di menu Distribusi Undangan." actions={<button className="btn btn-secondary" onClick={() => void zip()}><FolderArchive size={16} /> Unduh semua PDF (ZIP)</button>} />
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.position || ''}`} searchPlaceholder="Cari tamu…" filterFn={f ? (r => r.rsvp !== 'tidak') : undefined}
      filters={<label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={!!f} onChange={e => setF(e.target.checked ? '1' : '')} /> Sembunyikan yang tidak ikut</label>}
      empty="Belum ada tamu. Tambahkan di menu Data Tamu."
      actions={r => <><button className="btn btn-secondary btn-sm" onClick={() => setQr(r)}><QrCode size={14} /> QR</button>
        <button className="btn btn-secondary btn-sm" onClick={() => void pdf(r)}><FileText size={14} /> PDF</button>
        <button className="btn btn-ghost btn-sm" aria-label={`Salin tautan ${r.name}`} title="Salin tautan" onClick={() => void copy(r)}><Link2 size={14} /></button></>} />
    {qr && <QrModal g={qr} onClose={() => setQr(null)} />}
  </>
}
