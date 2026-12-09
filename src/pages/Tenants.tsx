import { useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, Eye, UsersRound, Upload, Check, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { callFn } from '../lib/api'
import { useCol } from '../lib/live'
import { useTenants } from '../lib/data'
import { fmtDateTime, one, validEmail, validWa, waNumber, REP_LABEL } from '../lib/utils'
import type { Representative, RepStatus, TenantRow } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, Badge, Field, Modal, PageHeader, SendBadge, useUI } from '../components/ui'

const inv = (t: TenantRow) => t.invitations?.find(i => i.is_active) || null

/* ------------------------------------------------------------------ form tambah/edit */
function TenantForm({ tenant, onClose, onSaved }: { tenant: TenantRow | null; onClose: () => void; onSaved: () => void }) {
  const ui = useUI()
  const [f, setF] = useState({ company_name: tenant?.company_name || '', contact_name: tenant?.contact_name || '', position: tenant?.position || '', category: tenant?.category || '', company_email: tenant?.company_email || '',
    whatsapp_number: tenant?.whatsapp_number || '', company_address: tenant?.company_address || '', notes: tenant?.notes || '', reps: '' })
  const [err, setErr] = useState<Record<string, string>>({})
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }))
  const save = async () => {
    const e: Record<string, string> = {}, wa = waNumber(f.whatsapp_number), email = f.company_email.trim()
    if (!f.company_name.trim()) e.company_name = 'Nama tenant wajib diisi.'
    if (email && !validEmail(email)) e.company_email = 'Format email tidak valid.'
    if (f.whatsapp_number.trim() && !validWa(wa)) e.whatsapp_number = 'Nomor harus nomor HP Indonesia (08… atau 628…).'
    setErr(e); if (Object.keys(e).length) { void ui.error(Object.values(e)[0], 'Validasi gagal'); return }
    const row = { company_name: f.company_name.trim(), contact_name: f.contact_name.trim() || null, position: f.position.trim() || null, category: f.category.trim() || null, company_email: email || null, whatsapp_number: f.whatsapp_number.trim() ? wa : null, company_address: f.company_address.trim() || null, notes: f.notes.trim() || null }
    const ok = await ui.run(async () => {
      if (tenant) await callFn('tenants', { action: 'update', id: tenant.id, row })
      else await callFn('tenants', { action: 'create', row, reps: f.reps.split('\n').map(x => x.trim()).filter(Boolean) })
      return true
    }, { loading: 'Menyimpan…', success: tenant ? 'Tenant diperbarui' : 'Tenant ditambahkan' })
    if (ok) { onSaved(); onClose() }
  }
  return (
    <Modal title={tenant ? 'Edit tenant' : 'Tambah tenant'} size="lg" persistent onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={save}>Simpan</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Nama perusahaan/tenant" htmlFor="cn" required error={err.company_name}><input id="cn" className="input" autoFocus value={f.company_name} onChange={set('company_name')} /></Field></div>
        <Field label="Nama kontak / penerima undangan" htmlFor="ct"><input id="ct" className="input" value={f.contact_name} onChange={set('contact_name')} /></Field>
        <Field label="Kategori" htmlFor="kt" hint="Opsional, mis. VIP / Tenant Industri."><input id="kt" className="input" value={f.category} onChange={set('category')} /></Field>
        <Field label="Jabatan" htmlFor="jb" hint="Opsional. Tampil di undangan, di bawah nama."><input id="jb" className="input" placeholder="mis. Direktur Operasional" value={f.position} onChange={set('position')} /></Field>
        <Field label="Email perusahaan (opsional)" htmlFor="em" error={err.company_email} hint="Boleh kosong. Undangan tetap punya tautan untuk dibagikan manual."><input id="em" type="email" className="input" value={f.company_email} onChange={set('company_email')} /></Field>
        <Field label="Nomor WhatsApp (opsional)" htmlFor="wa" error={err.whatsapp_number} hint="Contoh: 0812xxxxxxx (otomatis menjadi 62812…)"><input id="wa" inputMode="tel" className="input" value={f.whatsapp_number} onChange={set('whatsapp_number')} /></Field>
        <Field label="Alamat perusahaan" htmlFor="ad"><input id="ad" className="input" value={f.company_address} onChange={set('company_address')} /></Field>
        {!tenant && <div className="sm:col-span-2"><Field label="Nama perwakilan (opsional)" htmlFor="rp" hint="Satu nama per baris. Bisa diubah kapan saja, termasuk saat check-in."><textarea id="rp" rows={3} className="input" value={f.reps} onChange={set('reps')} /></Field></div>}
        <div className="sm:col-span-2"><Field label="Catatan internal" htmlFor="nt"><textarea id="nt" rows={2} className="input" value={f.notes} onChange={set('notes')} /></Field></div>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ pengelolaan nama perwakilan (sebelum acara) */
function RepsModal({ tenant, onClose }: { tenant: TenantRow; onClose: () => void; onChanged?: () => void }) {
  const ui = useUI(), all = useCol<Representative>('representatives')
  const q = { loading: all.loading, error: all.error ? 'Gagal memuat nama perwakilan.' : null, data: all.loading ? null : all.rows.filter(r => r.tenant_id === tenant.id).sort((a, b) => a.created_at.localeCompare(b.created_at)) }
  const [name, setName] = useState(''), [editId, setEditId] = useState<string | null>(null), [editName, setEditName] = useState('')
  const act = async (body: Record<string, unknown>, okMsg?: string) => { await ui.run(async () => { await callFn('tenants', body); return true }, { loading: 'Menyimpan…', success: okMsg }) }
  const add = async () => { const n = name.trim(); if (!n) return; await act({ action: 'rep_add', tenant_id: tenant.id, name: n }); setName('') }
  const rename = async (id: string) => { const n = editName.trim(); if (!n) return; await act({ action: 'rep_rename', id, name: n }); setEditId(null) }
  const del = async (id: string, nm: string) => { if (await ui.confirm({ title: 'Hapus nama perwakilan?', text: <>Nama <b>{nm}</b> akan dihapus dari daftar. Perubahan ini tercatat di riwayat.</>, okLabel: 'Hapus', danger: true })) await act({ action: 'rep_delete', id }) }
  const setStatus = (id: string, s: RepStatus) => act({ action: 'rep_status', id, status: s })
  const count = (q.data || []).filter(r => r.attendance_status !== 'digantikan').length
  return (
    <Modal title={<>Perwakilan · {tenant.company_name}</>} size="lg" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Selesai</button>}>
      <p className="mb-3 text-sm text-slate-500">Jumlah nama aktif: <b>{count}</b>. Status kehadiran dikelola petugas saat check-in; semua perubahan nama tercatat di riwayat.</p>
      <form className="mb-4 flex gap-2" onSubmit={e => { e.preventDefault(); void add() }}><input className="input" placeholder="Tambah nama perwakilan" aria-label="Nama perwakilan baru" value={name} onChange={e => setName(e.target.value)} /><button className="btn btn-primary shrink-0"><Plus size={16} /> Tambah</button></form>
      {q.error && <Alert tone="error">{q.error}</Alert>}
      {!q.loading && !q.data?.length && <p className="py-6 text-center text-sm text-slate-500">Belum ada nama perwakilan.</p>}
      <ul className="divide-y divide-slate-100">{(q.data || []).map(r => <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
        {editId === r.id ? <><input className="input !w-auto flex-1" autoFocus value={editName} onChange={e => setEditName(e.target.value)} onKeyDown={e => e.key === 'Enter' && void rename(r.id)} aria-label="Ubah nama" />
          <button className="btn btn-success btn-sm" aria-label="Simpan nama" onClick={() => void rename(r.id)}><Check size={14} /></button><button className="btn btn-secondary btn-sm" aria-label="Batal" onClick={() => setEditId(null)}><X size={14} /></button></>
          : <><span className="min-w-0 flex-1 truncate text-sm font-medium">{r.representative_name}</span>
            <select className="input !w-auto !py-1 text-xs" aria-label={`Status ${r.representative_name}`} value={r.attendance_status} onChange={e => void setStatus(r.id, e.target.value as RepStatus)}>{Object.entries(REP_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button className="btn btn-ghost btn-sm" aria-label="Ubah nama" onClick={() => { setEditId(r.id); setEditName(r.representative_name) }}><Pencil size={14} /></button>
            <button className="btn btn-ghost btn-sm text-rose-600" aria-label="Hapus nama" onClick={() => void del(r.id, r.representative_name)}><Trash2 size={14} /></button></>}
      </li>)}</ul>
    </Modal>
  )
}

/* ------------------------------------------------------------------ detail */
function Detail({ t, onClose }: { t: TenantRow; onClose: () => void }) {
  const i = inv(t), a = one(t.attendance)
  const row = (k: string, v: React.ReactNode) => <div className="grid grid-cols-3 gap-2 py-1.5 text-sm"><dt className="text-slate-500">{k}</dt><dd className="col-span-2 break-words">{v || '-'}</dd></div>
  return <Modal title="Detail tenant" size="lg" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Tutup</button>}>
    <dl className="divide-y divide-slate-100">
      {row('Nama tenant', <b>{t.company_name}</b>)}{row('Kontak', t.contact_name)}{row('Kategori', t.category)}{row('Jabatan', t.position)}{row('Email', t.company_email)}{row('WhatsApp', t.whatsapp_number)}{row('Alamat', t.company_address)}{row('Catatan internal', t.notes)}
      {row('Kode undangan', i?.invitation_code)}
      {row('Status email', i ? <SendBadge status={i.email_status} channel="email" /> : <Badge>Undangan belum dibuat</Badge>)}
      {row('Status WhatsApp', i ? <SendBadge status={i.whatsapp_status} channel="whatsapp" /> : <Badge>Undangan belum dibuat</Badge>)}
      {row('Kehadiran', a ? <Badge tone="green">Hadir · {fmtDateTime(a.checked_in_at)} · {a.representative_count + a.adjusted_representative_count} orang</Badge> : <Badge tone="amber">Belum hadir</Badge>)}
      {row('Perwakilan', t.tenant_representatives?.length ? <ul className="space-y-0.5">{t.tenant_representatives.map(r => <li key={r.id}>{r.representative_name} <span className="text-xs text-slate-500">({REP_LABEL[r.attendance_status]})</span></li>)}</ul> : null)}
      {row('Dibuat', fmtDateTime(t.created_at))}{row('Diperbarui', fmtDateTime(t.updated_at))}
    </dl></Modal>
}

export default function Tenants() {
  const ui = useUI(), q = useTenants()
  const [form, setForm] = useState<TenantRow | null | 'new'>(null), [detail, setDetail] = useState<TenantRow | null>(null), [reps, setReps] = useState<string | null>(null)
  const [fInv, setFInv] = useState(''), [fAtt, setFAtt] = useState('')
  const rows = q.data || []
  const repsTenant = useMemo(() => rows.find(r => r.id === reps) || null, [rows, reps])
  const del = async (t: TenantRow) => {
    if (!await ui.confirm({ title: 'Hapus tenant?', danger: true, okLabel: 'Hapus', text: <>Tenant <b>{t.company_name}</b> akan dihapus dan undangannya dinonaktifkan (QR tidak bisa dipakai lagi). Riwayat check-in yang sudah ada tetap tersimpan.</> })) return
    const ok = await ui.run(async () => { await callFn('tenants', { action: 'delete', id: t.id }); return true }, { loading: 'Menghapus…', success: 'Tenant dihapus' })
    if (ok) void q.reload()
  }
  const cols: Column<TenantRow>[] = [
    { key: 'company_name', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium text-slate-900">{r.company_name}</div><div className="text-xs text-slate-500">{r.contact_name || 'Tanpa nama kontak'}{r.position ? ` · ${r.position}` : ''}{r.category ? ` · ${r.category}` : ''}</div></> },
    { key: 'contact', header: 'Kontak', render: r => <div className="text-xs"><div>{r.company_email || <span className="text-slate-400">tanpa email</span>}</div><div className="text-slate-500">{r.whatsapp_number || 'tanpa WhatsApp'}</div></div> },
    { key: 'reps', header: 'Perwakilan', sort: r => r.tenant_representatives?.filter(x => x.attendance_status !== 'digantikan').length ?? 0, render: r => <span>{r.tenant_representatives?.filter(x => x.attendance_status !== 'digantikan').length ?? 0} nama</span> },
    { key: 'inv', header: 'Undangan', sort: r => inv(r)?.invitation_code || '', render: r => inv(r) ? <Badge tone="indigo">{inv(r)!.invitation_code}</Badge> : <Badge>Belum dibuat</Badge> },
    { key: 'att', header: 'Kehadiran', sort: r => one(r.attendance) ? 1 : 0, render: r => one(r.attendance) ? <Badge tone="green">Hadir</Badge> : <Badge tone="amber">Belum hadir</Badge> },
  ]
  return (
    <>
      <PageHeader title="Data Tenant" actions={<>
        <Link to="/app/tenant/import" className="btn btn-secondary"><Upload size={16} /> Import</Link>
        <button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Tambah tenant</button></>} />
      <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'company_name', dir: 'asc' }}
        searchText={r => [r.company_name, r.contact_name, r.position, r.category, r.company_email, r.whatsapp_number, inv(r)?.invitation_code, ...(r.tenant_representatives || []).map(x => x.representative_name)].join(' ')} searchPlaceholder="Cari tenant, kontak, kode, perwakilan…"
        filterFn={r => (!fInv || (fInv === 'ada') === !!inv(r)) && (!fAtt || (fAtt === 'hadir') === !!one(r.attendance))}
        filters={<><select className="input !w-auto" aria-label="Filter undangan" value={fInv} onChange={e => setFInv(e.target.value)}><option value="">Semua undangan</option><option value="ada">Undangan dibuat</option><option value="belum">Belum dibuat</option></select>
          <select className="input !w-auto" aria-label="Filter kehadiran" value={fAtt} onChange={e => setFAtt(e.target.value)}><option value="">Semua kehadiran</option><option value="hadir">Sudah hadir</option><option value="belum">Belum hadir</option></select></>}
        actions={r => <>
          <button className="btn btn-ghost btn-sm" title="Detail" aria-label={`Detail ${r.company_name}`} onClick={() => setDetail(r)}><Eye size={15} /></button>
          <button className="btn btn-ghost btn-sm" title="Perwakilan" aria-label={`Perwakilan ${r.company_name}`} onClick={() => setReps(r.id)}><UsersRound size={15} /></button>
          <button className="btn btn-ghost btn-sm" title="Edit" aria-label={`Edit ${r.company_name}`} onClick={() => setForm(r)}><Pencil size={15} /></button>
          <button className="btn btn-ghost btn-sm text-rose-600" title="Hapus" aria-label={`Hapus ${r.company_name}`} onClick={() => void del(r)}><Trash2 size={15} /></button></>}
        empty="Belum ada tenant. Tambahkan satu per satu atau import dari XLSX/CSV." />
      {form && <TenantForm tenant={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => void q.reload()} />}
      {detail && <Detail t={detail} onClose={() => setDetail(null)} />}
      {repsTenant && <RepsModal tenant={repsTenant} onClose={() => setReps(null)} />}
    </>
  )
}
