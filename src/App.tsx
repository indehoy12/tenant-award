import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './lib/auth'
import { Layout } from './components/Layout'
import type { Role } from './lib/types'
import { firebaseReady } from './lib/firebase'
import Login from './pages/Login'

const Dashboard = lazy(() => import('./pages/Dashboard')), Tenants = lazy(() => import('./pages/Tenants')), ImportTenants = lazy(() => import('./pages/ImportTenants'))
const InvitationList = lazy(() => import('./pages/InvitationList')), GenerateQR = lazy(() => import('./pages/GenerateQR')), Distribution = lazy(() => import('./pages/Distribution'))
const RegDashboard = lazy(() => import('./pages/RegDashboard')), Scanner = lazy(() => import('./pages/Scanner')), Attendance = lazy(() => import('./pages/Attendance')), CheckinHistory = lazy(() => import('./pages/CheckinHistory'))
const Reports = lazy(() => import('./pages/Reports')), Users = lazy(() => import('./pages/Users')), Roles = lazy(() => import('./pages/Roles')), ActivityPage = lazy(() => import('./pages/ActivityPage'))
const Seating = lazy(() => import('./pages/Seating'))
const GolfDashboard = lazy(() => import('./pages/golf/GolfDashboard')), GolfGuests = lazy(() => import('./pages/golf/GolfGuests')), GolfInvitations = lazy(() => import('./pages/golf/GolfInvitations')), GolfDistribution = lazy(() => import('./pages/golf/GolfDistribution'))
const GolfScan = lazy(() => import('./pages/golf/GolfScan')), GolfAttendance = lazy(() => import('./pages/golf/GolfAttendance')), GolfHistory = lazy(() => import('./pages/golf/GolfHistory')), GolfReport = lazy(() => import('./pages/golf/GolfReport'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

// Halaman dimuat di latar belakang setelah login (bertahap, tidak mengganggu), jadi berpindah menu tidak menunggu unduhan.
const PREFETCH = {
  staff: [() => import('./pages/RegDashboard'), () => import('./pages/Scanner'), () => import('jsqr'), () => import('./pages/Attendance'), () => import('./pages/CheckinHistory')],
  adm: [() => import('./pages/Dashboard'), () => import('./pages/Tenants'), () => import('./pages/InvitationList'), () => import('./pages/GenerateQR'), () => import('./pages/Distribution'), () => import('./pages/Reports'), () => import('./pages/SettingsPage')],
}
const Loading = () => null   // tanpa kerangka/animasi loading; halaman sudah di-prefetch
const ADM: Role[] = ['superadmin', 'admin'], SUP: Role[] = ['superadmin'], ALL: Role[] = ['superadmin', 'admin', 'petugas']

/** Selain role, rute dibatasi menurut modul: /app/golf/* hanya untuk akses Golf; pengguna/aktivitas/pengaturan (khusus Superadmin) bebas; sisanya milik Tenant Award. */
function Guard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { role, canTenant, canGolf } = useAuth(), path = useLocation().pathname
  const mod = /^\/app\/golf(\/|$)/.test(path) ? canGolf : /^\/app\/(pengguna|aktivitas|pengaturan)(\/|$)/.test(path) ? true : canTenant
  return role && roles.includes(role) && mod ? <>{children}</> : <Navigate to="/" replace />
}
const G = (roles: Role[], el: ReactNode) => <Guard roles={roles}>{el}</Guard>

export default function App() {
  const { loading, profile, role, canTenant } = useAuth()
  useEffect(() => {
    if (!role || !canTenant) return   // akun khusus Golf tidak memuat halaman Tenant Award
    const list: (() => Promise<unknown>)[] = [...PREFETCH.staff, ...(role !== 'petugas' ? PREFETCH.adm : [])]
    const ids = list.map((f, i) => window.setTimeout(() => { void f().catch(() => {}) }, 10 + i * 35))
    return () => ids.forEach(window.clearTimeout)
  }, [role, canTenant])
  const missing = !firebaseReady   // halaman undangan publik tidak memakai Firebase di browser, jadi tetap bisa dibuka
  const cfgMissing = <div className="flex min-h-screen items-center justify-center p-6"><div className="card max-w-md p-6 text-sm"><h1 className="mb-2 text-lg font-semibold">Konfigurasi belum lengkap</h1>
    <p>Isi <code>VITE_FB_API_KEY</code>, <code>VITE_FB_AUTH_DOMAIN</code>, <code>VITE_FB_PROJECT_ID</code>, dan <code>VITE_FB_APP_ID</code> (file <code>.env</code> atau Environment variables Netlify), lalu build ulang.</p></div></div>
  const home = !canTenant ? (role === 'petugas' ? '/app/golf/scan' : '/app/golf') : role === 'petugas' ? '/app/registrasi' : '/app/dashboard'
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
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
          <Route path="golf" element={G(ALL, <GolfDashboard />)} />
          <Route path="golf/tamu" element={G(ALL, <GolfGuests />)} />
          <Route path="golf/undangan" element={G(ADM, <GolfInvitations />)} />
          <Route path="golf/distribusi" element={G(ADM, <GolfDistribution />)} />
          <Route path="golf/scan" element={G(ALL, <GolfScan />)} />
          <Route path="golf/kehadiran" element={G(ALL, <GolfAttendance />)} />
          <Route path="golf/riwayat" element={G(ALL, <GolfHistory />)} />
          <Route path="golf/laporan" element={G(ADM, <GolfReport />)} />
          <Route path="laporan" element={G(ADM, <Reports />)} />
          <Route path="laporan/*" element={<Navigate to="/app/laporan" replace />} />
          <Route path="pengguna" element={G(SUP, <Users />)} />
          <Route path="pengguna/tambah" element={G(SUP, <Users openAdd />)} />
          <Route path="pengguna/role" element={G(SUP, <Roles />)} />
          <Route path="aktivitas/:mode" element={G(SUP, <ActivityPage />)} />
          <Route path="pengaturan/acara" element={G(SUP, <SettingsPage tab="acara" />)} />
          <Route path="pengaturan/template" element={G(SUP, <SettingsPage tab="template" />)} />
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
