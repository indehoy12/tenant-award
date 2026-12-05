import { useCallback, useSyncExternalStore } from 'react'
import { collection, doc, limit as qLimit, onSnapshot, orderBy, query, type Unsubscribe } from 'firebase/firestore'
import { db } from './firebase'
import { clearLinks } from './links'

// Penyimpanan data langsung (realtime) yang DIPAKAI BERSAMA, seperti pada sistem seminar: satu koleksi hanya didengarkan sekali walau dipakai
// beberapa halaman sekaligus, dan tetap hidup 45 detik setelah halaman ditutup. Setelah pembacaan awal, Firestore hanya mengirim dokumen yang BERUBAH,
// jadi tidak ada polling dan kuota baca tetap hemat.
export interface ColState<T> { rows: T[]; loading: boolean; error: boolean }
interface Entry { snap: unknown; awal: unknown; subs: Set<() => void>; unsub: Unsubscribe | null; timer: ReturnType<typeof setTimeout> | undefined; start: (emit: (s: unknown) => void) => Unsubscribe }
const store = new Map<string, Entry>()
const lepas = (e: Entry) => { e.unsub?.(); e.unsub = null }
function ambil(key: string, start: Entry['start'], awal: unknown): Entry {
  let e = store.get(key)
  if (!e) { e = { snap: awal, awal, subs: new Set(), unsub: null, timer: undefined, start }; store.set(key, e) }
  return e
}
function usePakai<T>(e: Entry): T {
  const sub = useCallback((cb: () => void) => {
    clearTimeout(e.timer); e.subs.add(cb)
    if (!e.unsub) e.unsub = e.start(s => { e.snap = s; e.subs.forEach(f => f()) })
    return () => { e.subs.delete(cb); if (!e.subs.size) e.timer = setTimeout(() => { if (!e.subs.size) { lepas(e); e.snap = e.awal } }, 45000) }
  }, [e])
  return useSyncExternalStore(sub, () => e.snap as T)
}
/** Dipanggil saat keluar akun: semua data dilepas supaya akun berikutnya tidak melihat data akun sebelumnya. */
export function resetLive() { clearLinks(); store.forEach(e => { clearTimeout(e.timer); lepas(e); e.snap = e.awal }); store.clear() }

const KOSONG: ColState<never> = { rows: [], loading: false, error: false }
const AWAL: ColState<never> = { rows: [], loading: true, error: false }
const NOOP: Entry = { snap: KOSONG, awal: KOSONG, subs: new Set(), unsub: null, timer: undefined, start: () => () => {} }

const colEntry = (name: string, opt: { order?: string; max?: number }) => ambil(`c|${name}|${opt.order || ''}|${opt.max || ''}`, emit => {
  let last: unknown[] = []
  const cons = [...(opt.order ? [orderBy(opt.order, 'desc')] : []), ...(opt.max ? [qLimit(opt.max)] : [])]
  return onSnapshot(query(collection(db, name), ...cons),
    s => { last = s.docs.map(d => ({ id: d.id, ...d.data() })); emit({ rows: last, loading: false, error: false }) },
    er => { console.error(`Gagal membaca koleksi ${name}:`, er.code, er.message); emit({ rows: last, loading: false, error: true }) })
}, AWAL)

/** Data koleksi secara langsung. `enabled=false` tidak membuka koneksi sama sekali (untuk koleksi yang role-nya tidak boleh membaca). */
export function useCol<T>(name: string, opt: { order?: string; max?: number } = {}, enabled = true): ColState<T> {
  return usePakai<ColState<T>>(enabled ? colEntry(name, opt) : NOOP)
}

/** Memanaskan koleksi di latar belakang (tanpa merender ulang apa pun): data sudah siap saat halaman yang memakainya dibuka. Mengembalikan fungsi pelepas. */
const KEEP = () => {}
export function warmCol(name: string, opt: { order?: string; max?: number } = {}) {
  const e = colEntry(name, opt)
  clearTimeout(e.timer); e.subs.add(KEEP)
  if (!e.unsub) e.unsub = e.start(s => { e.snap = s; e.subs.forEach(f => f()) })
  return () => { e.subs.delete(KEEP); if (!e.subs.size) e.timer = setTimeout(() => { if (!e.subs.size) { lepas(e); e.snap = e.awal } }, 45000) }
}

export interface DocState<T> { data: T | null; loading: boolean; error: boolean }
const D_AWAL: DocState<never> = { data: null, loading: true, error: false }
const D_NOOP: Entry = { snap: { data: null, loading: false, error: false }, awal: D_AWAL, subs: new Set(), unsub: null, timer: undefined, start: () => () => {} }
/** Satu dokumen secara langsung (mis. event/main). */
export function useDocLive<T>(col: string, id: string, enabled = true): DocState<T> {
  const e = enabled ? ambil(`d|${col}|${id}`, emit => onSnapshot(doc(db, col, id),
    s => emit({ data: s.exists() ? ({ id: s.id, ...s.data() } as T) : null, loading: false, error: false }),
    er => { console.error(`Gagal membaca dokumen ${col}/${id}:`, er.code); emit({ data: null, loading: false, error: true }) }), D_AWAL) : D_NOOP
  return usePakai<DocState<T>>(e)
}
