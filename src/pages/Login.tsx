import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useEvent } from '../lib/event'
import { Alert, Field, useUI } from '../components/ui'
import { Logos, Trophy, splitTitle } from '../components/Brand'

export default function Login() {
  const ui = useUI()
  const { signIn, profile, role } = useAuth(), { event } = useEvent(), nav = useNavigate()
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  if (profile) return <Navigate to={role === 'petugas' ? '/app/registrasi' : '/app/dashboard'} replace />
  const [brand, title] = splitTitle(event?.event_name || 'Industropolis Batang Tenant Excellence Awards 2026')
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return
    setBusy(true); setErr('')
    try { await signIn(email, pw) } catch (x) { setErr((x as Error).message); void ui.error((x as Error).message, 'Login gagal'); setBusy(false); return }
    nav('/', { replace: true })
  }
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-brand-900 p-4 pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))]">
      <Logos className="w-full max-w-sm" />
      <div className="text-center text-white">
        <Trophy className="mx-auto h-20 w-20" />
        {brand && <div className="mt-1 font-display text-xs font-bold uppercase tracking-[0.35em]">{brand}</div>}
        <h1 className="gold-text font-display text-3xl leading-tight sm:text-4xl">{title}</h1>
        <div className="gold-rule my-2" /><div className="font-display text-xs font-bold uppercase tracking-[0.4em]">Registration System</div>
      </div>
      <form onSubmit={submit} className="card pop w-full max-w-sm space-y-4 border-gold-500/60 p-6 shadow-2xl">
        <p className="text-center text-sm text-slate-500">Masuk dengan akun panitia</p>
        {err && <Alert tone="error">{err}</Alert>}
        <Field label="Email" htmlFor="email"><input id="email" type="email" className="input" autoComplete="username" required autoFocus value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password" htmlFor="pw"><input id="pw" type="password" className="input" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <button className="btn btn-primary w-full" disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Masuk</button>
        <p className="text-center text-xs text-slate-400">Tidak tersedia pendaftaran mandiri. Hubungi Superadmin untuk akun.</p>
      </form>
    </div>
  )
}
