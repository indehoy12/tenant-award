import { useMemo, useRef, useState } from 'react'
import { Armchair, Maximize2, Minimize2, Pencil, Plus, Search, Shuffle, Trash2, ZoomIn, ZoomOut, ArrowLeftRight, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useCol } from '../lib/live'
import { useTenants } from '../lib/data'
import { layout, seatFn, seatId, seatText, useSeating, type SeatAsg, type SeatTable } from '../lib/seating'
import type { AttendanceOverview, Representative, TenantRow } from '../lib/types'
import { cn } from '../lib/utils'
import { DataTable, type Column } from '../components/DataTable'
import { Alert, Badge, Field, Modal, PageHeader, StatCard, useUI } from '../components/ui'

type Tab = 'denah' | 'alokasi' | 'meja'
const TABS: { id: Tab; label: string; to: string; admin?: boolean }[] = [{ id: 'denah', label: 'Denah Interaktif', to: '/app/seating' }, { id: 'alokasi', label: 'Alokasi Kursi', to: '/app/seating/alokasi', admin: true }, { id: 'meja', label: 'Manajemen Meja', to: '/app/seating/meja', admin: true }]

/** Siapa yang sudah hadir (untuk warna kursi/meja): perwakilan berstatus hadir, atau tenant yang sudah check-in untuk kursi tanpa nama. */
function useArrived() {
  const ov = useCol<AttendanceOverview>('overview'), reps = useCol<Representative>('representatives')
  return useMemo(() => {
    const t = new Set(ov.rows.filter(r => r.checked_in).map(r => r.tenant_id)), r = new Set(reps.rows.filter(x => x.attendance_status === 'hadir').map(x => x.id))
    return (a: SeatAsg) => a.kind === 'assigned' && (a.representative_id ? r.has(a.representative_id) : !!a.tenant_id && t.has(a.tenant_id))
  }, [ov.rows, reps.rows])
}

export default function Seating({ tab }: { tab: Tab }) {
  const { role } = useAuth(), admin = role === 'superadmin' || role === 'admin', s = useSeating()
  if (tab !== 'denah' && !admin) return null
  const st = s.stats
  return <>
    <PageHeader title={tab === 'denah' ? 'Denah Interaktif' : tab === 'alokasi' ? 'Alokasi Kursi' : 'Manajemen Meja'} subtitle="Satu kursi hanya untuk satu orang. Perubahan langsung terlihat oleh petugas registrasi." />
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard label="Meja" value={st.tables} icon={<Armchair size={18} />} /><StatCard label="Kursi" value={st.seats} tone="blue" />
      <StatCard label="Teralokasi" value={st.used} tone="green" /><StatCard label="Cadangan" value={st.reserved} tone="amber" /><StatCard label="Kosong" value={st.free} tone="gray" />
    </div>
    {s.error && <div className="mb-4"><Alert tone="error">Data seating gagal dimuat. Periksa koneksi atau hak akses, lalu muat ulang.</Alert></div>}
    {tab === 'denah' && <Denah s={s} admin={admin} />}
    {tab === 'alokasi' && <Alokasi s={s} />}
    {tab === 'meja' && <Meja s={s} />}
  </>
}
type S = ReturnType<typeof useSeating>

