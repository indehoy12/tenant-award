import { useState } from 'react'
import { ClipboardPaste, Pencil, Plus, Trash2 } from 'lucide-react'
import { callFn } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { fmtDateTime } from '../../lib/utils'
import { EMPTY_GUEST, RSVP_LABEL, SOURCE_LABEL, useGolfGuests, type GolfGuest, type GuestInput } from '../../lib/golf'
import { DataTable, type Column } from '../../components/DataTable'
import { Alert, Badge, Field, Modal, PageHeader, useUI } from '../../components/ui'

const toInput = (g: GolfGuest): GuestInput => ({ name: g.name, company: g.company || '', position: g.position || '', wa: g.wa || '', email: g.email || '', notes: g.notes || '', rsvp: g.rsvp || null })

function GuestForm({ guest, onClose, onSaved }: { guest: GolfGuest | null; onClose: () => void; onSaved: () => void }) {
  const ui = useUI(), [f, setF] = useState<GuestInput>(guest ? toInput(guest) : EMPTY_GUEST)
  const set = (k: keyof GuestInput) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    const ok = await ui.run(() => callFn('golf', guest ? { action: 'update', id: guest.id, ...f } : { action: 'add_one', ...f }), { success: guest ? 'Data tamu disimpan' : 'Tamu ditambahkan', successText: f.name })
    if (ok) { onSaved(); onClose() }
  }
  return <Modal title={guest ? 'Ubah data tamu' : 'Tambah tamu golf'} size="lg" onClose={onClose}
    footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" disabled={!f.name.trim()} onClick={() => void save()}>Simpan</button></>}>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Nama lengkap" required htmlFor="gn"><input id="gn" className="input" maxLength={60} value={f.name} onChange={set('name')} /></Field></div>
      <Field label="Perusahaan / instansi" htmlFor="gc"><input id="gc" className="input" maxLength={60} value={f.company} onChange={set('company')} /></Field>
      <Field label="Jabatan" htmlFor="gp"><input id="gp" className="input" maxLength={60} value={f.position} onChange={set('position')} /></Field>
      <Field label="Nomor WhatsApp" htmlFor="gw" hint="Contoh: 0812xxxxxxxx (otomatis jadi 62812…)"><input id="gw" className="input" inputMode="tel" maxLength={20} value={f.wa} onChange={set('wa')} /></Field>
      <Field label="Email" htmlFor="ge"><input id="ge" className="input" type="email" maxLength={80} value={f.email} onChange={set('email')} /></Field>
      <Field label="Konfirmasi kehadiran" htmlFor="gr"><select id="gr" className="input" value={f.rsvp || ''} onChange={e => setF({ ...f, rsvp: (e.target.value || null) as GuestInput['rsvp'] })}>
        <option value="">Belum konfirmasi</option><option value="ikut">Ikut</option><option value="tidak">Tidak ikut</option></select></Field>
      <Field label="Catatan" htmlFor="gt"><input id="gt" className="input" maxLength={200} value={f.notes} onChange={set('notes')} /></Field>
    </div>
  </Modal>
}

function BulkForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const ui = useUI(), [txt, setTxt] = useState('')
  const lines = txt.split('\n').filter(l => l.trim()).length
  const save = async () => {
    const r = await ui.run(() => callFn<{ added: number; skipped: number; invalid: number }>('golf', { action: 'add', names: txt.split('\n') }))
    if (!r) return
    void ui.notify({ type: r.added ? 'success' : 'warning', title: `${r.added} tamu ditambahkan`, text: [r.skipped && `${r.skipped} nama ganda dilewati`, r.invalid && `${r.invalid} baris kosong dilewati`].filter(Boolean).join(' · ') || undefined })
    onSaved(); if (r.added) onClose()
  }
  return <Modal title="Tambah banyak sekaligus" size="lg" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" disabled={!lines} onClick={() => void save()}>Tambah {lines || ''} tamu</button></>}>
    <div className="space-y-3">
      <Alert tone="info">Satu tamu per baris. Tempel langsung dari Excel dengan urutan kolom <b>Nama · Perusahaan · Jabatan · WhatsApp</b> (kolom setelah nama boleh dikosongkan). Nama yang sudah ada otomatis dilewati.</Alert>
      <textarea className="input h-56 font-mono text-xs" placeholder={'Budi Santoso\tPT Maju Jaya\tDirektur\t0812xxxxxxx\nSiti Aminah\tPT Sinar Terang'} value={txt} onChange={e => setTxt(e.target.value)} />
    </div>
  </Modal>
}

