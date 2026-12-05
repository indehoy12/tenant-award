import { useState } from 'react'
import { Download, Link2, Sparkles } from 'lucide-react'
import { callFn } from '../lib/api'
import { downloadBlob } from '../lib/utils'
import { useTenants } from '../lib/data'
import { qrPng, reveal } from './InvitationList'
import { getLink, useLinkPrefetch } from '../lib/links'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, Badge, PageHeader, useUI } from '../components/ui'
import type { TenantRow } from '../lib/types'

export default function GenerateQR() {
  const ui = useUI(), q = useTenants()
  const [sel, setSel] = useState<Set<string>>(new Set())
  const all = q.data || []
  useLinkPrefetch(all.flatMap(t => t.invitations?.filter(i => i.is_active) || []))
  const hasInv = (t: TenantRow) => !!t.invitations?.some(i => i.is_active)
  const pending = all.filter(t => !hasInv(t))
  const generate = async (ids?: string[]) => {
    const n = ids ? ids.length : pending.length; if (!n) return void ui.notify({ type: 'info', title: 'Tidak ada yang perlu dibuat', text: 'Semua tenant sudah memiliki undangan.' })
    if (!await ui.confirm({ title: 'Generate undangan dan QR Code?', text: <>{n} tenant akan dibuatkan undangan dengan QR Code unik. Pembuatan tidak otomatis mengirim apa pun.</>, okLabel: 'Generate' })) return
    const r = await ui.run(() => callFn<{ created: number; skipped: number; failed: number; errors: string[] }>('invitations', ids ? { action: 'generate', tenantIds: ids } : { action: 'generate', all: true }), { loading: 'Membuat undangan…' })
    if (!r) return
    setSel(new Set()); void q.reload()
    void ui.notify({ type: r.failed ? 'warning' : 'success', sticky: !!r.failed, title: 'Generate selesai', text: <>{r.created} undangan dibuat{r.skipped ? `, ${r.skipped} dilewati (sudah ada)` : ''}{r.failed ? `, ${r.failed} gagal: ${r.errors.join('; ')}` : ''}.</> })
  }
  const copy = async (t: TenantRow) => {
    const inv = t.invitations?.find(i => i.is_active); if (!inv) return
    let it; try { it = await getLink(inv, { action: 'salin_tautan', text: `Menyalin tautan ${t.company_name}` }) } catch { return void ui.error('Tautan tidak dapat diambil.') }
    try { await navigator.clipboard.writeText(it.link); void ui.success('Tautan undangan disalin', t.company_name) } catch { void ui.notify({ type: 'info', sticky: true, title: 'Salin tautan', text: <span className="break-all select-all text-xs">{it.link}</span> }) }
  }
  const zip = async () => {
    const ids = all.flatMap(t => t.invitations?.filter(i => i.is_active).map(i => i.id) || []); if (!ids.length) return void ui.error('Belum ada undangan untuk diunduh.')
    await ui.run(async () => {
      const JSZip = (await import('jszip')).default, z = new JSZip()
      for (let i = 0; i < ids.length; i += 100) for (const it of await reveal(ids.slice(i, i + 100))) z.file(`QR-${it.code}-${it.company_name.replace(/[^\w-]+/g, '_').slice(0, 40)}.png`, (await qrPng(it.token)).split(',')[1], { base64: true })
      downloadBlob(await z.generateAsync({ type: 'blob' }), 'qr-code-tenant.zip'); return true
    }, { loading: `Menyiapkan ${ids.length} QR Code…`, success: 'ZIP QR Code diunduh' })
  }
  const cols: Column<TenantRow>[] = [
    { key: 'company_name', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium">{r.company_name}</div><div className="text-xs text-slate-500">{r.contact_name || '-'}</div></> },
    { key: 'st', header: 'Undangan', sort: r => hasInv(r) ? 1 : 0, render: r => hasInv(r) ? <Badge tone="green">{r.invitations.find(i => i.is_active)!.invitation_code}</Badge> : <Badge tone="amber">Belum dibuat</Badge> },
  ]
  return <>
    <PageHeader title="Link & QR Code" subtitle={pending.length ? `${pending.length} dari ${all.length} tenant belum memiliki tautan.` : `Semua ${all.length} tenant sudah memiliki tautan undangan dan QR Code.`} actions={<>
      <button className="btn btn-secondary" onClick={() => void zip()}><Download size={16} /> Unduh semua QR (ZIP)</button>
      <button className="btn btn-primary" disabled={!pending.length} onClick={() => void generate()}><Sparkles size={16} /> Buat untuk yang belum ({pending.length})</button></>} />
    <div className="mb-4"><Alert tone="info">Tenant baru (input manual maupun import) <b>otomatis</b> mendapat tautan + QR Code. Email dan WhatsApp bersifat opsional; tautan bisa disalin dan dibagikan manual. QR hanya berisi token acak yang aman (tanpa data pribadi tenant). Database menyimpan hash token; token dibentuk ulang oleh server saat undangan dikirim atau QR diunduh.</Alert></div>
    <DataTable rows={all} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} selectable selected={sel} onSelect={setSel} searchText={r => `${r.company_name} ${r.contact_name || ''}`}
      filterFn={undefined} toolbar={<button className="btn btn-primary btn-sm" disabled={!sel.size} onClick={() => void generate([...sel].filter(id => pending.some(t => t.id === id)))}>Generate terpilih ({[...sel].filter(id => pending.some(t => t.id === id)).length})</button>}
      initialSort={{ key: 'st', dir: 'asc' }} empty="Belum ada tenant."
      actions={r => hasInv(r) ? <button className="btn btn-secondary btn-sm" onClick={() => void copy(r)}><Link2 size={14} /> Salin tautan</button> : null} />
  </>
}
