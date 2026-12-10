import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Building2, Mail, ScanLine, FileBarChart, Users, ShieldCheck, Settings, ChevronsLeft, ChevronsRight, Menu, X, LogOut, KeyRound, ChevronDown, Armchair } from 'lucide-react'
import { Trophy } from './Brand'
import { GolfIcon } from './GolfIcon'
import { useAuth } from '../lib/auth'
import { useEvent } from '../lib/event'
import { warmCol } from '../lib/live'
import { updatePassword } from 'firebase/auth'
import { auth } from '../lib/firebase'
import { roleTitle, cn } from '../lib/utils'
import { GOLF_EVENT } from '../lib/golf'
import type { Role } from '../lib/types'
import { Field, Modal, Skeleton, useUI } from './ui'

interface Item { label: string; to: string; roles?: Role[] }
/** scope: modul pemilik menu. Akun berakses 'golf' tidak melihat menu Tenant Award dan sebaliknya (Superadmin melihat semuanya). */
interface Group { label: string; icon: ReactNode; roles?: Role[]; scope?: 'tenant' | 'golf'; items: Item[] }
const ADM: Role[] = ['superadmin', 'admin'], SUP: Role[] = ['superadmin']

/** Struktur sidebar mengikuti alur kerja (PRD 7.3). Disaring per role; pembatasan sebenarnya ada di backend + RLS. */
export const MENU: Group[] = [
  { label: 'Dashboard', scope: 'tenant', icon: <LayoutDashboard size={18} />, roles: ADM, items: [{ label: 'Dashboard', to: '/app/dashboard' }] },
  { label: 'Manajemen Tenant', scope: 'tenant', icon: <Building2 size={18} />, roles: ADM, items: [{ label: 'Data Tenant', to: '/app/tenant' }, { label: 'Import Tenant', to: '/app/tenant/import' }] },
  { label: 'Undangan', scope: 'tenant', icon: <Mail size={18} />, roles: ADM, items: [
    { label: 'Link & QR Code', to: '/app/undangan/generate' }, { label: 'Daftar Undangan', to: '/app/undangan' },
    { label: 'Distribusi Undangan', to: '/app/undangan/distribusi' }] },
  { label: 'Seating', scope: 'tenant', icon: <Armchair size={18} />, items: [{ label: 'Denah Interaktif', to: '/app/seating' }, { label: 'Alokasi Meja', to: '/app/seating/alokasi', roles: ADM }, { label: 'Manajemen Meja', to: '/app/seating/meja', roles: ADM }] },
  { label: 'Registrasi Acara', scope: 'tenant', icon: <ScanLine size={18} />, items: [
    { label: 'Dashboard Registrasi', to: '/app/registrasi' }, { label: 'Scan QR Code', to: '/app/registrasi/scan' },
    { label: 'Data Kehadiran', to: '/app/registrasi/kehadiran' }, { label: 'Riwayat Check-in', to: '/app/registrasi/riwayat' }] },
  { label: 'Golf Networking', icon: <GolfIcon size={18} />, scope: 'golf', items: [
    { label: 'Dashboard Golf', to: '/app/golf' }, { label: 'Data Tamu', to: '/app/golf/tamu' },
    { label: 'Link & QR Code', to: '/app/golf/undangan', roles: ADM }, { label: 'Distribusi Undangan', to: '/app/golf/distribusi', roles: ADM },
    { label: 'Scan QR Code', to: '/app/golf/scan' }, { label: 'Data Kehadiran', to: '/app/golf/kehadiran' }, { label: 'Riwayat Check-in', to: '/app/golf/riwayat' },
    { label: 'Laporan Golf', to: '/app/golf/laporan', roles: ADM }] },
  { label: 'Laporan', scope: 'tenant', icon: <FileBarChart size={18} />, roles: ADM, items: [{ label: 'Laporan', to: '/app/laporan' }] },
  { label: 'Manajemen Pengguna', icon: <Users size={18} />, roles: SUP, items: [
    { label: 'Data Pengguna', to: '/app/pengguna' }, { label: 'Tambah Pengguna', to: '/app/pengguna/tambah' }, { label: 'Role dan Hak Akses', to: '/app/pengguna/role' }] },
  { label: 'Aktivitas Sistem', icon: <ShieldCheck size={18} />, roles: SUP, items: [{ label: 'Audit Log', to: '/app/aktivitas/audit' }, { label: 'Aktivitas Pengguna', to: '/app/aktivitas/pengguna' }] },
  { label: 'Pengaturan', icon: <Settings size={18} />, roles: SUP, items: [
    { label: 'Pengaturan Acara', to: '/app/pengaturan/acara' }, { label: 'Template Pesan', to: '/app/pengaturan/template', roles: SUP }, { label: 'Pengaturan Email', to: '/app/pengaturan/email', roles: SUP },
    { label: 'Pengaturan WhatsApp', to: '/app/pengaturan/whatsapp', roles: SUP }, { label: 'Pengaturan Sistem', to: '/app/pengaturan/sistem', roles: SUP }] },
]