/* ------------------------------------------------------------------ Denah */
function Denah({ s, admin }: { s: S; admin: boolean }) {
  const [zoom, setZoom] = useState(1), [q, setQ] = useState(''), [open, setOpen] = useState<number | null>(null), [fs, setFs] = useState(false), box = useRef<HTMLDivElement>(null)
  const arrived = useArrived(), pos = useMemo(() => layout(s.tables), [s.tables])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = useMemo(() => { if (!words.length) return null; const h = new Set<number>(); s.asg.forEach(a => { const t = `${a.company_name || ''} ${a.label || ''} meja ${a.table_no}`.toLowerCase(); if (words.every(w => t.includes(w))) h.add(a.table_no) }); s.tables.forEach(t => { if (words.every(w => `meja ${t.number} ${t.label || ''} ${t.host || ''}`.toLowerCase().includes(w))) h.add(t.number) }); return h }, [words.join(' '), s.asg, s.tables])  // eslint-disable-line
  const toggleFs = async () => { try { if (document.fullscreenElement) { await document.exitFullscreen(); setFs(false) } else { await box.current?.requestFullscreen(); setFs(true) } } catch { /* tidak didukung */ } }
  const size = s.tables.length > 30 ? 7 : s.tables.length > 14 ? 8.5 : 10
  return <>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1 sm:max-w-sm"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className="input !pl-9" type="search" placeholder="Cari tamu, perusahaan, atau nomor meja…" aria-label="Cari tamu" value={q} onChange={e => setQ(e.target.value)} /></div>
      {hit && <Badge tone={hit.size ? 'green' : 'amber'}>{hit.size ? `${hit.size} meja cocok` : 'Tidak ditemukan'}</Badge>}
      <div className="ml-auto flex items-center gap-1">
        <button className="btn btn-secondary btn-sm" aria-label="Perkecil" onClick={() => setZoom(z => Math.max(0.6, +(z - 0.2).toFixed(1)))}><ZoomOut size={15} /></button>
        <button className="btn btn-secondary btn-sm min-w-[3.2rem]" onClick={() => setZoom(1)} aria-label="Ukuran normal">{Math.round(zoom * 100)}%</button>
        <button className="btn btn-secondary btn-sm" aria-label="Perbesar" onClick={() => setZoom(z => Math.min(2.4, +(z + 0.2).toFixed(1)))}><ZoomIn size={15} /></button>
        <button className="btn btn-secondary btn-sm" aria-label="Layar penuh" onClick={() => void toggleFs()}>{fs ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
      </div>
    </div>
    <div ref={box} className={cn('card overflow-auto bg-slate-50 p-2 sm:p-3', fs && '!rounded-none !border-0')} style={{ maxHeight: fs ? '100dvh' : 'min(72dvh, 760px)' }}>
      {s.loading ? <div className="skel h-96" /> : !s.tables.length ? <p className="p-10 text-center text-sm text-slate-500">Belum ada meja.{admin ? ' Buat meja di menu Manajemen Meja.' : ' Hubungi admin.'}</p> :
        <div className="relative mx-auto select-none rounded-xl border border-slate-200 bg-white" style={{ width: `${zoom * 100}%`, minWidth: 560, aspectRatio: '1.3', containerType: 'inline-size' }}>
          <div className="absolute left-[22%] right-[22%] top-[2%] flex h-[8%] items-center justify-center rounded-b-2xl bg-brand-900 font-display tracking-[0.3em] text-gold-300" style={{ fontSize: '1.7cqw' }}>PANGGUNG</div>
          <div className="absolute bottom-[2%] left-[6%] flex h-[5%] w-[12%] items-center justify-center rounded-md bg-slate-200 font-semibold text-slate-600" style={{ fontSize: '1.4cqw' }}>FOH</div>
          <div className="absolute bottom-0 left-[38%] flex h-[6%] w-[24%] items-center justify-center bg-rose-600/90 font-semibold tracking-widest text-white" style={{ fontSize: '1.3cqw' }}>KARPET MERAH</div>
          {s.tables.map(t => {
            const p = pos.get(t.id)!, seats = s.by.get(t.number), used = seats?.size || 0, arr = [...(seats?.values() || [])].filter(arrived).length, full = used >= t.capacity, dim = hit && !hit.has(t.number)
            return <button key={t.id} onClick={() => setOpen(t.number)} aria-label={`Meja ${t.number}, ${used} dari ${t.capacity} kursi terisi`}
              className={cn('absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-2 leading-none shadow-sm transition focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300',
                full ? 'border-brand-700 bg-brand-900 text-white' : used ? 'border-gold-500 bg-gold-100 text-slate-900' : 'border-slate-300 bg-white text-slate-700', hit?.has(t.number) && 'ring-4 ring-gold-400', dim && 'opacity-25')}
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: `${size}%`, aspectRatio: '1' }}>
              <span className="font-bold" style={{ fontSize: `${size * 0.36}cqw` }}>{t.number}</span>
              <span className="opacity-80" style={{ fontSize: `${size * 0.19}cqw` }}>{used}/{t.capacity}</span>
              {arr > 0 && <span className="absolute -right-[6%] -top-[6%] flex items-center justify-center rounded-full bg-emerald-500 font-bold text-white" style={{ width: `${size * 0.34}cqw`, height: `${size * 0.34}cqw`, fontSize: `${size * 0.19}cqw` }}>{arr}</span>}
            </button>
          })}
        </div>}
    </div>
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500"><span>◯ kosong</span><span className="text-gold-700">◉ sebagian terisi</span><span className="text-brand-700">● penuh</span><span className="text-emerald-600">● lencana hijau = sudah hadir</span></p>
    {open != null && <TableModal s={s} no={open} admin={admin} onClose={() => setOpen(null)} />}
  </>
}

