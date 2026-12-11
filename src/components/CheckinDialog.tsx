import { useMemo, useRef, useState } from 'react'
import { Minus, Plus, Repeat2, Trash2, UserPlus } from 'lucide-react'
import { callFn } from '../lib/api'
import { loadTenant, overviewRow, type OvRow, type ScanCache } from '../lib/scan'
import { fmtDateTime, REP_LABEL } from '../lib/utils'
import type { LookupResult, RepStatus } from '../lib/types'
import { Alert, Badge, Modal, useUI } from './ui'
import { useSeating, seatText } from '../lib/seating'

interface RepRow { key: string; id?: string; cid?: string; name: string; status: RepStatus }
let seq = 0
const newKey = () => `n${++seq}`
/** id untuk nama baru dibuat di browser: bila simpan terulang (jaringan putus lalu dicoba lagi), server mengenalinya dan tidak membuat nama ganda. */
const newCid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined)

export interface SavePayload { action: 'save'; tenant_id: string; adjust: number; souvenir: number; reason: string; reps: { id: string | null; cid: string | null; name: string; status: RepStatus }[] }

/** Data panel check-in satu tenant. Dibaca langsung dari Firestore (cepat, tanpa cold start); bila gagal, memakai fungsi server seperti sebelumnya. */
export async function lookupTenant(tenant_id: string, known?: OvRow | null, cache?: ScanCache | null): Promise<LookupResult> {
  try {
    const row = known ?? await overviewRow(tenant_id)
    if (!row) return { status: 'inactive' }
    return await loadTenant(row, cache)
  } catch { return callFn<LookupResult>('checkin', { action: 'lookup', tenant_id }) }
}

