import { useMemo, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { callFn } from '../lib/api'
import { useQuery } from '../lib/hooks'
import { fmtDateTime, ROLE_LABEL } from '../lib/utils'
import type { ActivityLog } from '../lib/types'
import { DataTable, type Column } from '../components/DataTable'
import { Badge, Modal, PageHeader } from '../components/ui'

const Json = ({ v }: { v: unknown }) => v == null ? <span className="text-slate-400">-</span> : <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-xs">{JSON.stringify(v, null, 2)}</pre>

export default function ActivityPage() {
  const { mode } = useParams()
  const q = useQuery(async () => (await callFn<{ rows: ActivityLog[] }>('activity', { action: 'list', limit: 500 })).rows, [])
  const [mod, setMod] = useState(''), [view, setView] = useState<ActivityLog | null>(null), [user, setUser] = useState<string | null>(null)
  const rows = q.data || [], modules = useMemo(() => [...new Set(rows.map(r => r.module))].sort(), [rows])
  const users = useMemo(() => { const m = new Map<string, { id: string; name: string; role: string; n: number; last: string; login?: string }>()
    rows.forEach(r => { if (!r.user_id) return; const u = m.get(r.user_id) || { id: r.user_id, name: r.user_name || '-', role: r.user_role || '', n: 0, last: r.created_at }; u.n++; if (r.action === 'login' && !u.login) u.login = r.created_at; m.set(r.user_id, u) }); return [...m.values()] }, [rows])
  if (mode !== 'audit' && mode !== 'pengguna') return <Navigate to="/app/aktivitas/audit" replace />

  const cols: Column<ActivityLog>[] = [
    { key: 't', header: 'Waktu', sort: r => r.created_at, render: r => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at, true)}</span> },
    { key: 'u', header: 'Pengguna', sort: r => r.user_name, render: r => <><div className="text-sm font-medium">{r.user_name || 'Sistem'}</div><div className="text-xs text-slate-500">{r.user_role ? ROLE_LABEL[r.user_role] : ''}</div></> },
    { key: 'm', header: 'Modul', sort: r => r.module, render: r => <Badge tone="indigo">{r.module}</Badge> },
    { key: 'a', header: 'Aktivitas', sort: r => r.action, render: r => <span className="text-sm">{r.action}</span> },
    { key: 'd', header: 'Deskripsi', render: r => <span className="line-clamp-2 max-w-sm text-xs text-slate-600">{r.description}</span> },
    { key: 'ip', header: 'IP', render: r => <span className="font-mono text-xs text-slate-500">{r.ip_address || '-'}</span> },
  ]
  if (mode === 'pengguna') {
    const uc: Column<(typeof users)[number]>[] = [
      { key: 'n', header: 'Pengguna', sort: r => r.name, render: r => <span className="font-medium">{r.name}</span> }, { key: 'r', header: 'Role', render: r => ROLE_LABEL[r.role] || r.role },
      { key: 'c', header: 'Jumlah aktivitas', sort: r => r.n, render: r => r.n }, { key: 'l', header: 'Login terakhir', sort: r => r.login, render: r => fmtDateTime(r.login) }, { key: 'x', header: 'Aktivitas terakhir', sort: r => r.last, render: r => fmtDateTime(r.last) },
    ]
    const mine = rows.filter(r => r.user_id === user).slice(0, 200), who = users.find(u => u.id === user)
    return <>
      <PageHeader title="Aktivitas Pengguna" subtitle="Ringkasan aktivitas per pengguna (klik baris untuk melihat 200 aktivitas terakhir)." />
      <DataTable rows={users} columns={uc} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} searchText={r => r.name} initialSort={{ key: 'x', dir: 'desc' }} onRowClick={r => setUser(r.id)} />
      {user && who && <Modal title={`Aktivitas · ${who.name}`} size="xl" onClose={() => setUser(null)} footer={<button className="btn btn-primary" onClick={() => setUser(null)}>Tutup</button>}>
        <ul className="divide-y divide-slate-100 text-sm">{mine.map(r => <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1.5"><span><Badge tone="indigo">{r.module}</Badge> <b className="font-medium">{r.action}</b> <span className="text-slate-500">{r.description}</span></span><span className="text-xs text-slate-400">{fmtDateTime(r.created_at, true)}</span></li>)}</ul></Modal>}
    </>
  }
  return <>
    <PageHeader title="Audit Log" subtitle="Catatan permanen seluruh aktivitas penting. Tidak dapat diubah atau dihapus." />
    <DataTable rows={rows} columns={cols} rowKey={r => r.id} loading={q.loading} error={q.error} onRetry={q.reload} initialSort={{ key: 't', dir: 'desc' }} onRowClick={setView}
      searchText={r => `${r.user_name || ''} ${r.action} ${r.module} ${r.description || ''} ${r.ip_address || ''} ${r.reason || ''}`} searchPlaceholder="Cari pengguna, aktivitas, deskripsi…" filterFn={mod ? (r => r.module === mod) : undefined}
      filters={<select className="input !w-auto" aria-label="Filter modul" value={mod} onChange={e => setMod(e.target.value)}><option value="">Semua modul</option>{modules.map(m => <option key={m} value={m}>{m}</option>)}</select>}
      toolbar={<button className="btn btn-secondary btn-sm" onClick={() => void q.reload()}>Muat ulang</button>} empty="Belum ada aktivitas tercatat." />
    {view && <Modal title="Detail aktivitas" size="lg" onClose={() => setView(null)} footer={<button className="btn btn-primary" onClick={() => setView(null)}>Tutup</button>}>
      <dl className="space-y-2 text-sm">{([['Waktu', fmtDateTime(view.created_at, true)], ['Pengguna', `${view.user_name || 'Sistem'} ${view.user_role ? '(' + ROLE_LABEL[view.user_role] + ')' : ''}`], ['Modul', view.module], ['Aktivitas', view.action], ['Deskripsi', view.description], ['Alasan', view.reason], ['IP address', view.ip_address], ['User agent', view.user_agent]] as const).map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-2"><dt className="text-slate-500">{k}</dt><dd className="col-span-2 break-words">{v || '-'}</dd></div>)}
        <div><dt className="mb-1 text-slate-500">Data sebelum</dt><dd><Json v={view.old_data} /></dd></div><div><dt className="mb-1 text-slate-500">Data sesudah</dt><dd><Json v={view.new_data} /></dd></div></dl></Modal>}
  </>
}