function TableModal({ s, no, admin, onClose }: { s: S; no: number; admin: boolean; onClose: () => void }) {
  const ui = useUI(), t = s.tables.find(x => x.number === no), arrived = useArrived(), [pick, setPick] = useState<number | null>(null), [mv, setMv] = useState<SeatAsg | null>(null), [drag, setDrag] = useState<string | null>(null)
  if (!t) return null
  const seats = s.by.get(no)
  const run = (body: Record<string, unknown>, ok?: string) => ui.run(() => seatFn(body), { loading: 'Menyimpan…', success: ok })
  const drop = async (to: number) => { if (!drag) return; const from = drag; setDrag(null); await run({ action: 'move', from, table: no, seat: to }, 'Kursi dipindahkan') }
  const clear = async (a: SeatAsg) => { if (await ui.confirm({ title: 'Kosongkan kursi?', danger: true, okLabel: 'Kosongkan', text: <>Kursi {a.seat_no} milik <b>{a.label || a.company_name || 'cadangan'}</b> akan dikosongkan.</> })) await run({ action: 'unassign', seat_id: a.id }, 'Kursi dikosongkan') }
  return <Modal size="lg" title={<span className="flex flex-wrap items-center gap-2">Meja {t.number}{t.label && <span className="font-normal text-slate-500">· {t.label}</span>}{t.category && <Badge tone="indigo">{t.category}</Badge>}</span>} onClose={onClose}>
    {t.host && <p className="mb-3 text-sm text-slate-600">Host: <b>{t.host}</b></p>}
    <ul className="grid gap-2 sm:grid-cols-2">{Array.from({ length: t.capacity }, (_, i) => i + 1).map(n => {
      const a = seats?.get(n), here = a ? arrived(a) : false
      return <li key={n} draggable={admin && !!a} onDragStart={() => a && setDrag(a.id)} onDragOver={e => { if (admin && drag) e.preventDefault() }} onDrop={() => void drop(n)}
        className={cn('flex items-center gap-3 rounded-lg border p-2.5', a ? (a.kind === 'reserved' ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white') : 'border-dashed border-slate-300 bg-slate-50', admin && a && 'cursor-grab')}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-900 text-sm font-bold text-gold-300">{n}</div>
        <div className="min-w-0 flex-1">{a ? <><div className="truncate text-sm font-medium">{a.kind === 'reserved' ? 'Kursi cadangan' : a.label || a.company_name}</div>{a.kind === 'assigned' && a.label && <div className="truncate text-xs text-slate-500">{a.company_name}</div>}</> : <div className="text-sm text-slate-400">Kosong</div>}</div>
        {here && <Badge tone="green">Hadir</Badge>}
        {admin && (a ? <div className="flex gap-0.5"><button className="btn btn-ghost btn-sm !p-1.5" title="Pindah / tukar" aria-label={`Pindahkan kursi ${n}`} onClick={() => setMv(a)}><ArrowLeftRight size={14} /></button><button className="btn btn-ghost btn-sm !p-1.5 text-rose-600" title="Kosongkan" aria-label={`Kosongkan kursi ${n}`} onClick={() => void clear(a)}><X size={14} /></button></div>
          : <button className="btn btn-secondary btn-sm" onClick={() => setPick(n)}>Isi</button>)}
      </li>})}</ul>
    {admin && <p className="mt-3 text-xs text-slate-500">Tarik kursi ke kursi lain untuk memindahkan (ditukar bila tujuan terisi). Di layar sentuh gunakan tombol ⇄.</p>}
    {pick != null && <AssignModal s={s} table={no} seat={pick} onClose={() => setPick(null)} />}
    {mv && <MoveModal s={s} from={mv} onClose={() => setMv(null)} />}
  </Modal>
}

/** Isi satu kursi: pilih tenant (dan perwakilan) atau jadikan kursi cadangan. */
function AssignModal({ s, table, seat, onClose, tenantId }: { s: S; table: number; seat: number; onClose: () => void; tenantId?: string }) {
  const ui = useUI(), tq = useTenants(), [tid, setTid] = useState(tenantId || ''), [rid, setRid] = useState(''), [res, setRes] = useState(false)
  const tenants = tq.data || [], t = tenants.find(x => x.id === tid)
  const seatedReps = new Set(s.asg.map(a => a.representative_id).filter(Boolean)), reps = (t?.tenant_representatives || []).filter(r => r.attendance_status !== 'digantikan' && !seatedReps.has(r.id))
  const save = async () => {
    if (!res && !tid) return void ui.error('Pilih tenant atau tandai sebagai kursi cadangan.', 'Belum lengkap')
    const ok = await ui.run(() => seatFn({ action: 'assign', table, seat, tenant_id: tid, rep_id: rid || null, reserved: res }), { loading: 'Menyimpan…', success: 'Kursi dialokasikan' }); if (ok) onClose()
  }
  return <Modal size="sm" z={60} title={`Isi Meja ${table} · Kursi ${seat}`} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void save()}>Simpan</button></>}>
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={res} onChange={e => setRes(e.target.checked)} /> Jadikan kursi cadangan</label>
      {!res && <>
        <Field label="Tenant" htmlFor="as-t"><select id="as-t" className="input" value={tid} disabled={!!tenantId} onChange={e => { setTid(e.target.value); setRid('') }}><option value="">— pilih tenant —</option>{tenants.map(x => <option key={x.id} value={x.id}>{x.company_name}{(s.tenant.get(x.id)?.length || 0) ? ` (${s.tenant.get(x.id)!.length} kursi)` : ''}</option>)}</select></Field>
        {t && <Field label="Perwakilan" htmlFor="as-r" hint="Opsional. Kosongkan bila namanya belum ada."><select id="as-r" className="input" value={rid} onChange={e => setRid(e.target.value)}><option value="">— tanpa nama —</option>{reps.map(r => <option key={r.id} value={r.id}>{r.representative_name}</option>)}</select></Field>}</>}
    </div>
  </Modal>
}

function MoveModal({ s, from, onClose }: { s: S; from: SeatAsg; onClose: () => void }) {
  const ui = useUI(), [tn, setTn] = useState(from.table_no), [sn, setSn] = useState(0), t = s.tables.find(x => x.number === tn), target = sn ? s.by.get(tn)?.get(sn) : null
  const go = async () => { if (!sn) return void ui.error('Pilih kursi tujuan.', 'Belum lengkap'); const ok = await ui.run(() => seatFn({ action: 'move', from: from.id, table: tn, seat: sn }), { loading: 'Memindahkan…', success: target ? 'Kursi ditukar' : 'Kursi dipindahkan' }); if (ok) onClose() }
  return <Modal size="sm" z={60} title={`Pindahkan ${from.label || from.company_name || 'kursi'}`} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void go()}>{target ? 'Tukar' : 'Pindahkan'}</button></>}>
    <div className="space-y-3"><p className="text-sm text-slate-600">Dari Meja {from.table_no} · Kursi {from.seat_no}</p>
      <Field label="Meja tujuan" htmlFor="mv-t"><select id="mv-t" className="input" value={tn} onChange={e => { setTn(+e.target.value); setSn(0) }}>{s.tables.map(x => <option key={x.id} value={x.number}>Meja {x.number}</option>)}</select></Field>
      <Field label="Kursi tujuan" htmlFor="mv-s" hint={target ? `Terisi oleh ${target.label || target.company_name || 'cadangan'}: kedua kursi akan ditukar.` : undefined}><select id="mv-s" className="input" value={sn} onChange={e => setSn(+e.target.value)}><option value={0}>— pilih kursi —</option>
        {Array.from({ length: t?.capacity || 0 }, (_, i) => i + 1).filter(n => !(tn === from.table_no && n === from.seat_no)).map(n => { const a = s.by.get(tn)?.get(n); return <option key={n} value={n}>Kursi {n}{a ? ` — ${a.label || a.company_name || 'cadangan'}` : ' (kosong)'}</option> })}</select></Field></div>
  </Modal>
}