function ChangePassword({ onClose }: { onClose: () => void }) {
  const ui = useUI(), [pw, setPw] = useState(''), [pw2, setPw2] = useState('')
  const save = async () => {
    if (pw.length < 10) return void ui.error('Password minimal 10 karakter.', 'Password terlalu pendek')
    if (pw !== pw2) return void ui.error('Konfirmasi password tidak sama.', 'Tidak cocok')
    const ok = await ui.run(async () => { const u = auth.currentUser; if (!u) throw new Error('Sesi login berakhir. Silakan login ulang.')
      try { await updatePassword(u, pw) } catch (e) { throw new Error((e as { code?: string }).code === 'auth/requires-recent-login' ? 'Demi keamanan, keluar lalu login ulang, kemudian ganti password.' : 'Gagal mengganti password. Coba lagi.') }
      return true }, { loading: 'Menyimpan password…', success: 'Password diperbarui' })
    if (ok) onClose()
  }
  return <Modal title="Ganti password" size="sm" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={save}>Simpan</button></>}>
    <div className="space-y-3"><Field label="Password baru" htmlFor="pw" hint="Minimal 10 karakter."><input id="pw" type="password" className="input" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <Field label="Ulangi password" htmlFor="pw2"><input id="pw2" type="password" className="input" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field></div>
  </Modal>
}

