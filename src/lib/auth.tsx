import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut, type User } from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db } from './firebase'
import { resetLive } from './live'
import { callFn } from './api'
import type { Access, Profile, Role } from './types'

interface AuthCtx {
  loading: boolean; session: User | null; profile: Profile | null; role: Role | null
  /** Modul yang boleh dibuka akun ini */ access: Access; canTenant: boolean; canGolf: boolean
  signIn(email: string, password: string): Promise<void>; signOut(): Promise<void>
}
const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx)
export const useAuth = () => useContext(Ctx)

const logAuth = (event: string, email?: string) => callFn('auth-log', { event, email }).catch(() => {})
/** Profil/role ada di koleksi `users` (id dokumen = UID). Akun tanpa profil atau yang dinonaktifkan tidak boleh masuk. */
let pend: { uid: string; p: Promise<Profile | null> } | null = null
const fetchProfile = (uid: string): Promise<Profile | null> => {
  if (pend?.uid === uid) return pend.p   // login memicu dua pembacaan sekaligus; cukup satu
  const p = (async () => { const s = await getDoc(doc(db, 'users', uid)); const d = s.data(); return d && d.is_active ? ({ ...d, id: uid } as Profile) : null })()
  pend = { uid, p }; const clear = () => { setTimeout(() => { if (pend?.p === p) pend = null }, 1500) }; p.then(clear, clear)
  return p
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<User | null>(null), [profile, setProfile] = useState<Profile | null>(null), [loading, setLoading] = useState(true)

  useEffect(() => onAuthStateChanged(auth, async u => {
    if (!u) { resetLive(); setSession(null); setProfile(null); setLoading(false); return }
    try {
      const p = await fetchProfile(u.uid)
      if (!p) { await fbSignOut(auth); setSession(null); setProfile(null) } else { setSession(u); setProfile(p) }
    } catch { setSession(u); setProfile(null) }
    setLoading(false)
  }), [])

  const signIn = useCallback(async (email: string, password: string) => {
    let u: User
    try { u = (await signInWithEmailAndPassword(auth, email.trim(), password)).user } catch { void logAuth('login_failed', email); throw new Error('Email atau password salah.') }
    const p = await fetchProfile(u.uid).catch(() => null)
    if (!p) { await fbSignOut(auth); void logAuth('login_failed', email); throw new Error('Akun Anda tidak aktif atau belum terdaftar. Hubungi Superadmin.') }
    setProfile(p); setSession(u)
    void logAuth('login_success')
  }, [])

  const signOut = useCallback(async () => { void logAuth('logout'); resetLive(); await fbSignOut(auth); setProfile(null); setSession(null) }, [])

  const role = profile?.role ?? null, access: Access = role === 'superadmin' ? 'all' : profile?.access === 'tenant' || profile?.access === 'golf' ? profile.access : 'all'
  const value = useMemo(() => ({ loading, session, profile, role, access, canTenant: access !== 'golf', canGolf: access !== 'tenant', signIn, signOut }), [loading, session, profile, role, access, signIn, signOut])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
