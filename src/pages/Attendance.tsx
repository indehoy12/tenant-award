import { useState } from 'react'
import { useKeepWarm } from '../lib/hooks'
import { Pencil } from 'lucide-react'
import { useOverview } from '../lib/data'
import { fmtDateTime } from '../lib/utils'
import type { AttendanceOverview, LookupResult } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { CheckinDialog, lookupTenant } from '../components/CheckinDialog'
import { Badge, PageHeader, useUI } from '../components/ui'

export default function Attendance() {
  useKeepWarm('checkin')
  const ui = useUI(), q = useOverview()
  const [f, setF] = useState(''), [dlg, setDlg] = useState<LookupResult | null>(null), [opening, setOpening] = useState<string | null>(null)
  // Dibaca langsung dari Firestore (cepat); tombol baris saja yang menunggu, layar tidak diblokir.
  const open = async (r: AttendanceOverview) => {
    if (opening) return; setOpening(r.tenant_id)
    try { const res = await lookupTenant(r.tenant_id, r); if (res.status === 'ok') setDlg(res); else void ui.notify({ type: 'warning', title: 'Tenant tidak dapat dibuka', text: 'Undangan tenant tidak aktif atau belum dibuat.' }) }
    catch (e) { void ui.error((e as Error).message || 'Gagal membuka data tenant.') }
    finally { setOpening(null) }
  }
  const cols: Column<AttendanceOverview>[] = [
    { key: 'n', header: 'Tenant', sort: r => r.company_name, render: r => <><div className="font-medium">{r.company_name}</div><div className="text-xs text-slate-500">{r.contact_name || '-'}</div></> },
    { key: 'c', header: 'Kode', sort: r => r.invitation_code, render: r => <span className="font-mono text-xs">{r.invitation_code || '-'}</span> },
    { key: 's', header: 'Status', sort: r => r.checked_in ? 1 : 0, render: r => r.checked_in ? <Badge tone="green">Hadir</Badge> : <Badge tone="amber">Belum hadir</Badge> },
    { key: 'nm', header: 'Nama', sort: r => r.names_count, render: r => r.names_count },
    { key: 'p', header: 'Hadir', sort: r => r.present_count, render: r => r.present_count },
    { key: 'a', header: 'Penyesuaian', sort: r => r.adjusted_count, render: r => r.adjusted_count },
    { key: 'f', header: 'Total', sort: r => r.final_count, render: r => <b>{r.final_count}</b> },
    { key: 'sv', header: 'Souvenir', sort: r => r.souvenir_count ?? 0, render: r => r.checked_in ? r.souvenir_count ?? 0 : '-' },
    { key: 't', header: 'Waktu check-in', sort: r => r.checked_in_at, render: r => <div className="text-xs"><div>{fmtDateTime(r.checked_in_at)}</div><div className="text-slate-500">{r.checked_in_by_name || ''}</div></div> },
  ]
  return <>
    <PageHeader title="Data Kehadiran" subtitle="Status kehadiran semua tenant. Klik Kelola untuk mengubah nama atau jumlah perwakilan." />
    <DataTable rows={q.data || []} columns={cols} rowKey={r => r.tenant_id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 'n', dir: 'asc' }}
      searchText={r => `${r.company_name} ${r.contact_name || ''} ${r.invitation_code || ''}`} searchPlaceholder="Cari tenant atau kode…" filterFn={f ? (r => (f === 'hadir') === r.checked_in) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter kehadiran" value={f} onChange={e => setF(e.target.value)}><option value="">Semua</option><option value="hadir">Sudah hadir</option><option value="belum">Belum hadir</option></select>}
      actions={r => r.invitation_code ? <button className="btn btn-secondary btn-sm" disabled={!!opening} onClick={() => void open(r)}><Pencil size={14} /> {opening === r.tenant_id ? 'Membuka…' : r.checked_in ? 'Kelola' : 'Check-in'}</button> : <span className="text-xs text-slate-400">tanpa undangan</span>} />
    {dlg && <CheckinDialog data={dlg} onClose={() => setDlg(null)} onSaved={(final, created) => { setDlg(null); void ui.success(created ? 'Check-in berhasil' : 'Perubahan disimpan', `${final} orang tercatat`); void q.reload() }} />}
  </>
}
