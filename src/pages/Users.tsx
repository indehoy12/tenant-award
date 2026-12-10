import { useEffect, useState } from 'react'
import { KeyRound, Pencil, Plus, Power, Wand2 } from 'lucide-react'
import { callFn } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useUsers } from '../lib/data'
import { fmtDateTime, ROLE_LABEL, roleTitle, validEmail } from '../lib/utils'
import type { Access, Profile, Role } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, Badge, Field, Modal, PageHeader, useUI } from '../components/ui'

const gen = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(14)); return Array.from(r, x => a[x % a.length]).join('') + '#7' }

function UserForm({ user, onClose, onSaved }: { user: Profile | null; onClose: () => void; onSaved: () => void }) {
  const ui = useUI(), { role, profile } = useAuth(), isSuper = role === 'superadmin', self = user?.id === profile?.id
  const [f, setF] = useState({ full_name: user?.full_name || '', email: user?.email || '', role: (user?.role || 'petugas') as Role, access: (user?.access || 'all') as Access, password: '' }), [err, setErr] = useState('')
  const roles = (isSuper ? ['superadmin', 'admin', 'petugas'] : ['admin', 'petugas']) as Role[]
  const bad = (m: string) => { setErr(m); void ui.error(m, 'Validasi gagal') }
  const save = async () => {
    if (!f.full_name.trim() || !validEmail(f.email)) return bad('Nama dan email yang valid wajib diisi.')
    if (!user && f.password.length < 10) return bad('Password minimal 10 karakter.')
    setErr('')
    const ok = await ui.run(async () => { await callFn('users', user ? { action: 'update', id: user.id, full_name: f.full_name, email: f.email, ...(self ? {} : { role: f.role, access: f.role === 'superadmin' ? 'all' : f.access }) } : { action: 'create', ...f, access: f.role === 'superadmin' ? 'all' : f.access }); return true }, { loading: 'Menyimpan…', success: user ? 'Akun diperbarui' : 'Akun dibuat', successText: user ? undefined : 'Sampaikan password awal kepada pengguna secara aman dan minta menggantinya.' })
    if (ok) { onSaved(); onClose() }
  }
  return <Modal title={user ? 'Edit pengguna' : 'Tambah pengguna'} persistent onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void save()}>Simpan</button></>}>
    <div className="space-y-3">
      <Field label="Nama lengkap" htmlFor="un" required><input id="un" className="input" autoFocus value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} /></Field>
      <Field label="Email (untuk login)" htmlFor="ue" required><input id="ue" type="email" className="input" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Role" htmlFor="ur" hint={self ? 'Anda tidak dapat mengubah role sendiri.' : undefined}><select id="ur" className="input" value={f.role} disabled={self} onChange={e => setF({ ...f, role: e.target.value as Role })}>{roles.map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
      {f.role !== 'superadmin' && <Field label="Akses acara" htmlFor="ua" hint={self ? 'Anda tidak dapat mengubah akses sendiri.' : f.role === 'admin' ? 'Admin Tenant Award mengelola tenant/undangan/seating; Admin Golf hanya mengelola modul Golf.' : 'Menentukan modul yang dapat dibuka akun ini.'}>
        <select id="ua" className="input" value={f.access} disabled={self} onChange={e => setF({ ...f, access: e.target.value as Access })}>
          <option value="tenant">{ROLE_LABEL[f.role]} Tenant Award</option><option value="golf">{ROLE_LABEL[f.role]} Golf</option><option value="all">{ROLE_LABEL[f.role]} Tenant Award + Golf</option></select></Field>}
      {!user && <Field label="Password awal" htmlFor="up" required hint="Minimal 10 karakter."><div className="flex gap-2"><input id="up" className="input font-mono" autoComplete="off" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /><button type="button" className="btn btn-secondary shrink-0" onClick={() => setF({ ...f, password: gen() })}><Wand2 size={14} /> Acak</button></div></Field>}
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  </Modal>
}

