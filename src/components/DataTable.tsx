import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { cn } from '../lib/utils'
import { EmptyState, ErrorState, Skeleton } from './ui'

export interface Column<T> {
  key: string; header: string; render?: (row: T) => ReactNode
  /** Nilai untuk pengurutan; kolom tanpa sort tidak bisa diurutkan */
  sort?: (row: T) => string | number | null | undefined
  className?: string
}
export interface DataTableProps<T> {
  rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string
  loading?: boolean; error?: string | null; onRetry?: () => void
  /** Teks yang dicari oleh kolom Search */
  searchText?: (r: T) => string; searchPlaceholder?: string
  filters?: ReactNode; toolbar?: ReactNode
  /** Filter tambahan dari luar (mis. dropdown status) */
  filterFn?: (r: T) => boolean
  actions?: (r: T) => ReactNode; empty?: string
  selectable?: boolean; selected?: Set<string>; onSelect?: (s: Set<string>) => void
  initialSort?: { key: string; dir: 'asc' | 'desc' }; pageSizes?: number[]; defaultPageSize?: number
  onRowClick?: (r: T) => void
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Tabel standar PRD 7.4: nomor urut, search, filter, sorting, pagination, jumlah per halaman, kolom aksi, empty/loading/error state. */
export function DataTable<T>(p: DataTableProps<T>) {
  const [q, setQ] = useState(''), [page, setPage] = useState(1), [per, setPer] = useState(p.defaultPageSize || 25)
  const [sort, setSort] = useState(p.initialSort || null)
  const sizes = p.pageSizes || [10, 25, 50, 100]

  const filtered = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    let r = p.rows
    if (p.filterFn) r = r.filter(p.filterFn)
    if (words.length && p.searchText) r = r.filter(x => { const t = norm(p.searchText!(x)); return words.every(w => t.includes(w)) })
    if (sort) {
      const col = p.columns.find(c => c.key === sort.key)
      if (col?.sort) {
        const f = col.sort, d = sort.dir === 'asc' ? 1 : -1
        r = [...r].sort((a, b) => { const x = f(a), y = f(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1
          return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'id', { numeric: true })) * d })
      }
    }
    return r
  }, [p.rows, p.filterFn, p.searchText, p.columns, q, sort])

  const pages = Math.max(1, Math.ceil(filtered.length / per)), cur = Math.min(page, pages), start = (cur - 1) * per
  const view = filtered.slice(start, start + per)
  const cols = p.columns.length + 1 + (p.actions ? 1 : 0) + (p.selectable ? 1 : 0)
  const sel = p.selected || new Set<string>()
  const allSel = filtered.length > 0 && filtered.every(r => sel.has(p.rowKey(r)))
  const toggleAll = () => { const s = new Set(sel); if (allSel) filtered.forEach(r => s.delete(p.rowKey(r))); else filtered.forEach(r => s.add(p.rowKey(r))); p.onSelect?.(s) }
  const toggle = (k: string) => { const s = new Set(sel); if (s.has(k)) s.delete(k); else s.add(k); p.onSelect?.(s) }
  const clickSort = (key: string) => setSort(s => s?.key === key ? (s.dir === 'asc' ? { key, dir: 'desc' } : null) : { key, dir: 'asc' })

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
        {p.searchText && (
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs"><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-9" type="search" placeholder={p.searchPlaceholder || 'Cari…'} aria-label="Cari" value={q} onChange={e => { setQ(e.target.value); setPage(1) }} /></div>
        )}
        {p.filters}
        <div className="ml-auto flex flex-wrap items-center gap-2">{p.toolbar}</div>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50"><tr>
            {p.selectable && <th className="th w-10"><input type="checkbox" aria-label="Pilih semua" checked={allSel} onChange={toggleAll} /></th>}
            <th className="th w-14">No</th>
            {p.columns.map(c => (
              <th key={c.key} className={cn('th', c.className)} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {c.sort ? <button className="inline-flex items-center gap-1 uppercase hover:text-slate-800" onClick={() => clickSort(c.key)}>{c.header}
                  {sort?.key === c.key ? (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : <span className="w-3" />}</button> : c.header}
              </th>
            ))}
            {p.actions && <th className="th text-right">Aksi</th>}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {p.loading && Array.from({ length: 5 }, (_, i) => <tr key={i}>{Array.from({ length: cols }, (_, j) => <td key={j} className="td"><Skeleton className={j === 0 ? 'w-6' : 'w-24'} /></td>)}</tr>)}
            {!p.loading && p.error && <tr><td colSpan={cols}><ErrorState text={p.error} onRetry={p.onRetry} /></td></tr>}
            {!p.loading && !p.error && view.length === 0 && <tr><td colSpan={cols}><EmptyState text={q || p.filterFn ? 'Tidak ada data yang cocok dengan pencarian/filter.' : p.empty || 'Belum ada data.'} /></td></tr>}
            {!p.loading && !p.error && view.map((r, i) => {
              const k = p.rowKey(r)
              return (
                <tr key={k} className={cn('hover:bg-slate-50', p.onRowClick && 'cursor-pointer', sel.has(k) && 'bg-brand-50/60')} onClick={() => p.onRowClick?.(r)}>
                  {p.selectable && <td className="td" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label="Pilih baris" checked={sel.has(k)} onChange={() => toggle(k)} /></td>}
                  <td className="td text-slate-400">{start + i + 1}</td>
                  {p.columns.map(c => <td key={c.key} className={cn('td', c.className)}>{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '-')}</td>)}
                  {p.actions && <td className="td text-right" onClick={e => e.stopPropagation()}><div className="flex justify-end gap-1.5">{p.actions(r)}</div></td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!p.loading && !p.error && filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-3 py-2.5 text-sm text-slate-600">
          <div className="flex items-center gap-2">
            <span role="status">Menampilkan {start + 1}–{Math.min(start + per, filtered.length)} dari {filtered.length}</span>
            <select className="input !w-auto !py-1 text-xs" aria-label="Jumlah data per halaman" value={per} onChange={e => { setPer(+e.target.value); setPage(1) }}>{sizes.map(n => <option key={n} value={n}>{n} / halaman</option>)}</select>
          </div>
          <div className="flex items-center gap-1">
            <button className="btn btn-secondary btn-sm" disabled={cur <= 1} onClick={() => setPage(cur - 1)} aria-label="Halaman sebelumnya"><ChevronLeft size={14} /></button>
            <span className="px-2 text-xs">Hal. {cur} / {pages}</span>
            <button className="btn btn-secondary btn-sm" disabled={cur >= pages} onClick={() => setPage(cur + 1)} aria-label="Halaman berikutnya"><ChevronRight size={14} /></button>
          </div>
        </div>
      )}
    </div>
  )
}
