import { useRef, useState } from 'react'
import { Copy, ExternalLink, Mail, MessageCircle, Send, Square } from 'lucide-react'
import { callFn } from '../../lib/api'
import { useKeepAwake } from '../../lib/hooks'
import { useSettings } from '../../lib/data'
import { validEmail, validWa, wait } from '../../lib/utils'
import { emailOf, waOf, golfStats, waText, waUrl, useGolfGuests, distOf, type GolfGuest } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Alert, PageHeader, SendBadge, StatCard, useUI } from '../../components/ui'

type Ch = 'email' | 'wa'

/** Distribusi undangan Golf, mengikuti Tenant Award: email dulu (undangan lengkap + QR), WhatsApp menyusul. */
export default function GolfDistribution() {
  const ui = useUI(), q = useGolfGuests(), st = useSettings()
  const [sel, setSel] = useState<Set<string>>(new Set()), [busy, setBusy] = useState<string | null>(null)
  const [prog, setProg] = useState<{ ch: Ch; i: number; n: number; fail: number; info: string } | null>(null), stop = useRef(false)
  // Kirim massal bisa bertahap (per kelompok dengan jeda) agar lebih kecil kemungkinan masuk Spam / dibatasi.
  const [ukuran, setUkuran] = useState('10'), [jeda, setJeda] = useState('3')
  useKeepAwake(!!prog)
  const rows = (q.data || []).filter(g => g.rsvp !== 'tidak'), s = golfStats(q.data || [])
  const ok = (g: GolfGuest, ch: Ch) => ch === 'email' ? validEmail(g.email || '') : validWa(g.wa || '')
  // Email dikirim dulu. WhatsApp menyusul setelah email terkirim; tamu tanpa email valid tidak menunggu (WhatsApp-nya membawa undangan penuh).
  const emailSent = (g: GolfGuest) => emailOf(g) === 'diterima'
  const waSiap = (g: GolfGuest) => ok(g, 'wa') && (!ok(g, 'email') || emailSent(g))
  const todoEm = rows.filter(g => ok(g, 'email') && !emailSent(g))
  const todoWa = rows.filter(g => ok(g, 'wa') && waOf(g) !== 'diterima' && waSiap(g))
  const menungguEmail = rows.filter(g => ok(g, 'wa') && waOf(g) !== 'diterima' && !waSiap(g)).length

  const sendOne = (g: GolfGuest, ch: Ch) => callFn('golf', { action: ch === 'email' ? 'send_email' : 'send_wa', id: g.id })
  const single = async (g: GolfGuest, ch: Ch) => {
    setBusy(g.id + ch)
    await ui.run(() => sendOne(g, ch), { loading: ch === 'email' ? 'Mengirim email…' : 'Mengirim WhatsApp…', success: 'Permintaan terkirim', successText: ch === 'email' ? 'Email diterima penyedia SMTP (belum tentu sudah dibaca).' : 'Permintaan diterima Fonnte (belum tentu sudah dibaca).' })
    setBusy(null); void q.reload()
  }
  const bulk = async (ch: Ch) => {
    const nama = ch === 'email' ? 'email' : 'WhatsApp'
    const dipilih = rows.filter(g => sel.has(g.id)).filter(g => ok(g, ch))
    const targets = sel.size ? (ch === 'wa' ? dipilih.filter(waSiap) : dipilih) : ch === 'email' ? todoEm : todoWa
    if (!targets.length) return void ui.notify({ type: 'info', title: 'Tidak ada target', text: sel.size ? (ch === 'wa' && dipilih.length ? 'Tamu terpilih menunggu emailnya terkirim lebih dulu.' : 'Tamu terpilih tidak memiliki kontak valid.') : ch === 'wa' && menungguEmail ? `${menungguEmail} tamu menunggu emailnya terkirim lebih dulu.` : 'Semua tamu sudah menerima atau tidak memiliki kontak valid.' })
    const delay = (ch === 'email' ? st.data?.mail_delay_seconds : st.data?.wa_delay_seconds) ?? 10
    const uk = Math.floor(Number(ukuran)) > 0 ? Math.floor(Number(ukuran)) : Infinity, mnt = Math.max(0, Number(jeda) || 0), kel = Number.isFinite(uk) ? Math.ceil(targets.length / uk) : 1
    const est = Math.ceil((targets.length * delay + (kel - 1) * mnt * 60) / 60)
    if (!await ui.confirm({ title: `Kirim ${nama} ke ${targets.length} tamu?`, okLabel: 'Mulai kirim', text: <>{kel > 1 ? `Dikirim bertahap: ${uk} tamu per kelompok, jeda ${mnt} menit antar kelompok (${kel} kelompok). ` : ''}Jeda ±{delay} detik per pesan, perkiraan sekitar {est} menit. <b>Jangan menutup halaman ini</b> selama proses berjalan; Anda dapat menekan Hentikan kapan saja.</> })) return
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
    void ui.notify({ type: fail ? 'warning' : 'success', sticky: !!fail, title: done ? 'Pengiriman dihentikan' : 'Pengiriman selesai', text: fail ? `${fail} gagal — lihat statusnya di tabel, lalu kirim ulang.` : 'Semua permintaan pengiriman berhasil diterima penyedia.' })
  }
  /** Distribusi manual: pesan siap tempel / buka WhatsApp sendiri; dicatat agar tidak terlewat. */
  const manual = (g: GolfGuest, channel: 'wa' | 'link') => void callFn('golf', { action: 'mark_sent', id: g.id, channel }).then(() => q.reload()).catch(() => {})
  const copyMsg = async (g: GolfGuest) => {
    try { await navigator.clipboard.writeText(waText(g)); void ui.success('Pesan undangan disalin', g.name); manual(g, 'link') }
    catch { void ui.notify({ type: 'info', sticky: true, title: 'Salin manual', text: <textarea readOnly className="input h-40 text-xs" value={waText(g)} onFocus={e => e.currentTarget.select()} /> }) }
  }

  const col = (key: string, header: string, ch: Ch): Column<GolfGuest> => ({ key, header, render: r => {
    const val = ch === 'email' ? r.email : r.wa, err = ch === 'email' ? r.email_error : r.wa_error, status = ch === 'email' ? emailOf(r) : waOf(r)
    return <div className="space-y-0.5"><div className="max-w-[210px] truncate text-xs text-slate-600">{val || <span className="text-slate-400">tidak ada</span>}{val && !ok(r, ch) && <span className="ml-1 text-rose-500">(tidak valid)</span>}</div>
      <SendBadge status={status} channel={ch === 'email' ? 'email' : 'whatsapp'} />
      {status === 'gagal' && err && <div className="max-w-[220px] truncate text-xs text-rose-600" title={err}>{err}</div>}</div>
  } })
  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Tamu', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{[r.position, r.company].filter(Boolean).join(' · ') || '-'}</div></> },
    col('em', 'Email', 'email'), col('wa', 'WhatsApp', 'wa'),
  ]
  const disabled = !!prog
  return <>
    <PageHeader title="Distribusi Undangan Golf" subtitle="Kirim undangan lewat email (Gmail SMTP) dan WhatsApp (Fonnte). Kirim email dulu; WhatsApp menyusul setelah email terkirim. Tamu yang menyatakan tidak ikut tidak ditampilkan." actions={<>
      <button className="btn btn-primary" disabled={disabled} onClick={() => void bulk('email')}><Mail size={16} /> Email {sel.size ? `terpilih (${sel.size})` : `yang belum (${todoEm.length})`}</button>
      <button className="btn btn-success" disabled={disabled} title={menungguEmail ? `${menungguEmail} menunggu email terkirim` : undefined} onClick={() => void bulk('wa')}><MessageCircle size={16} /> WhatsApp {sel.size ? `terpilih (${sel.size})` : `yang belum (${todoWa.length})`}</button></>} />
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Perlu undangan" value={rows.length} icon={<Send size={20} />} />
      <StatCard label="Sudah dikirim" value={rows.filter(g => ['diterima', 'manual'].includes(distOf(g))).length} icon={<MessageCircle size={20} />} tone="green" />
      <StatCard label="Belum dikirim" value={rows.filter(g => distOf(g) === 'belum').length} icon={<Send size={20} />} tone="amber" />
      <StatCard label="Gagal" value={s.gagal} icon={<Square size={20} />} tone="red" />
    </div>
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="kirim-ukuran">Per kelompok (tamu)</label><input id="kirim-ukuran" className="input !w-36" type="number" min={1} inputMode="numeric" placeholder="semua" value={ukuran} disabled={disabled} onChange={e => setUkuran(e.target.value)} /></div>
        <div><label className="label" htmlFor="kirim-jeda">Jeda kelompok (menit)</label><input id="kirim-jeda" className="input !w-36" type="number" min={0} inputMode="numeric" value={jeda} disabled={disabled} onChange={e => setJeda(e.target.value)} /></div></div>
      <Alert tone="info">Tamu dengan email valid menerima undangan lengkap + QR lewat email; WhatsApp-nya hanya pesan singkat yang mengarahkan ke email beserta tautan undangan. Tamu tanpa email valid menerima undangan penuh lewat WhatsApp. Email dan WhatsApp bersifat opsional: tamu tanpa keduanya cukup dibagikan manual lewat tombol salin pesan. Status “Diterima penyedia” hanya berarti permintaan berhasil diteruskan, bukan bukti pesan sudah dibaca. Fonnte bukan API resmi WhatsApp Business: kirim bertahap dan jangan sekaligus dari nomor yang baru dipakai.</Alert>
      {prog && <Alert tone="warning"><div className="flex flex-wrap items-center justify-between gap-2"><span><Send size={14} className="mr-1 inline" />Mengirim {prog.ch === 'email' ? 'email' : 'WhatsApp'} {prog.i} / {prog.n} · gagal {prog.fail}. {prog.info} Jangan tutup halaman ini.</span>
        <button className="btn btn-danger btn-sm" onClick={() => { stop.current = true }}><Square size={12} /> Hentikan</button></div></Alert>}
    </div>
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} selectable selected={sel} onSelect={setSel} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.email || ''} ${r.wa || ''}`} searchPlaceholder="Cari tamu…"
      empty="Belum ada tamu yang perlu diundang." actions={r => <>
        <button className="btn btn-secondary btn-sm" disabled={disabled || busy === r.id + 'email' || !ok(r, 'email')} title={ok(r, 'email') ? 'Kirim / kirim ulang email' : 'Email tamu kosong atau tidak valid'} onClick={() => void single(r, 'email')}><Mail size={14} /> Email</button>
        <button className="btn btn-secondary btn-sm" disabled={disabled || busy === r.id + 'wa' || !ok(r, 'wa')} title={ok(r, 'wa') ? 'Kirim / kirim ulang WhatsApp (Fonnte)' : 'Nomor WhatsApp kosong atau tidak valid'} onClick={() => void single(r, 'wa')}><MessageCircle size={14} /> WA</button>
        <a className={`btn btn-ghost btn-sm ${ok(r, 'wa') ? '' : 'pointer-events-none opacity-50'}`} href={waUrl(r)} target="_blank" rel="noreferrer" title="Buka WhatsApp sendiri (kirim manual)" aria-label={`Buka WhatsApp ${r.name}`} onClick={() => manual(r, 'wa')}><ExternalLink size={14} /></a>
        <button className="btn btn-ghost btn-sm" title="Salin pesan undangan siap tempel" aria-label={`Salin pesan ${r.name}`} onClick={() => void copyMsg(r)}><Copy size={14} /></button></>} />
  </>
}