export default function GolfGuests() {
  const ui = useUI(), admin = useAuth().role !== 'petugas', q = useGolfGuests()
  const [form, setForm] = useState<GolfGuest | 'new' | null>(null), [bulk, setBulk] = useState(false), [f, setF] = useState('')
  const del = async (g: GolfGuest) => {
    if (!await ui.confirm({ title: 'Hapus tamu?', danger: true, okLabel: 'Hapus', text: <>Data <b>{g.name}</b> dan link/QR undangannya akan dihapus permanen{g.checked_in_at ? '. Tamu ini sudah tercatat hadir' : ''}.</> })) return
    if (await ui.run(() => callFn('golf', { action: 'delete', id: g.id }), { success: 'Tamu dihapus' })) void q.reload()
  }
  const cols: Column<GolfGuest>[] = [
    { key: 'n', header: 'Nama', sort: r => r.name, render: r => <><div className="font-medium">{r.name}</div>{r.email && <div className="text-xs text-slate-500">{r.email}</div>}</> },
    { key: 'c', header: 'Perusahaan', sort: r => r.company, render: r => r.company || <span className="text-slate-400">-</span> },
    { key: 'p', header: 'Jabatan', sort: r => r.position, render: r => r.position || <span className="text-slate-400">-</span> },
    { key: 'w', header: 'WhatsApp', render: r => r.wa ? <span className="font-mono text-xs">{r.wa}</span> : <span className="text-slate-400">-</span> },
    { key: 'r', header: 'Konfirmasi', sort: r => r.rsvp || 'z', render: r => r.rsvp === 'ikut' ? <Badge tone="green">Ikut</Badge> : r.rsvp === 'tidak' ? <Badge tone="red">Tidak ikut</Badge> : <Badge tone="amber">Belum konfirmasi</Badge> },
    { key: 's', header: 'Sumber', render: r => <span className="text-xs text-slate-500">{SOURCE_LABEL[r.source || ''] || '-'}{r.rsvp_at ? <><br />{fmtDateTime(r.rsvp_at)}</> : null}</span> },
  ]
  return <>
    <PageHeader title="Data Tamu Golf" subtitle="Daftar tamu Golf Networking (terpisah dari data tenant). Kolom mengikuti formulir konfirmasi." actions={admin ? <>
      <button className="btn btn-secondary" onClick={() => setBulk(true)}><ClipboardPaste size={16} /> Tambah banyak</button>
      <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Tambah tamu</button></> : undefined} />
    <DataTable rows={q.data || []} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.name} ${r.company || ''} ${r.position || ''} ${r.wa || ''} ${r.email || ''}`} searchPlaceholder="Cari nama, perusahaan, jabatan…" filterFn={f ? (r => (f === 'belum' ? !r.rsvp : r.rsvp === f)) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter konfirmasi" value={f} onChange={e => setF(e.target.value)}><option value="">Semua konfirmasi</option><option value="ikut">{RSVP_LABEL.ikut}</option><option value="tidak">{RSVP_LABEL.tidak}</option><option value="belum">Belum konfirmasi</option></select>}
      empty="Belum ada tamu. Tambahkan tamu, tempel dari Excel, atau bagikan link konfirmasi." actions={admin ? r => <>
        <button className="btn btn-secondary btn-sm" onClick={() => setForm(r)}><Pencil size={14} /> Ubah</button>
        <button className="btn btn-ghost btn-sm text-rose-600" aria-label={`Hapus ${r.name}`} onClick={() => void del(r)}><Trash2 size={14} /></button></> : undefined} />
    {form && <GuestForm guest={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => void q.reload()} />}
    {bulk && <BulkForm onClose={() => setBulk(false)} onSaved={() => void q.reload()} />}
  </>
}
