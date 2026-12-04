import { useMemo, useState } from 'react'
import { useCol } from '../lib/live'
import { fmtDateTime } from '../lib/utils'
import type { DistributionLog, Profile, Tenant } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Badge, Modal, PageHeader, type Tone } from '../components/ui'

type Row = DistributionLog & { tenant: string; sender: string }
const TONE: Record<string, [Tone, string]> = { diterima: ['green', 'Diterima'], gagal: ['red', 'Gagal'], diproses: ['blue', 'Diproses'], manual: ['indigo', 'Manual'] }

export default function DeliveryStatus() {
  const logs = useCol<DistributionLog>('distribution_logs', { order: 'created_at', max: 3000 }), ten = useCol<Tenant>('tenants'), pr = useCol<Profile>('users')
  const loading = logs.loading || ten.loading || pr.loading
  const q = useMemo(() => {
    const tm = new Map(ten.rows.map(t => [t.id, t.company_name])), pm = new Map(pr.rows.map(p => [p.id, p.full_name]))
    const data = loading ? null : logs.rows.map(l => ({ ...l, tenant: tm.get(l.tenant_id) || '(dihapus)', sender: (l.sent_by && pm.get(l.sent_by)) || '-' })) as Row[]
    return { data, loading, error: logs.error ? 'Gagal memuat data. Periksa koneksi internet atau hak akses akun Anda.' : null, reload: async () => {} }
  }, [loading, logs.rows, logs.error, ten.rows, pr.rows])
  const [ch, setCh] = useState(''), [stt, setStt] = useState(''), [view, setView] = useState<Row | null>(null)
  const cols: Column<Row>[] = [
    { key: 'time', header: 'Waktu', sort: r => r.created_at, render: r => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at, true)}</span> },
    { key: 'tenant', header: 'Tenant', sort: r => r.tenant, render: r => <span className="font-medium">{r.tenant}</span> },
    { key: 'ch', header: 'Kanal', render: r => <Badge tone={r.channel === 'email' ? 'blue' : 'green'}>{r.channel === 'email' ? 'Email' : 'WhatsApp'}</Badge> },
    { key: 'to', header: 'Tujuan', render: r => <span className="text-xs">{r.recipient}</span> },
    { key: 'st', header: 'Status', render: r => <Badge tone={TONE[r.status][0]}>{TONE[r.status][1]}</Badge> },
    { key: 'er', header: 'Keterangan', render: r => <span className="line-clamp-2 max-w-xs text-xs text-slate-600">{r.error_message || r.provider_response || '-'}</span> },
    { key: 'by', header: 'Pengirim', render: r => <span className="text-xs">{r.sender}</span> },
  ]
  return <>
    <PageHeader title="Status Pengiriman" subtitle="Riwayat setiap percobaan pengiriman email dan WhatsApp." />
    <DataTable rows={q.data || []} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'time', dir: 'desc' }} onRowClick={setView}
      searchText={r => `${r.tenant} ${r.recipient || ''} ${r.error_message || ''}`} searchPlaceholder="Cari tenant, tujuan, pesan error…"
      filterFn={r => (!ch || r.channel === ch) && (!stt || r.status === stt)}
      filters={<><select className="input !w-auto" aria-label="Filter kanal" value={ch} onChange={e => setCh(e.target.value)}><option value="">Semua kanal</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select>
        <select className="input !w-auto" aria-label="Filter status" value={stt} onChange={e => setStt(e.target.value)}><option value="">Semua status</option><option value="diterima">Diterima</option><option value="gagal">Gagal</option></select></>}
      empty="Belum ada riwayat pengiriman." />
    {view && <Modal title="Detail pengiriman" onClose={() => setView(null)} footer={<button className="btn btn-primary" onClick={() => setView(null)}>Tutup</button>}>
      <dl className="space-y-2 text-sm">{([['Tenant', view.tenant], ['Kanal', view.channel], ['Tujuan', view.recipient], ['Status', view.status], ['Waktu', fmtDateTime(view.created_at, true)], ['Pengirim', view.sender]] as const).map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-2"><dt className="text-slate-500">{k}</dt><dd className="col-span-2 break-words">{v || '-'}</dd></div>)}
        {view.error_message && <div><dt className="mb-1 text-slate-500">Pesan error</dt><dd className="break-words rounded-lg bg-rose-50 p-2 text-rose-800">{view.error_message}</dd></div>}
        {view.provider_response && <div><dt className="mb-1 text-slate-500">Respons penyedia</dt><dd className="break-words rounded-lg bg-slate-50 p-2 font-mono text-xs">{view.provider_response}</dd></div>}</dl></Modal>}
  </>
}