/* ------------------------------------------------------------------ Alokasi */
function Alokasi({ s }: { s: S }) {
  const ui = useUI(), q = useTenants(), arrived = useArrived(), [sel, setSel] = useState<TenantRow | null>(null), [autoOpen, setAutoOpen] = useState(false)
  const need = (t: TenantRow) => Math.max(1, t.tenant_representatives.filter(r => r.attendance_status !== 'digantikan').length)
  const rows = q.data || [], have = (t: TenantRow) => s.tenant.get(t.id)?.length || 0
  const left = rows.filter(t => have(t) < need(t)).length
  const cols: Column<TenantRow>[] = [
    { key: 'c', header: 'Tenant', sort: t => t.company_name, render: t => <><div className="font-medium">{t.company_name}</div><div className="text-xs text-slate-500">{t.contact_name || '-'}</div></> },
    { key: 'n', header: 'Kebutuhan', sort: t => need(t), render: t => <span>{need(t)} kursi</span> },
    { key: 's', header: 'Kursi', render: t => seatText(s.tenant.get(t.id)) || <span className="text-slate-400">Belum ada</span> },
    { key: 'st', header: 'Status', sort: t => have(t) - need(t), render: t => have(t) === 0 ? <Badge tone="red">Belum</Badge> : have(t) < need(t) ? <Badge tone="amber">Sebagian</Badge> : <Badge tone="green">Lengkap</Badge> },
  ]
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-2"><button className="btn btn-primary" disabled={!s.tables.length || !left} onClick={() => setAutoOpen(true)}><Shuffle size={16} /> Susun otomatis ({left} tenant)</button>
      {!s.tables.length && <span className="text-sm text-slate-500">Buat meja dulu di Manajemen Meja.</span>}</div>
    <DataTable rows={rows} columns={cols} rowKey={t => t.id} loading={q.loading || s.loading} error={q.error} onRetry={q.reload} searchText={t => `${t.company_name} ${t.contact_name || ''} ${seatText(s.tenant.get(t.id))}`} searchPlaceholder="Cari tenant atau meja…" initialSort={{ key: 'st', dir: 'desc' }} empty="Belum ada tenant."
      actions={t => <button className="btn btn-secondary btn-sm" onClick={() => setSel(t)}><Armchair size={14} /> Atur kursi</button>} />
    {sel && <TenantSeats s={s} tenant={sel} arrived={arrived} onClose={() => setSel(null)} />}
    {autoOpen && <AutoModal onClose={() => setAutoOpen(false)} ui={ui} />}
  </>
}

