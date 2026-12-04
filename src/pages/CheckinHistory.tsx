import { useRef, useState } from 'react'
import { useCheckinHistory } from '../lib/data'
import { ACTIVITY_LABEL, fmtDateTime } from '../lib/utils'
import type { CheckinHistoryRow } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Badge, PageHeader, type Tone } from '../components/ui'

const TONE: Record<string, Tone> = { check_in: 'green', perubahan: 'blue', penyesuaian_jumlah: 'indigo', scan_ulang: 'gray' }
export default function CheckinHistory() {
  // Mulai dari 300 catatan terbaru (cepat dibuka); tombol "Muat lebih banyak" menambah bila perlu. Sebelumnya selalu mengunduh 2000 catatan.
  const [max, setMax] = useState(300), q = useCheckinHistory(max), keep = useRef<CheckinHistoryRow[]>([])
  if (q.data) keep.current = q.data   // saat memuat lebih banyak, daftar lama tetap tampil (tidak berkedip jadi skeleton)
  const [f, setF] = useState('')
  const cols: Column<CheckinHistoryRow>[] = [
    { key: 't', header: 'Waktu', sort: r => r.created_at, render: r => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at, true)}</span> },
    { key: 'n', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium">{r.company_name}</div><div className="font-mono text-xs text-slate-500">{r.invitation_code}</div></> },
    { key: 'a', header: 'Aktivitas', render: r => <Badge tone={TONE[r.activity_type] || 'gray'}>{ACTIVITY_LABEL[r.activity_type] || r.activity_type}</Badge> },
    { key: 'j', header: 'Jumlah', render: r => r.activity_type === 'scan_ulang' ? '-' : <span>{r.old_count ?? '-'} → <b>{r.new_count ?? '-'}</b></span> },
    { key: 'r', header: 'Alasan', render: r => <span className="text-xs text-slate-600">{r.reason || '-'}</span> },
    { key: 'p', header: 'Petugas', render: r => <span className="text-xs">{r.performed_by_name || '-'}</span> },
  ]
  return <>
    <PageHeader title="Riwayat Check-in" subtitle="Catatan check-in, perubahan jumlah, dan pemindaian ulang." />
    <DataTable rows={q.data || keep.current} columns={cols} rowKey={r => r.id} loading={q.loading && !keep.current.length} error={q.error} onRetry={q.reload} initialSort={{ key: 't', dir: 'desc' }}
      searchText={r => `${r.company_name} ${r.invitation_code || ''} ${r.performed_by_name || ''} ${r.reason || ''}`} searchPlaceholder="Cari tenant, petugas, alasan…" filterFn={f ? (r => r.activity_type === f) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter aktivitas" value={f} onChange={e => setF(e.target.value)}><option value="">Semua aktivitas</option>{Object.entries(ACTIVITY_LABEL).filter(([k]) => TONE[k]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      toolbar={q.data && q.data.length >= max && max < 3000 ? <button className="btn btn-secondary btn-sm" onClick={() => setMax(m => Math.min(3000, m + 700))}>Muat lebih banyak</button> : undefined}
      empty="Belum ada riwayat check-in." />
  </>
}
