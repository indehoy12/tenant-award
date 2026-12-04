import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { Layout } from './components/Layout'
import { Skeleton } from './components/ui'
import type { Role } from './lib/types'
import { firebaseReady } from './lib/firebase'
import Login from './pages/Login'

const Dashboard = lazy(() => import('./pages/Dashboard')), Tenants = lazy(() => import('./pages/Tenants')), ImportTenants = lazy(() => import('./pages/ImportTenants'))
const InvitationList = lazy(() => import('./pages/InvitationList')), GenerateQR = lazy(() => import('./pages/GenerateQR')), Distribution = lazy(() => import('./pages/Distribution'))
const RegDashboard = lazy(() => import('./pages/RegDashboard')), Scanner = lazy(() => import('./pages/Scanner')), Attendance = lazy(() => import('./pages/Attendance')), CheckinHistory = lazy(() => import('./pages/CheckinHistory'))
const Reports = lazy(() => import('./pages/Reports')), Users = lazy(() => import('./pages/Users')), Roles = lazy(() => import('./pages/Roles')), ActivityPage = lazy(() => import('./pages/ActivityPage'))
const Seating = lazy(() => import('./pages/Seating'))
const SettingsPage = lazy(() => import('./pages/SettingsPage')), PublicInvitation = lazy(() => import('./pages/PublicInvitation'))

// Halaman dimuat di latar belakang setelah login (bertahap, tidak mengganggu), jadi berpindah menu tidak menunggu unduhan.
const PREFETCH = {
  staff: [() => import('./pages/RegDashboard'), () => import('./pages/Scanner'), () => import('jsqr'), () => import('./pages/Attendance'), () => import('./pages/CheckinHistory')],
  adm: [() => import('./pages/Dashboard'), () => import('./pages/Tenants'), () => import('./pages/InvitationList'), () => import('./pages/GenerateQR'), () => import('./pages/Distribution'), () => import('./pages/Reports'), () => import('./pages/SettingsPage')],
}
const Loading = () => <div className="space-y-3 p-6" aria-busy="true" aria-label="Memuat"><Skeleton className="h-7 w-1/3" /><Skeleton className="h-24" /><Skeleton className="h-56" /></div>
const ADM: Role[] = ['superadmin', 'admin'], SUP: Role[] = ['superadmin'], ALL: Role[] = ['superadmin', 'admin', 'petugas']

function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { role } = useAuth()
  return role && roles.includes(role) ? <>{children}</> : <Navigate to="/" replace />
}
const G = (roles: Role[], el: ReactNode) => <Guard roles={roles}>{el}</Guard>

export default function App() {
  const { loading, profile, role } = useAuth()
  useEffect(() => {
    if (!role) return
    const list: (() => Promise<unknown>)[] = [...PREFETCH.staff, ...(role !== 'petugas' ? PREFETCH.adm : [])]
    const ids = list.map((f, i) => window.setTimeout(() => { void f().catch(() => {}) }, 800 + i * 350))
    return () => ids.forEach(window.clearTimeout)
  }, [role])
  const missing = !firebaseReady   // halaman undangan publik tidak memakai Firebase di browser, jadi tetap bisa dibuka
  const cfgMissing = <div className="flex min-h-screen items-center justify-center p-6"><div className="card max-w-md p-6 text-sm"><h1 className="mb-2 text-lg font-semibold">Konfigurasi belum lengkap</h1>
    <p>Isi <code>VITE_FB_API_KEY</code>, <code>VITE_FB_AUTH_DOMAIN</code>, <code>VITE_FB_PROJECT_ID</code>, dan <code>VITE_FB_APP_ID</code> (file <code>.env</code> atau Environment variables Netlify), lalu build ulang.</p></div></div>
  const home = role === 'petugas' ? '/app/registrasi' : '/app/dashboard'
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/undangan/:token" element={<PublicInvitation />} />
        <Route path="/login" element={missing ? cfgMissing : <Login />} />
        <Route path="/app" element={missing ? cfgMissing : loading ? <Loading /> : profile ? <Layout /> : <Navigate to="/login" replace />}>
          <Route index element={<Navigate to={home} replace />} />
          <Route path="dashboard" element={G(ADM, <Dashboard />)} />
          <Route path="tenant" element={G(ADM, <Tenants />)} />
          <Route path="tenant/import" element={G(ADM, <ImportTenants />)} />
          <Route path="undangan" element={G(ADM, <InvitationList />)} />
          <Route path="undangan/generate" element={G(ADM, <GenerateQR />)} />
          <Route path="undangan/distribusi" element={G(ADM, <Distribution />)} />
          <Route path="undangan/status" element={<Navigate to="/app/undangan/distribusi" replace />} />
          <Route path="registrasi" element={G(ALL, <RegDashboard />)} />
          <Route path="registrasi/scan" element={G(ALL, <Scanner />)} />
          <Route path="registrasi/kehadiran" element={G(ALL, <Attendance />)} />
          <Route path="registrasi/riwayat" element={G(ALL, <CheckinHistory />)} />
          <Route path="seating" element={G(ALL, <Seating tab="denah" />)} />
          <Route path="seating/alokasi" element={G(ADM, <Seating tab="alokasi" />)} />
          <Route path="seating/meja" element={G(ADM, <Seating tab="meja" />)} />
          <Route path="laporan" element={G(ADM, <Reports />)} />
          <Route path="laporan/*" element={<Navigate to="/app/laporan" replace />} />
          <Route path="pengguna" element={G(SUP, <Users />)} />
          <Route path="pengguna/tambah" element={G(SUP, <Users openAdd />)} />
          <Route path="pengguna/role" element={G(SUP, <Roles />)} />
          <Route path="aktivitas/:mode" element={G(SUP, <ActivityPage />)} />
          <Route path="pengaturan/acara" element={G(SUP, <SettingsPage tab="acara" />)} />
          <Route path="pengaturan/email" element={G(SUP, <SettingsPage tab="email" />)} />
          <Route path="pengaturan/whatsapp" element={G(SUP, <SettingsPage tab="whatsapp" />)} />
          <Route path="pengaturan/sistem" element={G(SUP, <SettingsPage tab="sistem" />)} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Route>
        <Route path="*" element={loading ? <Loading /> : <Navigate to={profile ? home : '/login'} replace />} />
      </Routes>
    </Suspense>
  )
}