function AutoModal({ onClose, ui }: { onClose: () => void; ui: ReturnType<typeof useUI> }) {
  const [keep, setKeep] = useState(0)
  const go = async () => { const r = await ui.run(() => seatFn<{ seated: number; unplaced: number }>({ action: 'auto', keep }), { loading: 'Menyusun kursi…' }); if (!r) return; onClose(); void ui.notify({ type: r.unplaced ? 'warning' : 'success', title: 'Susun otomatis selesai', text: <>{r.seated} kursi dialokasikan{r.unplaced ? `, ${r.unplaced} belum tertampung (kapasitas kurang)` : ''}.</> }) }
  return <Modal size="sm" title="Susun otomatis" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void go()}>Susun</button></>}>
    <div className="space-y-3 text-sm text-slate-600"><p>Tenant yang belum punya kursi diisi berurutan sesuai nama, satu tenant diusahakan satu meja. Kursi yang sudah terisi <b>tidak diubah</b>.</p>
      <Field label="Sisakan kursi cadangan per meja" htmlFor="au-k" hint="Kursi paling belakang tiap meja tidak diisi otomatis."><input id="au-k" type="number" min={0} max={10} className="input" value={keep} onChange={e => setKeep(Math.max(0, Math.min(10, +e.target.value || 0)))} /></Field></div>
  </Modal>
}

