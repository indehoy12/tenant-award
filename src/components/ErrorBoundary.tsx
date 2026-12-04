import { Component, type ErrorInfo, type ReactNode } from 'react'

/** Menahan error render agar tidak membuat seluruh aplikasi menjadi layar putih. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null }
  static getDerivedStateFromError(err: Error) { return { err } }
  componentDidCatch(err: Error, info: ErrorInfo) { console.error('UI error:', err, info.componentStack) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
        <p className="font-semibold">Terjadi kesalahan pada halaman ini.</p>
        <p className="mt-1 break-words text-xs">{this.state.err.message}</p>
        <button className="mt-3 rounded-lg bg-rose-600 px-3 py-1.5 text-white" onClick={() => location.reload()}>Muat ulang</button>
      </div>
    )
  }
}
