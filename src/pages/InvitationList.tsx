import { useEffect, useState } from 'react'
import { Download, FileText, FolderArchive, Link2, QrCode, RefreshCcw } from 'lucide-react'
import QRCode from 'qrcode'
import { callFn } from '../lib/api'
import { downloadBlob, fmtDateTime, slug } from '../lib/utils'
import { useTenants } from '../lib/data'
import { useEvent } from '../lib/event'
import { useSeating } from '../lib/seating'
import { getLink, useLinkPrefetch, type LinkItem } from '../lib/links'
import { buildInvitationPdf, pdfFileName } from '../lib/invitationPdf'
import type { Invitation, TenantRow } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Modal, PageHeader, SendBadge, useUI } from '../components/ui'

export interface RevealItem { id: string; code: string; company_name: string; token: string; link: string }
export const reveal = async (ids: string[]) => (await callFn<{ items: RevealItem[] }>('invitations', { action: 'reveal', ids })).items
/** PNG QR berisi token saja (tanpa data pribadi tenant) */
export const qrPng = (token: string) => QRCode.toDataURL(token, { width: 700, margin: 2, errorCorrectionLevel: 'M' })
export const downloadQr = async (it: RevealItem) => { const d = await qrPng(it.token); downloadBlob(await (await fetch(d)).blob(), `QR-${it.code}-${slug(it.company_name)}.png`) }

type Row = TenantRow & { inv: Invitation }

function QrModal({ item, onClose }: { item: RevealItem; onClose: () => void }) {
  const [img, setImg] = useState('')
  useEffect(() => { void qrPng(item.token).then(setImg) }, [item])
  const ui = useUI()
  const copy = async () => { try { await navigator.clipboard.writeText(item.link); void ui.success('Tautan disalin') } catch { void ui.error('Tidak bisa menyalin otomatis. Salin tautan secara manual.') } }
  return <Modal title={`QR · ${item.company_name}`} size="sm" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={() => void copy()}><Link2 size={16} /> Salin tautan</button><button className="btn btn-primary" onClick={() => void downloadQr(item)}><Download size={16} /> Unduh PNG</button></>}>
    <div className="flex flex-col items-center gap-2">{img ? <img src={img} alt="QR Code undangan" className="h-64 w-64 rounded-lg border border-slate-200" /> : <div className="skel h-64 w-64" />}
      <div className="rounded-md bg-slate-100 px-3 py-1 font-mono text-sm font-semibold">{item.code}</div>
      <a className="break-all text-center text-xs text-brand-700 underline" href={item.link} target="_blank" rel="noreferrer">{item.link}</a></div>
  </Modal>
}