function TenantSeats({ s, tenant, arrived, onClose }: { s: S; tenant: TenantRow; arrived: (a: SeatAsg) => boolean; onClose: () => void }) {
  const ui = useUI(), [tn, setTn] = useState(0), [sn, setSn] = useState(0), [rid, setRid] = useState(''), mine = (s.tenant.get(tenant.id) || []).sort((a, b) => a.table_no - b.table_no || a.seat_no - b.seat_no)
  const seated = new Set(s.asg.map(a => a.representative_id).filter(Boolean)), reps = tenant.tenant_representatives.filter(r => r.attendance_status !== 'digantikan' && !seated.has(r.id))
  const t = s.tables.find(x => x.number === tn), freeSeats = Array.from({ length: t?.capacity || 0 }, (_, i) => i + 1).filter(n => !s.by.get(tn)?.has(n))
  const free = (x: SeatTable) => x.capacity - (s.by.get(x.number)?.size || 0)
  const add = async () => { if (!tn || !sn) return void ui.error('Pilih meja dan kursi.', 'Belum lengkap'); const ok = await ui.run(() => seatFn({ action: 'assign', table: tn, seat: sn, tenant_id: tenant.id, rep_id: rid || null }), { loading: 'Menyimpan…', success: 'Kursi dialokasikan' }); if (ok) { setSn(0); setRid('') } }
  const del = async (a: SeatAsg) => { if (await ui.confirm({ title: 'Lepas kursi?', danger: true, okLabel: 'Lepas', text: <>Meja {a.table_no} · Kursi {a.seat_no} dikosongkan.</> })) await ui.run(() => seatFn({ action: 'unassign', seat_id: a.id }), { loading: 'Menyimpan…', success: 'Kursi dilepas' }) }
  return <Modal size="lg" title={`Kursi · ${tenant.company_name}`} onClose={onClose}>
    <div className="space-y-4">
      <div><h3 className="mb-2 text-sm font-semibold">Kursi saat ini</h3>
        {!mine.length ? <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-sm text-slate-500">Belum ada kursi.</p> :
          <ul className="space-y-1.5">{mine.map(a => <li key={a.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><b className="font-mono text-xs">{seatId(a.table_no, a.seat_no)}</b><span className="min-w-0 flex-1 truncate text-slate-600">{a.label || 'tanpa nama'}</span>{arrived(a) && <Badge tone="green">Hadir</Badge>}<button className="btn btn-ghost btn-sm !p-1.5 text-rose-600" aria-label="Lepas kursi" onClick={() => void del(a)}><Trash2 size={14} /></button></li>)}</ul>}</div>
      <div className="rounded-lg bg-slate-50 p-3"><h3 className="mb-2 text-sm font-semibold">Tambah kursi</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          <select className="input" aria-label="Meja" value={tn} onChange={e => { setTn(+e.target.value); setSn(0) }}><option value={0}>Meja…</option>{s.tables.map(x => <option key={x.id} value={x.number} disabled={!free(x)}>Meja {x.number} ({free(x)} kosong)</option>)}</select>
          <select className="input" aria-label="Kursi" value={sn} onChange={e => setSn(+e.target.value)} disabled={!tn}><option value={0}>Kursi…</option>{freeSeats.map(n => <option key={n} value={n}>Kursi {n}</option>)}</select>
          <select className="input" aria-label="Perwakilan" value={rid} onChange={e => setRid(e.target.value)}><option value="">Tanpa nama</option>{reps.map(r => <option key={r.id} value={r.id}>{r.representative_name}</option>)}</select></div>
        <div className="mt-2 flex justify-end"><button className="btn btn-primary btn-sm" onClick={() => void add()}><Plus size={14} /> Tambah</button></div></div>
    </div>
  </Modal>
}

/* ------------------------------------------------------------------ Manajemen meja */
function Meja({ s }: { s: S }) {
  const ui = useUI(), [edit, setEdit] = useState<Partial<SeatTable> | null>(null), [seed, setSeed] = useState(false)
  const used = (t: SeatTable) => s.by.get(t.number)?.size || 0
  const del = async (t: SeatTable) => { if (await ui.confirm({ title: `Hapus meja ${t.number}?`, danger: true, okLabel: 'Hapus', text: 'Meja hanya bisa dihapus bila tidak ada tamu di dalamnya.' })) await ui.run(() => seatFn({ action: 'table_delete', number: t.number }), { loading: 'Menghapus…', success: 'Meja dihapus' }) }
  const cols: Column<SeatTable>[] = [
    { key: 'n', header: 'Meja', sort: t => t.number, render: t => <b>Meja {t.number}</b> },
    { key: 'l', header: 'Label / Kategori', render: t => <>{t.label || '-'}{t.category && <span className="ml-2"><Badge tone="indigo">{t.category}</Badge></span>}</> },
    { key: 'c', header: 'Kapasitas', sort: t => t.capacity, render: t => t.capacity },
    { key: 'u', header: 'Terisi', sort: t => used(t), render: t => <Badge tone={used(t) >= t.capacity ? 'green' : used(t) ? 'amber' : 'gray'}>{used(t)} / {t.capacity}</Badge> },
    { key: 'h', header: 'Host', render: t => t.host || '-' },
    { key: 'p', header: 'Posisi (X, Y %)', render: t => t.x != null && t.y != null ? `${t.x}, ${t.y}` : <span className="text-slate-400">otomatis</span> },
  ]
  return <>
    <div className="mb-4 flex flex-wrap gap-2"><button className="btn btn-primary" onClick={() => setEdit({ number: (s.tables.at(-1)?.number || 0) + 1, capacity: s.tables.at(-1)?.capacity || 6, category: 'Tenant' })}><Plus size={16} /> Tambah meja</button>
      <button className="btn btn-secondary" onClick={() => setSeed(true)}>Buat meja awal…</button></div>
    <DataTable rows={s.tables} columns={cols} rowKey={t => t.id} loading={s.loading} searchText={t => `meja ${t.number} ${t.label || ''} ${t.category || ''} ${t.host || ''}`} initialSort={{ key: 'n', dir: 'asc' }} empty="Belum ada meja. Gunakan “Buat meja awal”."
      actions={t => <><button className="btn btn-secondary btn-sm" onClick={() => setEdit(t)}><Pencil size={14} /> Ubah</button><button className="btn btn-ghost btn-sm text-rose-600" aria-label={`Hapus meja ${t.number}`} onClick={() => void del(t)}><Trash2 size={14} /></button></>} />
    {edit && <TableForm init={edit} exists={s.tables.some(t => t.number === edit.number && !edit.id)} onClose={() => setEdit(null)} />}
    {seed && <SeedModal onClose={() => setSeed(false)} />}
  </>
}

function TableForm({ init, onClose }: { init: Partial<SeatTable>; exists: boolean; onClose: () => void }) {
  const ui = useUI(), isNew = !init.id, [f, setF] = useState({ number: init.number ?? 1, label: init.label ?? '', category: init.category ?? '', capacity: init.capacity ?? 6, host: init.host ?? '', x: init.x ?? '', y: init.y ?? '' })
  const set = (k: keyof typeof f, v: string | number) => setF(p => ({ ...p, [k]: v }))
  const save = async () => { const ok = await ui.run(() => seatFn({ action: 'table_save', create: isNew, ...f, x: f.x === '' ? null : +f.x, y: f.y === '' ? null : +f.y }), { loading: 'Menyimpan…', success: 'Meja disimpan' }); if (ok) onClose() }
  return <Modal title={isNew ? 'Tambah meja' : `Ubah Meja ${f.number}`} onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void save()}>Simpan</button></>}>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nomor meja" htmlFor="tf-n" required><input id="tf-n" type="number" min={1} className="input" value={f.number} disabled={!isNew} onChange={e => set('number', +e.target.value)} /></Field>
      <Field label="Kapasitas (kursi)" htmlFor="tf-c" required><input id="tf-c" type="number" min={1} max={30} className="input" value={f.capacity} onChange={e => set('capacity', +e.target.value)} /></Field>
      <Field label="Kategori" htmlFor="tf-k" hint="Mis. Tenant, VIP, Dewan Juri, BOD."><input id="tf-k" className="input" value={f.category} onChange={e => set('category', e.target.value)} /></Field>
      <Field label="Label" htmlFor="tf-l"><input id="tf-l" className="input" value={f.label} onChange={e => set('label', e.target.value)} /></Field>
      <div className="sm:col-span-2"><Field label="Host" htmlFor="tf-h"><input id="tf-h" className="input" value={f.host} onChange={e => set('host', e.target.value)} /></Field></div>
      <Field label="Posisi X (%)" htmlFor="tf-x" hint="0–100 dari kiri. Kosongkan = otomatis."><input id="tf-x" type="number" min={0} max={100} className="input" value={f.x} onChange={e => set('x', e.target.value)} /></Field>
      <Field label="Posisi Y (%)" htmlFor="tf-y" hint="0–100 dari atas (panggung di atas)."><input id="tf-y" type="number" min={0} max={100} className="input" value={f.y} onChange={e => set('y', e.target.value)} /></Field>
    </div>
  </Modal>
}