export function Layout() {
  const { profile, role, access, canTenant, canGolf, signOut } = useAuth(), { event } = useEvent(), nav = useNavigate(), ui = useUI()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sbCollapsed') === '1'), [drawer, setDrawer] = useState(false), [menu, setMenu] = useState(false), [pwd, setPwd] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const toggleCollapse = () => setCollapsed(c => { localStorage.setItem('sbCollapsed', c ? '0' : '1'); return !c })
  const groups = MENU.filter(g => (g.scope !== 'tenant' || canTenant) && (g.scope !== 'golf' || canGolf)).filter(g => !g.roles || (role && g.roles.includes(role))).map(g => ({ ...g, items: g.items.filter(i => !i.roles || (role && i.roles.includes(role))) })).filter(g => g.items.length)
  const logout = async () => { if (await ui.confirm({ title: 'Keluar dari aplikasi?', text: 'Anda perlu login kembali untuk melanjutkan.', okLabel: 'Keluar' })) { await signOut(); nav('/login') } }
  const mini = collapsed && !drawer
  // Data dimuat di latar belakang sejak masuk, jadi berpindah menu langsung menampilkan isi (tanpa menunggu unduhan per halaman).
  useEffect(() => {
    if (!role) return
    const rel: (() => void)[] = canTenant ? [warmCol('overview'), warmCol('seating_tables'), warmCol('seating_assignments')] : []   // akun khusus Golf tidak boleh/perlu membaca data tenant
    let t = 0
    if (canTenant && role !== 'petugas') t = window.setTimeout(() => { ['invitations', 'tenants', 'attendance', 'representatives'].forEach(n => rel.push(warmCol(n))) }, 1200)
    return () => { window.clearTimeout(t); rel.forEach(f => f()) }
  }, [role, canTenant])

  const side = (
    <aside className={cn('flex h-full flex-col border-r border-slate-200 bg-white', mini ? 'w-[68px]' : 'w-64', drawer && 'pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] lg:pb-0')}>
      <div className="flex h-16 items-center gap-2.5 border-b border-gold-500/40 bg-brand-900 px-4 text-white">
        {event?.logo_url ? <img src={event.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-lg object-contain" /> : <Trophy className="h-10 w-10 shrink-0" />}
        {!mini && <div className="min-w-0"><div className="truncate font-display text-sm font-bold leading-tight gold-text">{access === 'golf' ? 'Golf Networking' : event?.event_name?.replace(/^Industropolis Batang\s+/i, '') || 'Tenant Excellence Awards'}</div><div className="text-[11px] text-white/70">{access === 'golf' ? 'IBEX 2026 · 12 Des 2026' : `Registrasi Tenant${event?.subtitle ? ` · ${event.subtitle}` : ''}`}</div></div>}
        {drawer && <button className="btn ml-auto !p-1.5 text-white hover:bg-white/10 lg:hidden" aria-label="Tutup menu" onClick={() => setDrawer(false)}><X size={18} /></button>}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2.5" aria-label="Menu utama">
        {groups.map(g => {
          const single = g.items.length === 1, isOpen = open[g.label] ?? true
          if (mini || single) return <NavLink key={g.label} to={g.items[0].to} title={g.label} onClick={() => setDrawer(false)}
            className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100', mini && 'justify-center px-0')}>{g.icon}{!mini && g.label}</NavLink>
          return <div key={g.label}>
            <button className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100" onClick={() => setOpen(o => ({ ...o, [g.label]: !isOpen }))} aria-expanded={isOpen}>
              {g.icon}<span className="flex-1 text-left">{g.label}</span><ChevronDown size={14} className={cn('transition', !isOpen && '-rotate-90')} /></button>
            {isOpen && <div className="ml-5 mt-0.5 space-y-0.5 border-l border-slate-200 pl-3">{g.items.map(i =>
              <NavLink key={i.to} to={i.to} end onClick={() => setDrawer(false)} className={({ isActive }) => cn('block rounded-md px-3 py-1.5 text-sm', isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-100')}>{i.label}</NavLink>)}</div>}
          </div>
        })}
      </nav>
      <div className="hidden border-t border-slate-200 p-2.5 lg:block"><button className="btn btn-ghost w-full" onClick={toggleCollapse} aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}>{collapsed ? <ChevronsRight size={18} /> : <><ChevronsLeft size={18} /> Ciutkan</>}</button></div>
    </aside>
  )

  return (
    <div className="flex h-dvh overflow-hidden">
      <div className="hidden lg:block">{side}</div>
      {drawer && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-slate-900/50" onClick={() => setDrawer(false)} /><div className="absolute inset-y-0 left-0 w-64 shadow-xl">{side}</div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4">
          <button className="btn btn-ghost !p-2 lg:hidden" aria-label="Buka menu" onClick={() => setDrawer(true)}><Menu size={20} /></button>
          <div className="min-w-0 flex-1 truncate text-sm font-medium text-slate-600">{access === 'golf' ? GOLF_EVENT.name : event?.event_name || 'Tenant Excellence Awards'}</div>
          <div className="relative">
            <button className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100" onClick={() => setMenu(m => !m)} aria-haspopup="menu" aria-expanded={menu}>
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-900 text-sm font-semibold text-gold-300">{(profile?.full_name || '?')[0].toUpperCase()}</div>
              <div className="hidden text-left sm:block"><div className="text-sm font-medium leading-tight">{profile?.full_name}</div><div className="text-[11px] text-slate-500">{role && roleTitle(role, access)}</div></div></button>
            {menu && <><div className="fixed inset-0 z-30" onClick={() => setMenu(false)} /><div className="absolute right-0 z-40 mt-1 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg" role="menu">
              <div className="truncate px-3 py-1.5 text-xs text-slate-500">{profile?.email}</div>
              <button className="btn btn-ghost w-full !justify-start" role="menuitem" onClick={() => { setMenu(false); setPwd(true) }}><KeyRound size={16} /> Ganti password</button>
              <button className="btn btn-ghost w-full !justify-start text-rose-600" role="menuitem" onClick={() => { setMenu(false); void logout() }}><LogOut size={16} /> Keluar</button></div></>}
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] sm:p-6 sm:pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))]"><div className="mx-auto max-w-7xl"><Suspense fallback={<div className="space-y-3" aria-busy="true"><Skeleton className="h-7 w-1/3" /><Skeleton className="h-24" /><Skeleton className="h-56" /></div>}><Outlet /></Suspense></div>
          <footer className="mx-auto mt-8 max-w-7xl pb-2 text-center text-xs text-slate-400">Created by Sumber Rejeki Tech · sumberrejekitech.web.id</footer></main>
      </div>
      {pwd && <ChangePassword onClose={() => setPwd(false)} />}
    </div>
  )
}
