// Manajemen akun (Superadmin penuh; Admin terbatas pada akun operasional). Aksi: create | update | reset_password
// Login memakai Firebase Authentication; profil/role disimpan di koleksi `users` (id dokumen = UID).
import { randomBytes } from 'node:crypto'
import { json, configError, requireCaller, isResponse, audit, nowIso, guard, ACCESS, accessOf, type Role, type Profile, type Access, clearProfileCache } from '../lib/common.mts'
import { isEmail } from '../../shared/codes.ts'

const ROLES: Role[] = ['superadmin', 'admin', 'petugas']
const tempPassword = () => randomBytes(12).toString('base64url').slice(0, 14) + 'a1'

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin']); if (isResponse(c)) return c
  const b = await req.json().catch(() => ({})) as { action?: string; id?: string; full_name?: string; email?: string; password?: string; role?: Role; access?: Access; is_active?: boolean }
  const isSuper = c.profile.role === 'superadmin', users = c.db.collection('users')

  if (b.action === 'create') {
    const full_name = (b.full_name || '').trim(), email = (b.email || '').trim().toLowerCase(), role = b.role as Role
    if (!full_name || !isEmail(email) || !ROLES.includes(role)) return json({ error: 'Nama, email, dan role wajib diisi dengan benar.' }, 400)
    if (role === 'superadmin' && !isSuper) return json({ error: 'Hanya Superadmin yang dapat membuat akun Superadmin.' }, 403)
    if ((b.password || '').length < 10) return json({ error: 'Password minimal 10 karakter.' }, 400)
    let uid: string
    try { uid = (await c.auth.createUser({ email, password: b.password!, displayName: full_name, emailVerified: true })).uid }
    catch (e) { const code = (e as { code?: string }).code || ''; return json({ error: code === 'auth/email-already-exists' ? 'Email sudah terdaftar.' : `Gagal membuat akun: ${(e as Error).message}` }, 400) }
    const ts = nowIso(), access: Access = role === 'superadmin' ? 'all' : ACCESS.includes(b.access as Access) ? b.access as Access : 'all'
    try { await users.doc(uid).set({ full_name, email, role, access, is_active: true, created_at: ts, updated_at: ts }) }
    catch (e) { await c.auth.deleteUser(uid); return json({ error: `Gagal membuat profil: ${(e as Error).message}` }, 400) }
    await audit(c, 'buat_akun', 'pengguna', `Membuat akun ${email} (${role}, akses ${access})`, { new: { email, role, access, full_name } })
    return json({ ok: true, id: uid })
  }

  const tS = await users.doc(/^[\w-]{6,128}$/.test(b.id || '') ? b.id! : 'x').get()
  const target = tS.exists ? ({ ...tS.data(), id: tS.id } as Profile) : null
  if (!target) return json({ error: 'Akun tidak ditemukan.' }, 404)
  const self = target.id === c.uid

  if (b.action === 'update') {
    const patch: Partial<Profile> = {}
    if (b.full_name !== undefined) { const n = b.full_name.trim(); if (!n) return json({ error: 'Nama tidak boleh kosong.' }, 400); patch.full_name = n }
    if (b.email !== undefined) { const e = b.email.trim().toLowerCase(); if (!isEmail(e)) return json({ error: 'Email tidak valid.' }, 400); patch.email = e }
    if (b.role !== undefined) { if (!ROLES.includes(b.role)) return json({ error: 'Role tidak valid.' }, 400); patch.role = b.role }
    if (b.is_active !== undefined) patch.is_active = !!b.is_active
    if (b.access !== undefined) { if (!ACCESS.includes(b.access)) return json({ error: 'Akses tidak valid.' }, 400); patch.access = b.access }
    if ((patch.role ?? target.role) === 'superadmin') patch.access = 'all'   // Superadmin selalu memegang kedua modul
    if (!isSuper) {   // batasan Admin (PRD 5.2)
      if (target.role === 'superadmin') return json({ error: 'Admin tidak dapat mengubah akun Superadmin.' }, 403)
      if (patch.role === 'superadmin') return json({ error: 'Admin tidak dapat menjadikan akun sebagai Superadmin.' }, 403)
      if (self && (patch.role !== undefined && patch.role !== target.role)) return json({ error: 'Admin tidak dapat mengubah hak akses sendiri.' }, 403)
    }
    if (self && patch.is_active === false) return json({ error: 'Anda tidak dapat menonaktifkan akun sendiri.' }, 400)
    if (target.role === 'superadmin' && (patch.role && patch.role !== 'superadmin' || patch.is_active === false)) {   // jangan sampai tidak ada Superadmin aktif
      const lain = (await users.where('role', '==', 'superadmin').where('is_active', '==', true).get()).docs.filter(d => d.id !== target.id)
      if (!lain.length) return json({ error: 'Harus selalu ada minimal satu Superadmin aktif.' }, 400)
    }
    const authPatch: { email?: string; disabled?: boolean; displayName?: string } = {}
    if (patch.email && patch.email !== target.email) authPatch.email = patch.email
    if (patch.is_active !== undefined) authPatch.disabled = !patch.is_active
    if (patch.full_name) authPatch.displayName = patch.full_name
    if (Object.keys(authPatch).length) {
      try { await c.auth.updateUser(target.id, authPatch) } catch (e) { return json({ error: `Gagal memperbarui akun login: ${(e as Error).message}` }, 400) }
    }
    if (patch.is_active === false) await c.auth.revokeRefreshTokens(target.id).catch(() => {})   // paksa keluar dari semua perangkat
    await users.doc(target.id).update({ ...patch, updated_at: nowIso() })
    const act = patch.is_active !== undefined && patch.is_active !== target.is_active ? (patch.is_active ? 'aktifkan_akun' : 'nonaktifkan_akun') : patch.role && patch.role !== target.role ? 'ubah_role' : patch.access && patch.access !== accessOf(target) ? 'ubah_akses' : 'ubah_akun'
    clearProfileCache(); await audit(c, act, 'pengguna', `Mengubah akun ${target.email}`, { old: { full_name: target.full_name, email: target.email, role: target.role, access: accessOf(target), is_active: target.is_active }, new: patch })
    return json({ ok: true })
  }

  if (b.action === 'reset_password') {
    if (!isSuper) return json({ error: 'Hanya Superadmin yang dapat mereset password.' }, 403)
    const password = tempPassword()
    try { await c.auth.updateUser(target.id, { password }) } catch (e) { return json({ error: (e as Error).message }, 400) }
    await c.auth.revokeRefreshTokens(target.id).catch(() => {})
    clearProfileCache(); await audit(c, 'reset_password', 'pengguna', `Reset password akun ${target.email}`)
    return json({ ok: true, password })   // ditampilkan sekali; minta pengguna menggantinya setelah login
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})