/** Panel check-in: daftar nama perwakilan, ganti/tambah/hapus nama, penyesuaian jumlah, simpan (satu transaksi di database). */
export function CheckinDialog({ data, onClose, onSaved, onSubmit }: {
  data: LookupResult; onClose: () => void; onSaved?: (final: number, created: boolean) => void
  /** Bila diisi, tombol Simpan tidak menunggu server: panel langsung tertutup dan pemanggil menyimpan di latar belakang (alur scan cepat). */
  onSubmit?: (payload: SavePayload, info: { already: boolean; company: string }) => void
}) {
  const ui = useUI(), seating = useSeating()
  const already = !!data.attendance, tenant = data.tenant!
  const initial = useMemo<RepRow[]>(() => (data.reps || []).map(r => ({ key: r.id, id: r.id, name: r.name, status: !already && r.status === 'terdaftar' ? 'hadir' : r.status })), [data, already])
  const initAdj = data.attendance?.adjusted ?? 0
  const [rows, setRows] = useState<RepRow[]>(initial), [adj, setAdj] = useState(initAdj), [reason, setReason] = useState(''), [err, setErr] = useState(''), [saving, setSaving] = useState(false)
  const initSouvenir = data.attendance?.souvenir ?? 0
  const [souvenir, setSouvenir] = useState(initSouvenir)
  const lastAdded = useRef<string | null>(null)

  const hadir = rows.filter(r => r.status === 'hadir').length, final = hadir + adj
  const removed = initial.filter(i => !rows.some(r => r.id === i.id))
  const dirty = souvenir !== initSouvenir || adj !== initAdj || removed.length > 0 || rows.length !== initial.length || rows.some(r => { const o = initial.find(i => i.id === r.id); return !o || o.name !== r.name.trim() || o.status !== r.status })

  const upd = (key: string, p: Partial<RepRow>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...p } : r))
  const add = (status: RepStatus = 'hadir', after?: string) => { const k = newKey(); lastAdded.current = k; setRows(rs => { const n = { key: k, cid: newCid(), name: '', status }; if (!after) return [...rs, n]; const i = rs.findIndex(r => r.key === after); return [...rs.slice(0, i + 1), n, ...rs.slice(i + 1)] }) }
  const replace = (r: RepRow) => { upd(r.key, { status: 'digantikan' }); add('hadir', r.key) }
  const remove = async (r: RepRow) => { if (r.id && !await ui.confirm({ title: 'Hapus nama?', danger: true, okLabel: 'Hapus', text: <>Nama <b>{r.name}</b> dihapus dari daftar perwakilan (tercatat di riwayat).</> })) return; setRows(rs => rs.filter(x => x.key !== r.key)) }

  const bad = (m: string) => { setErr(m); void ui.error(m, 'Validasi gagal') }   // pesan di panel + silang merah di tengah layar
  const save = async () => {
    setErr('')
    const names = rows.map(r => r.name.trim())
    if (names.some(n => !n)) return bad('Ada nama perwakilan yang kosong. Isi atau hapus barisnya. Sistem tidak membuat nama fiktif.')
    const active = rows.filter(r => r.status !== 'digantikan').map(r => r.name.trim().toLowerCase())
    if (new Set(active).size !== active.length) return bad('Ada nama perwakilan yang sama. Periksa kembali daftar.')
    if (!already && final < 1) return bad('Tandai minimal satu perwakilan hadir, atau isi penyesuaian jumlah bila nama belum lengkap.')
    const payload: SavePayload = { action: 'save', tenant_id: tenant.id, adjust: adj, souvenir, reason: reason.trim(), reps: rows.map(r => ({ id: r.id || null, cid: r.id ? null : r.cid || null, name: r.name.trim(), status: r.status })) }
    if (onSubmit) { onSubmit(payload, { already, company: tenant.company_name }); return }
    setSaving(true)
    try {
      const res = await callFn<{ created: boolean; final: number }>('checkin', payload)
      onSaved?.(res.final, res.created)
    } catch (e) { bad(`${(e as Error).message} Data Anda di layar ini masih aman; coba simpan lagi.`); setSaving(false) }
  }

  return (
    <Modal size="lg" persistent title={<span className="flex flex-wrap items-center gap-2">{tenant.company_name}{already ? <Badge tone="amber">Sudah check-in</Badge> : <Badge tone="green">Belum check-in</Badge>}</span>} onClose={onClose}
      footer={<><button className="btn btn-secondary" disabled={saving} onClick={onClose}>{dirty ? 'Batal' : 'Tutup'}</button>
        <button className="btn btn-success" disabled={saving || (already && !dirty)} onClick={() => void save()}>{saving ? 'Menyimpan…' : already ? 'Simpan perubahan' : 'Simpan check-in'}</button></>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><div><span className="text-slate-500">Kode undangan</span> <b className="font-mono">{data.invitation?.code}</b></div>{tenant.contact_name && <div><span className="text-slate-500">Kontak</span> <b>{tenant.contact_name}</b></div>}</div>
        {(() => { const t = seatText(seating.tenant.get(tenant.id)); return <div className={`rounded-lg border px-3 py-2 text-sm ${t ? 'border-gold-400 bg-gold-100/60' : 'border-dashed border-slate-300 text-slate-500'}`}><span className="text-slate-500">Tempat duduk</span> <b className="text-base">{t || 'Belum dialokasikan'}</b></div> })()}
        {already && <Alert tone="warning">Tenant ini <b>sudah check-in</b> pada {fmtDateTime(data.attendance!.checked_in_at)}{data.attendance!.checked_in_by_name && <> oleh {data.attendance!.checked_in_by_name}</>} ({data.attendance!.representative_count + data.attendance!.adjusted} orang tercatat). Scan ulang tidak membuat check-in baru; Anda hanya dapat memperbarui data, dan setiap perubahan tercatat.</Alert>}

        <div>
          <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Nama perwakilan</h3><button className="btn btn-secondary btn-sm" onClick={() => add()}><UserPlus size={14} /> Tambah nama</button></div>
          {rows.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">Belum ada nama terdaftar. Tambahkan nama perwakilan yang datang, atau gunakan penyesuaian jumlah bila nama belum lengkap.</p>}
          <ul className="space-y-2">{rows.map(r => <li key={r.key} className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 ${r.status === 'digantikan' ? 'border-slate-200 bg-slate-50' : 'border-slate-200'}`}>
            <input className={`input !w-auto min-w-[160px] flex-1 ${r.status === 'digantikan' ? 'line-through opacity-60' : ''}`} placeholder="Nama perwakilan" aria-label="Nama perwakilan" autoFocus={lastAdded.current === r.key} value={r.name} disabled={r.status === 'digantikan'} onChange={e => upd(r.key, { name: e.target.value })} />
            <select className="input !w-auto" aria-label={`Status ${r.name || 'perwakilan'}`} value={r.status} onChange={e => upd(r.key, { status: e.target.value as RepStatus })}>{(Object.keys(REP_LABEL) as RepStatus[]).map(s => <option key={s} value={s}>{REP_LABEL[s]}</option>)}</select>
            {r.status !== 'digantikan' && <button className="btn btn-ghost btn-sm" title="Ganti dengan orang lain" onClick={() => replace(r)}><Repeat2 size={14} /> Ganti</button>}
            <button className="btn btn-ghost btn-sm text-rose-600" aria-label="Hapus nama" title="Hapus nama yang keliru" onClick={() => void remove(r)}><Trash2 size={14} /></button></li>)}</ul>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><div className="text-sm font-semibold">Penyesuaian jumlah</div><div className="text-xs text-slate-500">Orang hadir yang namanya belum lengkap. Disimpan terpisah dari daftar nama.</div></div>
            <div className="flex items-center gap-1"><button className="btn btn-secondary btn-sm" aria-label="Kurangi" disabled={adj <= 0} onClick={() => setAdj(a => Math.max(0, a - 1))}><Minus size={14} /></button>
              <input className="input !w-16 text-center" inputMode="numeric" aria-label="Jumlah penyesuaian" value={adj} onChange={e => setAdj(Math.min(1000, Math.max(0, parseInt(e.target.value.replace(/\D/g, '')) || 0)))} />
              <button className="btn btn-secondary btn-sm" aria-label="Tambah" onClick={() => setAdj(a => a + 1)}><Plus size={14} /></button></div></div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm"><div className="rounded-lg bg-white p-2"><div className="text-lg font-semibold">{hadir}</div><div className="text-xs text-slate-500">Nama hadir</div></div>
            <div className="rounded-lg bg-white p-2"><div className="text-lg font-semibold">+{adj}</div><div className="text-xs text-slate-500">Penyesuaian</div></div>
            <div className="rounded-lg bg-brand-600 p-2 text-white"><div className="text-lg font-semibold">{final}</div><div className="text-xs text-brand-100">Total tercatat</div></div></div>
        </div>

        <div className="rounded-lg border border-gold-400 bg-gold-100/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><div className="text-sm font-semibold">Souvenir diterima</div><div className="text-xs text-slate-500">Anjuran maksimal 2 per tenant. Pilih “Tidak ambil” bila tidak mengambil.</div></div>
            <div className="flex flex-wrap items-center gap-1">{[0, 1, 2].map(n => <button key={n} type="button" aria-pressed={souvenir === n} className={`btn btn-sm ${souvenir === n ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setSouvenir(n)}>{n || 'Tidak ambil'}</button>)}
              <button type="button" className={`btn btn-sm ${souvenir > 2 ? 'btn-primary' : 'btn-secondary'}`} aria-label="Tambah souvenir" onClick={() => setSouvenir(s => Math.min(100, Math.max(3, s + 1)))}>{souvenir > 2 ? `${souvenir} (+)` : <Plus size={14} />}</button></div></div>
          {souvenir > 2 && <p className="mt-2 text-xs font-medium text-amber-700">Melebihi anjuran 2 souvenir. Tetap bisa disimpan.</p>}
        </div>

        {dirty && <div><label className="label" htmlFor="rsn">Alasan perubahan <span className="font-normal text-slate-400">(opsional)</span></label>
          <textarea id="rsn" rows={2} className="input" placeholder="Opsional, mis. perwakilan diganti / tamu bertambah" value={reason} onChange={e => setReason(e.target.value)} /></div>}
        {err && <Alert tone="error">{err}</Alert>}
      </div>
    </Modal>
  )
}
