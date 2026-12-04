import { useRef, useState } from 'react'
import { Copy, Link2, Mail, MessageCircle, Send, Square } from 'lucide-react'
import { callFn } from '../lib/api'
import { useKeepAwake } from '../lib/hooks'
import { validEmail, validWa, wait } from '../lib/utils'
import { useSettings, useTenants } from '../lib/data'
import type { Invitation, TenantRow } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, PageHeader, SendBadge, useUI } from '../components/ui'
import { useEvent } from '../lib/event'
import { dateEn, time12 } from '../components/Brand'
import { reveal } from './InvitationList'

type Row = TenantRow & { inv: Invitation }
type Ch = 'email' | 'wa'

export default function Distribution() {
  const ui = useUI(), q = useTenants(), st = useSettings(), { event: ev } = useEvent()
  const [sel, setSel] = useState<Set<string>>(new Set()), [busy, setBusy] = useState<string | null>(null), [prog, setProg] = useState<{ ch: Ch; i: number; n: number; fail: number; info: string } | null>(null)
  // Pengiriman massal bisa dikirim bertahap (per kelompok dengan jeda), supaya lebih kecil kemungkinan masuk Spam / dibatasi - sama seperti sistem seminar.
  const [ukuran, setUkuran] = useState('10'), [jeda, setJeda] = useState('3')
  const stop = useRef(false)
  useKeepAwake(!!prog)
  const rows: Row[] = (q.data || []).flatMap(t => { const i = t.invitations?.find(x => x.is_active); return i ? [{ ...t, inv: i }] : [] })
  const ok = (r: Row, ch: Ch) => ch === 'email' ? validEmail(r.company_email || '') : validWa(r.whatsapp_number || '')
  // Email dikirim dulu. WhatsApp menyusul setelah email terkirim; tenant tanpa email valid tidak menunggu (WhatsApp-nya membawa undangan penuh).
  const emailSent = (r: Row) => r.inv.email_status === 'diterima'
  const waSiap = (r: Row) => ok(r, 'wa') && (!ok(r, 'email') || emailSent(r))
  const todoEm = rows.filter(r => ok(r, 'email') && !emailSent(r))
  const todoWa = rows.filter(r => ok(r, 'wa') && r.inv.whatsapp_status !== 'diterima' && waSiap(r))
  const menungguEmail = rows.filter(r => ok(r, 'wa') && r.inv.whatsapp_status !== 'diterima' && !waSiap(r)).length

  const sendOne = (r: Row, ch: Ch) => callFn<{ via?: string; note?: string }>('distribute', { action: ch, invitationId: r.inv.id })
  const single = async (r: Row, ch: Ch) => {
    setBusy(r.id + ch)
    const res = await ui.run(() => sendOne(r, ch), { loading: ch === 'email' ? 'Mengirim email…' : 'Mengirim WhatsApp…', success: 'Permintaan terkirim', successText: ch === 'email' ? 'Email diterima penyedia SMTP (belum tentu sudah dibaca).' : 'Permintaan diterima Fonnte (belum tentu sudah dibaca).' })
    setBusy(null); void q.reload()
    if (res?.via === 'fonnte-arahan-email') void ui.notify({ type: 'info', title: 'WhatsApp arahan ke email', text: 'Peserta menerima pesan singkat yang mengarahkan ke emailnya, beserta tautan undangan.' })
    else if (res?.note) void ui.notify({ type: 'warning', title: 'Catatan', text: `Gambar QR ditolak (${res.note}); dikirim sebagai teks + tautan.` })
  }
  const bulk = async (ch: Ch) => {
    const nama = ch === 'email' ? 'email' : 'WhatsApp'
    const dipilih = rows.filter(r => sel.has(r.id)).filter(r => ok(r, ch))
    const targets = sel.size ? (ch === 'wa' ? dipilih.filter(waSiap) : dipilih) : ch === 'email' ? todoEm : todoWa
    if (!targets.length) return void ui.notify({ type: 'info', title: 'Tidak ada target', text: sel.size ? (ch === 'wa' && dipilih.length ? 'Tenant terpilih menunggu emailnya terkirim lebih dulu.' : 'Tenant terpilih tidak memiliki kontak valid.') : ch === 'wa' && menungguEmail ? `${menungguEmail} tenant menunggu emailnya terkirim lebih dulu.` : 'Semua tenant sudah menerima atau tidak memiliki kontak valid.' })
    const delay = (ch === 'email' ? st.data?.mail_delay_seconds : st.data?.wa_delay_seconds) ?? 10
    const uk = Math.floor(Number(ukuran)) > 0 ? Math.floor(Number(ukuran)) : Infinity, mnt = Math.max(0, Number(jeda) || 0), kel = Number.isFinite(uk) ? Math.ceil(targets.length / uk) : 1
    const est = Math.ceil((targets.length * delay + (kel - 1) * mnt * 60) / 60)
    if (!await ui.confirm({ title: `Kirim ${nama} ke ${targets.length} tenant?`, okLabel: 'Mulai kirim', text: <>{kel > 1 ? `Dikirim bertahap: ${uk} tenant per kelompok, jeda ${mnt} menit antar kelompok (${kel} kelompok). ` : ''}Jeda ±{delay} detik per pesan, perkiraan sekitar {est} menit. <b>Jangan menutup halaman ini</b> selama proses berjalan; Anda dapat menekan Hentikan kapan saja.</> })) return
    stop.current = false; let fail = 0
    const tunggu = async (ms: number, pesan: (d: number) => string, i: number) => { for (let d = Math.ceil(ms / 1000); d > 0 && !stop.current; d--) { setProg({ ch, i: i + 1, n: targets.length, fail, info: pesan(d) }); await wait(1000) } }
    for (let i = 0; i < targets.length; i++) {
      if (stop.current) break
      setProg({ ch, i: i + 1, n: targets.length, fail, info: '' })
      try { await sendOne(targets[i], ch) } catch { fail++ }
      await q.reload().catch(() => {})
      if (i < targets.length - 1 && !stop.current) {
        if (kel > 1 && (i + 1) % uk === 0) await tunggu(mnt * 60 * 1000, d => `Kelompok berikutnya dalam ${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}.`, i)
        else await tunggu(delay * 1000 * (0.8 + Math.random() * 0.4), d => `Berikutnya dalam ${d} detik.`, i)
      }
    }
    const done = stop.current; setProg(null); setSel(new Set()); void q.reload()
    void ui.notify({ type: fail ? 'warning' : 'success', sticky: !!fail, title: done ? 'Pengiriman dihentikan' : 'Pengiriman selesai', text: <>{fail ? `${fail} gagal — lihat statusnya di tabel, lalu kirim ulang.` : 'Semua permintaan pengiriman berhasil diterima penyedia.'}</> })
  }
  const col = (key: string, header: string, ch: Ch): Column<Row> => ({ key, header, render: r => <div className="space-y-0.5"><div className="max-w-[210px] truncate text-xs text-slate-600">{(ch === 'email' ? r.company_email : r.whatsapp_number) || <span className="text-slate-400">tidak ada</span>}</div><SendBadge status={ch === 'email' ? r.inv.email_status : r.inv.whatsapp_status} channel={ch === 'email' ? 'email' : 'whatsapp'} /></div> })
  const cols: Column<Row>[] = [
    { key: 't', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium">{r.company_name}</div><div className="text-xs text-slate-500">{r.contact_name || '-'} · <span className="font-mono">{r.inv.invitation_code}</span></div></> },
    col('em', 'Email', 'email'), col('wa', 'WhatsApp', 'wa'),
  ]
  /** Distribusi manual: salin tautan / pesan siap tempel (untuk tenant tanpa email & WhatsApp, atau dibagikan lewat PIC). */
  const copy = async (r: Row, withMsg: boolean) => {
    const it = await ui.run(async () => (await reveal([r.inv.id]))[0], { loading: 'Mengambil tautan…', silent: true }); if (!it) return void ui.error('Tautan tidak dapat diambil.')
    const venue = [ev?.venue_name, ...(ev?.venue_address || '').split(/\r?\n/)].map(x => x?.trim()).filter(Boolean).join('\n')
    const text = withMsg ? [`Dear ${r.contact_name?.trim() || 'Valued Guest'},`, '', [r.position?.trim(), r.company_name].filter(Boolean).join('\n'), '', 'We are delighted to invite you to join us for the Industropolis Batang Tenant Excellence Awards 2026 Gala Dinner.', '',
      ...(ev?.event_date ? [dateEn(ev.event_date), ''] : []), ...(ev?.start_time ? [`Registration opens at ${time12(ev.start_time)} WIB.`, ''] : []), ...(venue ? [venue, ''] : []),
      'Please access your official invitation and registration QR Code through the following link:', '', it.link, '', 'Please present your QR Code at the registration desk upon arrival.', '', 'We look forward to welcoming you.', '', 'Best regards,', 'IBEX 2026 Committee'].join('\n') : it.link
    try { await navigator.clipboard.writeText(text); void ui.success(withMsg ? 'Pesan undangan disalin' : 'Tautan disalin', r.company_name) } catch { void ui.notify({ type: 'info', sticky: true, title: 'Salin manual', text: <textarea readOnly className="input h-48 text-xs" value={text} onFocus={e => e.currentTarget.select()} /> }) }
  }
  const disabled = !!prog
  return <>
    <PageHeader title="Distribusi Undangan" subtitle="Kirim undangan lewat email (Gmail SMTP) dan WhatsApp (Fonnte). Kirim email dulu; WhatsApp menyusul setelah email terkirim." actions={<>
      <button className="btn btn-primary" disabled={disabled} onClick={() => void bulk('email')}><Mail size={16} /> Email {sel.size ? `terpilih (${sel.size})` : `yang belum (${todoEm.length})`}</button>
      <button className="btn btn-success" disabled={disabled} title={menungguEmail ? `${menungguEmail} menunggu email terkirim` : undefined} onClick={() => void bulk('wa')}><MessageCircle size={16} /> WhatsApp {sel.size ? `terpilih (${sel.size})` : `yang belum (${todoWa.length})`}</button></>} />
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="kirim-ukuran">Per kelompok (tenant)</label><input id="kirim-ukuran" className="input !w-36" type="number" min={1} inputMode="numeric" placeholder="semua" value={ukuran} disabled={disabled} onChange={e => setUkuran(e.target.value)} /></div>
        <div><label className="label" htmlFor="kirim-jeda">Jeda kelompok (menit)</label><input id="kirim-jeda" className="input !w-36" type="number" min={0} inputMode="numeric" value={jeda} disabled={disabled} onChange={e => setJeda(e.target.value)} /></div></div>
      <Alert tone="info">Tenant dengan email valid menerima undangan lengkap + QR lewat email; WhatsApp-nya hanya pesan singkat yang mengarahkan ke email beserta tautan undangan. Tenant tanpa email valid menerima undangan penuh lewat WhatsApp. Email dan WhatsApp bersifat opsional: tenant tanpa keduanya cukup dibagikan manual lewat tombol Tautan / Pesan. Status "Diterima penyedia" hanya berarti permintaan berhasil diteruskan, bukan bukti pesan sudah dibaca. Fonnte bukan API resmi WhatsApp Business: kirim bertahap dan jangan sekaligus dari nomor yang baru dipakai.</Alert>
      {prog && <Alert tone="warning"><div className="flex flex-wrap items-center justify-between gap-2"><span><Send size={14} className="mr-1 inline" />Mengirim {prog.ch === 'email' ? 'email' : 'WhatsApp'} {prog.i} / {prog.n} · gagal {prog.fail}. {prog.info} Jangan tutup halaman ini.</span>
        <button className="btn btn-danger btn-sm" onClick={() => { stop.current = true }}><Square size={12} /> Hentikan</button></div></Alert>}
    </div>
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading && !q.data} error={q.error} onRetry={q.reload} selectable selected={sel} onSelect={setSel}
      searchText={r => `${r.company_name} ${r.contact_name || ''} ${r.inv.invitation_code} ${r.company_email || ''}`} initialSort={{ key: 't', dir: 'asc' }} empty="Belum ada undangan. Tambahkan tenant atau buat di menu Link & QR Code."
      actions={r => <>
        <button className="btn btn-secondary btn-sm" disabled={disabled || busy === r.id + 'email' || !ok(r, 'email')} title={ok(r, 'email') ? 'Kirim / kirim ulang email' : 'Email tenant kosong atau tidak valid'} onClick={() => void single(r, 'email')}><Mail size={14} /> Email</button>
        <button className="btn btn-secondary btn-sm" disabled={disabled || busy === r.id + 'wa' || !ok(r, 'wa')} title={ok(r, 'wa') ? 'Kirim / kirim ulang WhatsApp' : 'Nomor WhatsApp kosong atau tidak valid'} onClick={() => void single(r, 'wa')}><MessageCircle size={14} /> WA</button>
        <button className="btn btn-ghost btn-sm" title="Salin tautan undangan" aria-label={`Salin tautan ${r.company_name}`} onClick={() => void copy(r, false)}><Link2 size={14} /></button>
        <button className="btn btn-ghost btn-sm" title="Salin pesan undangan siap tempel" aria-label={`Salin pesan ${r.company_name}`} onClick={() => void copy(r, true)}><Copy size={14} /></button></>} />
  </>
}
