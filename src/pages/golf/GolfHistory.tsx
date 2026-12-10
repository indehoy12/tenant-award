import { useState } from 'react'
import { CHECKIN_TYPES, DIST_TYPES, CHANNEL_LABEL, LOG_LABEL, VIA_LABEL, useGolfLogs, type GolfLog } from '../../lib/golf'
import { fmtDateTime } from '../../lib/utils'
import { DataTable, type Column } from '../../components/DataTable'
import { Badge, PageHeader } from '../../components/ui'

const GROUPS: Record<string, string[]> = { checkin: CHECKIN_TYPES, distribusi: DIST_TYPES, data: ['tamu_ditambah', 'tamu_diubah', 'tamu_dihapus'] }
const detail = (r: GolfLog) => [r.via && `via ${VIA_LABEL[r.via] || r.via}`, r.channel && (CHANNEL_LABEL[r.channel] || r.channel), r.status === 'gagal' && 'GAGAL', r.reason && `alasan: ${r.reason}`, r.error, r.note && `isi: ${r.note}`].filter(Boolean).join(' · ') || '-'

export default function GolfHistory() {
  const [max, setMax] = useState(300), q = useGolfLogs(max), [g, setG] = useState('checkin'), [t, setT] = useState('')
  const rows = (q.data || []).filter(r => (!g || GROUPS[g].includes(r.type)) && (!t || r.type === t))
  const cols: Column<GolfLog>[] = [
    { key: 't', header: 'Waktu', sort: r => r.at, render: r => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.at, true)}</span> },
    { key: 'n', header: 'Tamu', sort: r => r.guest_name, render: r => <><div className="font-medium">{r.guest_name}</div>{r.company && <div className="text-xs text-slate-500">{r.company}</div>}</> },
    { key: 'a', header: 'Aktivitas', render: r => <Badge tone={LOG_LABEL[r.type]?.[0] || 'gray'}>{LOG_LABEL[r.type]?.[1] || r.type}</Badge> },
    { key: 'd', header: 'Keterangan', render: r => <span className="text-xs text-slate-600">{detail(r)}</span> },
    { key: 'p', header: 'Petugas', sort: r => r.by, render: r => <span className="text-xs">{r.by || '-'}</span> },
  ]
  return <>
    <PageHeader title="Riwayat Check-in Golf" subtitle="Catatan scan, check-in, pembatalan, dan distribusi undangan khusus Golf. Diperbarui otomatis." />
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading && !q.data} error={q.error} onRetry={q.reload} initialSort={{ key: 't', dir: 'desc' }}
      searchText={r => `${r.guest_name} ${r.company || ''} ${r.by || ''}`} searchPlaceholder="Cari tamu atau petugas…"
      filters={<><select className="input !w-auto" aria-label="Kelompok" value={g} onChange={e => { setG(e.target.value); setT('') }}><option value="checkin">Check-in & scan</option><option value="distribusi">Distribusi undangan</option><option value="data">Perubahan data tamu</option><option value="">Semua aktivitas</option></select>
        <select className="input !w-auto" aria-label="Jenis aktivitas" value={t} onChange={e => setT(e.target.value)}><option value="">Semua jenis</option>{(g ? GROUPS[g] : Object.keys(LOG_LABEL)).map(k => <option key={k} value={k}>{LOG_LABEL[k]?.[1] || k}</option>)}</select></>}
      toolbar={q.data && q.data.length >= max && max < 2000 ? <button className="btn btn-secondary btn-sm" onClick={() => setMax(m => Math.min(2000, m + 500))}>Muat lebih banyak</button> : undefined}
      empty="Belum ada riwayat." />
  </>
}
