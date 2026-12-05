// Tautan undangan siap pakai: diambil sekali dari server (tanpa audit), disimpan di memori, lalu dipakai ulang sehingga tombol "Salin" langsung bekerja.
// Kunci cache memuat token_version, jadi setelah QR dibuat ulang (di perangkat mana pun) tautan lama tidak pernah dipakai lagi.
import { useEffect } from 'react'
import { callFn, logActivity } from './api'
import type { Invitation } from './types'

export interface LinkItem { id: string; code: string; token: string; link: string }
const cache = new Map<string, LinkItem & { v: number }>(), inflight = new Map<string, Promise<void>>()
const key = (i: Pick<Invitation, 'id' | 'token_version'>) => `${i.id}:${i.token_version}`
const fresh = (i: Pick<Invitation, 'id' | 'token_version'>) => { const h = cache.get(i.id); return h && h.v === i.token_version ? h : undefined }

/** Dipanggil saat keluar akun supaya tautan akun sebelumnya tidak tertinggal di memori. */
export const clearLinks = () => { cache.clear(); inflight.clear() }

async function fetchBatch(list: Pick<Invitation, 'id' | 'token_version'>[]) {
  const todo = list.filter(i => !fresh(i)); if (!todo.length) return
  const wait: Promise<void>[] = [], mine: typeof todo = []
  for (const i of todo) { const p = inflight.get(key(i)); if (p) wait.push(p); else mine.push(i) }
  if (mine.length) {
    const p = callFn<{ items: (LinkItem & { token_version?: number })[] }>('invitations', { action: 'reveal', quiet: true, ids: mine.map(i => i.id) }).then(r => {
      const ver = new Map(mine.map(i => [i.id, i.token_version]))
      for (const it of r.items) cache.set(it.id, { id: it.id, code: it.code, token: it.token, link: it.link, v: ver.get(it.id) ?? 0 })
    }).finally(() => mine.forEach(i => inflight.delete(key(i))))
    mine.forEach(i => inflight.set(key(i), p)); wait.push(p)
  }
  await Promise.all(wait)
}

/** Tautan satu undangan: dari cache (instan) atau dari server. Pemakaian dicatat ke audit di latar belakang, tanpa membuat pengguna menunggu. */
export async function getLink(inv: Invitation, why?: { action: string; text: string }): Promise<LinkItem> {
  await fetchBatch([inv])
  const it = cache.get(inv.id); if (!it) throw new Error('Tautan tidak dapat diambil.')
  if (why) void logActivity(why.action, 'undangan', `${why.text} (${it.code})`)
  return it
}

/** Memuat semua tautan di latar belakang (bertahap, saat browser senggang) agar klik "Salin" pertama pun sudah instan. */
export function prefetchLinks(list: Invitation[]) {
  const todo = list.filter(i => i.is_active && !fresh(i)); if (!todo.length) return () => {}
  let stop = false
  const rIC = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  const idle = (f: () => void) => { if (rIC) rIC.call(window, f, { timeout: 1500 }); else window.setTimeout(f, 200) }
  const run = async () => { for (let i = 0; i < todo.length && !stop; i += 100) { await fetchBatch(todo.slice(i, i + 100)).catch(() => {}); await new Promise<void>(r => idle(r)) } }
  idle(() => { void run() })
  return () => { stop = true }
}
export const useLinkPrefetch = (list: Invitation[]) => {
  const sig = list.length ? `${list.length}:${list.reduce((s, i) => s + i.token_version, 0)}` : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (sig) return prefetchLinks(list) }, [sig])
}