export default function Users({ openAdd = false }: { openAdd?: boolean }) {
  const ui = useUI(), { role, profile } = useAuth(), isSuper = role === 'superadmin'
  const q = useUsers()
  const [form, setForm] = useState<Profile | null | 'new'>(openAdd ? 'new' : null)
  useEffect(() => { if (openAdd) setForm('new') }, [openAdd])
  const manageable = (u: Profile) => isSuper || u.role !== 'superadmin'
  const toggle = async (u: Profile) => {
    if (!await ui.confirm({ title: u.is_active ? 'Nonaktifkan akun?' : 'Aktifkan akun?', danger: u.is_active, okLabel: u.is_active ? 'Nonaktifkan' : 'Aktifkan', text: <><b>{u.full_name}</b> {u.is_active ? 'tidak akan bisa login lagi sampai diaktifkan kembali.' : 'dapat login kembali.'}</> })) return
    const ok = await ui.run(async () => { await callFn('users', { action: 'update', id: u.id, is_active: !u.is_active }); return true }, { loading: 'Memproses…', success: 'Status akun diperbarui' }); if (ok) void q.reload()
  }
  const reset = async (u: Profile) => {
    if (!await ui.confirm({ title: 'Reset password?', okLabel: 'Reset', text: <>Password baru acak dibuat untuk <b>{u.full_name}</b> dan hanya ditampilkan sekali.</> })) return
    const r = await ui.run(() => callFn<{ password: string }>('users', { action: 'reset_password', id: u.id }), { loading: 'Mereset…' })
    if (r) void ui.notify({ type: 'success', sticky: true, title: 'Password baru', text: <div className="space-y-2"><div>Berikan kepada <b>{u.full_name}</b> dengan aman:</div><code className="block select-all rounded bg-slate-100 px-3 py-2 text-base">{r.password}</code><div className="text-xs text-slate-500">Minta pengguna menggantinya lewat menu profil setelah login.</div></div> })
  }
  const cols: Column<Profile>[] = [
    { key: 'n', header: 'Nama', sort: r => r.full_name, render: r => <><div className="font-medium">{r.full_name}</div><div className="text-xs text-slate-500">{r.email}</div></> },
    { key: 'r', header: 'Role', sort: r => r.role, render: r => <Badge tone={r.role === 'superadmin' ? 'indigo' : r.role === 'admin' ? 'blue' : 'gray'}>{roleTitle(r.role, r.access)}</Badge> },
    { key: 's', header: 'Status', sort: r => r.is_active ? 1 : 0, render: r => r.is_active ? <Badge tone="green">Aktif</Badge> : <Badge tone="red">Nonaktif</Badge> },
    { key: 'c', header: 'Dibuat', sort: r => r.created_at, render: r => <span className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</span> },
  ]
  return <>
    <PageHeader title="Data Pengguna" subtitle="Tidak ada pendaftaran publik; akun dibuat oleh Superadmin/Admin." actions={<button className="btn btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Tambah pengguna</button>} />
    <DataTable rows={q.data || []} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => `${r.full_name} ${r.email} ${roleTitle(r.role, r.access)}`} initialSort={{ key: 'n', dir: 'asc' }}
      actions={r => manageable(r) ? <>
        <button className="btn btn-ghost btn-sm" title="Edit" aria-label={`Edit ${r.full_name}`} onClick={() => setForm(r)}><Pencil size={15} /></button>
        {r.id !== profile?.id && <button className={`btn btn-ghost btn-sm ${r.is_active ? 'text-rose-600' : 'text-emerald-600'}`} title={r.is_active ? 'Nonaktifkan' : 'Aktifkan'} aria-label={`${r.is_active ? 'Nonaktifkan' : 'Aktifkan'} ${r.full_name}`} onClick={() => void toggle(r)}><Power size={15} /></button>}
        {isSuper && <button className="btn btn-ghost btn-sm" title="Reset password" aria-label={`Reset password ${r.full_name}`} onClick={() => void reset(r)}><KeyRound size={15} /></button>}</> : <span className="text-xs text-slate-400">hanya Superadmin</span>} />
    {form && <UserForm user={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => void q.reload()} />}
  </>
}