export default function InvitationList() {
  const ui = useUI(), q = useTenants(), { event } = useEvent(), seating = useSeating()
  const [qr, setQr] = useState<RevealItem | null>(null)
  const rows: Row[] = (q.data || []).flatMap(t => { const i = t.invitations?.find(x => x.is_active); return i ? [{ ...t, inv: i }] : [] })
  useLinkPrefetch(rows.map(r => r.inv))   // tautan dimuat di latar belakang: QR, salin, dan PDF langsung siap
  const show = async (r: Row) => { try { setQr({ ...await getLink(r.inv, { action: 'unduh_qr', text: `Melihat QR ${r.company_name}` }), company_name: r.company_name }) } catch (e) { void ui.error((e as Error).message) } }
  const pdfOf = (r: Row, it: LinkItem) => buildInvitationPdf({ guest: r.contact_name?.trim() || 'Valued Guest', position: r.position, company: r.company_name, token: it.token, code: it.code, mapsUrl: event?.google_maps_url,
    seats: (seating.tenant.get(r.id) || []).filter(x => x.kind === 'assigned').map(x => ({ table: x.table_no, seat: x.seat_no })) })
  const pdf = async (r: Row) => {
    if (seating.loading) return void ui.error('Data meja & kursi masih dimuat. Coba lagi sebentar.')
    const ok = await ui.run(async () => { const it = await getLink(r.inv, { action: 'unduh_qr', text: `Mengunduh PDF undangan ${r.company_name}` }); downloadBlob(new Blob([await pdfOf(r, it) as BlobPart], { type: 'application/pdf' }), pdfFileName(r.company_name)); return true }, { loading: 'Membuat PDF…', success: 'PDF undangan diunduh' }); void ok
  }
  const pdfZip = async () => {
    if (!rows.length) return void ui.error('Belum ada undangan untuk diunduh.')
    if (seating.loading) return void ui.error('Data meja & kursi masih dimuat. Coba lagi sebentar.')
    await ui.run(async () => {
      const JSZip = (await import('jszip')).default, z = new JSZip(), by = new Map(rows.map(r => [r.inv.id, r])), used = new Set<string>()
      for (let i = 0; i < rows.length; i += 50) for (const it of await reveal(rows.slice(i, i + 50).map(r => r.inv.id))) {
        const r = by.get(it.id); if (!r) continue
        let name = pdfFileName(r.company_name); if (used.has(name)) name = name.replace(/\.pdf$/, `-${it.code}.pdf`); used.add(name)
        z.file(name, await pdfOf(r, it))
      }
      downloadBlob(await z.generateAsync({ type: 'blob' }), 'undangan-pdf-tenant.zip'); return true
    }, { loading: `Membuat ${rows.length} PDF…`, success: 'ZIP PDF undangan diunduh' })
  }
  const regen = async (r: Row) => {
    if (!await ui.confirm({ title: 'Buat ulang QR Code?', danger: true, okLabel: 'Buat ulang', text: <>QR dan tautan lama milik <b>{r.company_name}</b> tidak akan berlaku lagi, dan status pengiriman direset. Kirim ulang undangan setelahnya.</> })) return
    const ok = await ui.run(async () => { await callFn('invitations', { action: 'regenerate', invitationId: r.inv.id }); return true }, { loading: 'Membuat ulang…', success: 'QR dibuat ulang' }); if (ok) void q.reload()
  }
  const cols: Column<Row>[] = [
    { key: 'code', header: 'Kode', sort: r => r.inv.invitation_code, render: r => <span className="font-mono text-xs font-semibold">{r.inv.invitation_code}</span> },
    { key: 'tenant', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium">{r.company_name}</div><div className="text-xs text-slate-500">{r.contact_name || '-'}{r.position ? ` · ${r.position}` : ''}</div></> },
    { key: 'em', header: 'Email', render: r => <SendBadge status={r.inv.email_status} channel="email" /> },
    { key: 'wa', header: 'WhatsApp', render: r => <SendBadge status={r.inv.whatsapp_status} channel="whatsapp" /> },
    { key: 'cr', header: 'Dibuat', sort: r => r.inv.created_at, render: r => <span className="text-xs text-slate-500">{fmtDateTime(r.inv.created_at)}</span> },
  ]
  return <>
    <PageHeader title="Daftar Undangan" subtitle="Satu tenant memiliki satu undangan digital dan satu QR Code unik." actions={<button className="btn btn-secondary" onClick={() => void pdfZip()}><FolderArchive size={16} /> Unduh semua PDF (ZIP)</button>} />
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => `${r.company_name} ${r.contact_name || ''} ${r.inv.invitation_code}`} searchPlaceholder="Cari tenant atau kode…" initialSort={{ key: 'tenant', dir: 'asc' }}
      empty="Belum ada undangan. Buat di menu Generate QR Code."
      actions={r => <><button className="btn btn-secondary btn-sm" onClick={() => void show(r)}><QrCode size={14} /> QR</button><button className="btn btn-secondary btn-sm" title="Unduh PDF undangan personal" onClick={() => void pdf(r)}><FileText size={14} /> PDF</button><button className="btn btn-ghost btn-sm text-rose-600" title="Buat ulang QR" aria-label={`Buat ulang QR ${r.company_name}`} onClick={() => void regen(r)}><RefreshCcw size={14} /></button></>} />
    {qr && <QrModal item={qr} onClose={() => setQr(null)} />}
  </>
}
