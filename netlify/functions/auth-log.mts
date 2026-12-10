// Mencatat login berhasil/gagal dan logout ke audit log (menyimpan IP dan user agent). Password tidak pernah dikirim ke sini.
import { json, configError, fdb, requireCaller, isResponse, audit, clientIp, guard } from '../lib/common.mts'

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const { event, email } = await req.json().catch(() => ({})) as { event?: string; email?: string }
  const ua = (req.headers.get('user-agent') || '').slice(0, 300), ip = clientIp(req)
  if (event === 'login_failed') {
    const e = String(email || '').slice(0, 120).replace(/[\u0000-\u001f]/g, '')
    await audit({ db: fdb(), ip, ua }, 'login_gagal', 'auth', `Login gagal untuk ${e || '(kosong)'}`, { new: { email: e } })
    return json({ ok: true })
  }
  if (event === 'login_success' || event === 'logout') {
    const c = await requireCaller(req, ['superadmin', 'admin', 'petugas'], 'any'); if (isResponse(c)) return c
    await audit(c, event === 'logout' ? 'logout' : 'login', 'auth', event === 'logout' ? 'Logout' : 'Login berhasil')
    return json({ ok: true })
  }
  return json({ error: 'Peristiwa tidak dikenal.' }, 400)
})
