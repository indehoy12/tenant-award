import { Check, Minus } from 'lucide-react'
import { PageHeader } from '../components/ui'

const Y = <Check size={16} className="mx-auto text-emerald-600" aria-label="Diizinkan" />, N = <Minus size={16} className="mx-auto text-slate-300" aria-label="Tidak diizinkan" />
const P = <span className="text-xs font-medium text-amber-600">Terbatas</span>
const ROWS: [string, React.ReactNode, React.ReactNode, React.ReactNode][] = [
  ['Dashboard (lengkap)', Y, Y, N], ['Dashboard registrasi, scan QR, data kehadiran', Y, Y, Y],
  ['Kelola tenant, import/export', Y, Y, N], ['Kelola nama perwakilan sebelum acara', Y, Y, N], ['Ubah nama/jumlah perwakilan saat check-in', Y, Y, Y],
  ['Undangan, QR Code, kirim email & WhatsApp', Y, Y, N], ['Laporan (5 jenis) & export XLSX/CSV', Y, Y, N], ['Riwayat check-in', Y, Y, Y],
  ['Pengaturan acara', Y, Y, N], ['Pengaturan email, WhatsApp, sistem & uji integrasi', Y, N, N], ['Melihat nilai API key / rahasia', N, N, N],
  ['Kelola akun pengguna', Y, P, N], ['Membuat/mengubah akun Superadmin, reset password', Y, N, N],
  ['Membuka modul Tenant Award', Y, P, P], ['Membuka modul Golf Networking', Y, P, P], ['Audit log', Y, P, N], ['Menghapus / mengubah audit log atau riwayat check-in', N, N, N],
]
export default function Roles() {
  return <>
    <PageHeader title="Role dan Hak Akses" subtitle="Pembatasan ditegakkan di backend (Netlify Functions) dan database (Row Level Security), bukan hanya menyembunyikan menu." />
    <div className="card overflow-x-auto"><table className="min-w-full divide-y divide-slate-200"><thead className="bg-slate-50"><tr><th className="th">Hak akses</th><th className="th text-center">Superadmin</th><th className="th text-center">Admin</th><th className="th text-center">Petugas Registrasi</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{ROWS.map(([k, a, b, c]) => <tr key={k}><td className="td">{k}</td><td className="td text-center">{a}</td><td className="td text-center">{b}</td><td className="td text-center">{c}</td></tr>)}</tbody></table></div>
    <div className="mt-4 space-y-1 text-sm text-slate-600">
      <p><b>Admin — terbatas:</b> hanya mengelola akun operasional (Admin & Petugas), tidak dapat membuat/mengubah/menonaktifkan Superadmin, tidak dapat mengubah role sendiri, dan hanya melihat audit log operasional (bukan log akun, login, dan pengaturan sistem).</p>
      <p><b>Akses acara:</b> setiap akun Admin/Petugas diberi akses <i>Tenant Award</i>, <i>Golf</i>, atau keduanya (kolom “Terbatas” di atas). Admin Golf tidak melihat menu maupun data tenant, begitu pula sebaliknya; Superadmin selalu memegang keduanya. Pembatasan ditegakkan di backend dan aturan Firestore.</p>
      <p><b>Petugas:</b> hanya melihat informasi tenant yang diperlukan untuk check-in (nama, kontak, kode undangan); tanpa email/WhatsApp tenant.</p></div>
  </>
}