function SeedModal({ onClose }: { onClose: () => void }) {
  const ui = useUI(), [count, setCount] = useState(26), [cap, setCap] = useState(6)
  const go = async () => { const r = await ui.run(() => seatFn<{ created: number }>({ action: 'seed', count, capacity: cap }), { loading: 'Membuat meja…' }); if (!r) return; onClose(); void ui.success(`${r.created} meja dibuat`, 'Meja yang sudah ada tidak diubah.') }
  return <Modal size="sm" title="Buat meja awal" onClose={onClose} footer={<><button className="btn btn-secondary" onClick={onClose}>Batal</button><button className="btn btn-primary" onClick={() => void go()}>Buat</button></>}>
    <div className="space-y-3"><Alert tone="info">Konfigurasi awal PRD: 26 meja × 6 kursi = 156 kursi. Sesuaikan bila denah berbeda. Meja yang sudah ada dilewati.</Alert>
      <Field label="Jumlah meja" htmlFor="sd-n"><input id="sd-n" type="number" min={1} max={100} className="input" value={count} onChange={e => setCount(+e.target.value)} /></Field>
      <Field label="Kursi per meja" htmlFor="sd-c"><input id="sd-c" type="number" min={1} max={30} className="input" value={cap} onChange={e => setCap(+e.target.value)} /></Field></div>
  </Modal>
}
export { TABS }
