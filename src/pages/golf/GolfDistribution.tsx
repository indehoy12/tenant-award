import { useRef, useState } from 'react'
import { Copy, ExternalLink, MessageCircle, Send, Square } from 'lucide-react'
import { callFn } from '../../lib/api'
import { useKeepAwake } from '../../lib/hooks'
import { useSettings } from '../../lib/data'
import { fmtDateTime, validWa, wait } from '../../lib/utils'
import { CHANNEL_LABEL, DIST_LABEL, distOf, golfStats, waText, waUrl, useGolfGuests, type DistStatus, type GolfGuest } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Alert, Badge, PageHeader, StatCard, useUI } from '../../components/ui'

export default function GolfDistribution() {
  const ui = useUI(), q = useGolfGuests(), st = useSettings()
  const [sel, setSel] = useState<Set<string>>(new Set()), [busy, setBusy] = useState<string | null>(null), [f, setF] = useState('')
  const [prog, setProg] = useState<{ i: number; n: number; fail: number; info: string } | null>(null), stop = useRef(false)
  useKeepAwake(!!prog)
  const rows = (q.data || []).filter(g => g.rsvp !== 'tidak'), s = golfStats(q.data || [])
  const canWa = (g: GolfGuest) => validWa(g.wa || '')
  const todo = rows.filter(g => canWa(g) && !['diterima', 'manual'].includes(distOf(g)))
  const send = (g: GolfGuest) => callFn('golf', { action: 'send_wa', id: g.id })

  const one = async (g: GolfGuest) => {
    setBusy(g.id)
    await ui.run(() => send(g), { loading: 'Mengirim WhatsApp…', success: 'Permintaan terkirim', successText: 'Diterima Fonnte (belum tentu sudah dibaca).' })
    setBusy(null); void q.reload()
  }
  const bulk = async () => {
    const targets = sel.size ? rows.filter(g => sel.has(g.id) && canWa(g)) : todo
    if (!targets.length) return void ui.notify({ type: 'info', title: 'Tidak ada target', text: sel.size ? 'Tamu terpilih tidak punya nomor WhatsApp valid.' : 'Semua tamu sudah menerima undangan atau belum punya nomor WhatsApp.' })
    const delay = st.data?.wa_delay_seconds ?? 10, est = Math.ceil(targets.length * delay / 60)
    if (!await ui.confirm({ title: `Kirim WhatsApp ke ${targets.length} tamu?`, okLabel: 'Mulai kirim', text: <>Jeda ±{delay} detik per pesan, perkiraan sekitar {est} menit. <b>Jangan menutup halaman ini</b> selama proses berjalan; Anda dapat menekan Hentikan kapan saja.</> })) return
    stop.current = false; let fail = 0
    for (let i = 0; i < targets.length && !stop.current; i++) {
      setProg({ i: i + 1, n: targets.length, fail, info: '' })
      try { await send(targets[i]) } catch { fail++ }
      await q.reload()
      if (i < targets.length - 1 && !stop.current) for (let d = Math.ceil(delay * (0.8 + Math.random() * 0.4)); d > 0 && !stop.current; d--) { setProg({ i: i + 1, n: targets.length, fail, info: `Berikutnya dalam ${d} detik.` }); await wait(1000) }
    }
    const done = stop.current; setProg(null); setSel(new Set()); void q.reload()
    void ui.notify({ type: fail ? 'warning' : 'success', sticky: !!fail, title: done ? 'Pengiriman dihentikan' : 'Pengiriman selesai', text: fail ? `${fail} gagal — lihat statusnya di tabel, lalu kirim ulang.` : 'Semua permintaan diterima Fonnte.' })
  }
  /** Distribusi manual: pesan siap tempel / buka WhatsApp sendiri; dicatat agar tidak dikirim dua kali. */
  const manual = (g: GolfGuest, channel: 'wa' | 'link') => void callFn('golf', { action: 'mark_sent', id: g.id, channel }).then(() => q.reload()).catch(() => {})
  const copyMsg = async (g: GolfGuest) => {
    try { await navigator.clipboard.writeText(waText(g)); void ui.success('Pesan undangan disalin', g.name); manual(g, 'link') }
    catch { void ui.notify({ type: 'info', sticky: true, title: 'Salin manual', text: <textarea readOnly className="input h-40 text-xs" value={waText(g)} onFocus={e => e.currentTarget.select()} /> }) }
  }

  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Tamu', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{[r.position, r.company].filter(Boolean).join(' · ') || '-'}</div></> },
    { key: 'w', header: 'WhatsApp', render: r => canWa(r) ? <span className="font-mono text-xs">{r.wa}</span> : <span className="text-xs text-rose-500">{r.wa ? 'tidak valid' : 'belum ada nomor'}</span> },
    { key: 's', header: 'Status distribusi', sort: r => distOf(r), render: r => { const [tone, label] = DIST_LABEL[distOf(r)]; return <div className="space-y-0.5"><Badge tone={tone}>{label}</Badge>{r.dist_error && <div className="max-w-[220px] truncate text-xs text-rose-600" title={r.dist_error}>{r.dist_error}</div>}</div> } },
    { key: 'c', header: 'Saluran', render: r => <span className="text-xs text-slate-600">{r.dist_channel ? CHANNEL_LABEL[r.dist_channel] || r.dist_channel : '-'}</span> },
    { key: 't', header: 'Waktu · Petugas', sort: r => r.dist_at, render: r => r.dist_at ? <div className="text-xs"><div>{fmtDateTime(r.dist_at)}</div><div className="text-slate-500">{r.dist_by || ''}</div></div> : <span className="text-slate-400">-</span> },
  ]
  return <>
    <PageHeader title="Distribusi Undangan Golf" subtitle="Kirim tautan undangan + QR ke tamu lewat WhatsApp (Fonnte) atau bagikan manual. Tamu yang menyatakan tidak ikut tidak ditampilkan." actions={
      <button className="btn btn-success" disabled={!!prog} onClick={() => void bulk()}><MessageCircle size={16} /> WhatsApp {sel.size ? `terpilih (${sel.size})` : `yang belum (${todo.length})`}</button>} />
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatCard label="Perlu undangan" value={rows.length} icon={<Send size={20} />} />
      <StatCard label="Sudah dikirim" value={rows.filter(g => ['diterima', 'manual'].includes(distOf(g))).length} icon={<MessageCircle size={20} />} tone="green" />
      <StatCard label="Belum dikirim" value={rows.filter(g => distOf(g) === 'belum').length} icon={<Send size={20} />} tone="amber" />
      <StatCard label="Gagal" value={s.gagal} icon={<Square size={20} />} tone="red" />
    </div>
    <div className="mb-4 space-y-2">
      <Alert tone="info">Status “Terkirim” berarti permintaan diterima Fonnte, bukan bukti pesan sudah dibaca. Fonnte bukan API resmi WhatsApp Business: kirim bertahap dan jangan sekaligus dari nomor yang baru dipakai. Tamu tanpa nomor WhatsApp dapat dibagikan manual lewat tombol salin pesan, atau dilengkapi di Data Tamu.</Alert>
      {prog && <Alert tone="warning"><div className="flex flex-wrap items-center justify-between gap-2"><span><Send size={14} className="mr-1 inline" />Mengirim WhatsApp {prog.i} / {prog.n} · gagal {prog.fail}. {prog.info} Jangan tutup halaman ini.</span>
        <button className="btn btn-danger btn-sm" onClick={() => { stop.current = true }}><Square size={12} /> Hentikan</button></div></Alert>}
    </div>
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} selectable selected={sel} onSelect={setSel} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.wa || ''}`} searchPlaceholder="Cari tamu…" filterFn={f ? (r => distOf(r) === f) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter status distribusi" value={f} onChange={e => setF(e.target.value)}><option value="">Semua status</option>{(Object.keys(DIST_LABEL) as DistStatus[]).map(k => <option key={k} value={k}>{DIST_LABEL[k][1]}</option>)}</select>}
      empty="Belum ada tamu yang perlu diundang." actions={r => <>
        <button className="btn btn-secondary btn-sm" disabled={!!prog || busy === r.id || !canWa(r)} title={canWa(r) ? 'Kirim / kirim ulang lewat Fonnte' : 'Nomor WhatsApp kosong atau tidak valid'} onClick={() => void one(r)}><MessageCircle size={14} /> Kirim</button>
        <a className={`btn btn-secondary btn-sm ${canWa(r) ? '' : 'pointer-events-none opacity-50'}`} href={waUrl(r)} target="_blank" rel="noreferrer" title="Buka WhatsApp sendiri (kirim manual)" onClick={() => manual(r, 'wa')}><ExternalLink size={14} /> WA</a>
        <button className="btn btn-ghost btn-sm" title="Salin pesan undangan siap tempel" aria-label={`Salin pesan ${r.name}`} onClick={() => void copyMsg(r)}><Copy size={14} /></button></>} />
  </>
}
