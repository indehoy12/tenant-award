import { StrictMode } from 'react'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './lib/auth'
import { EventProvider } from './lib/event'
import { UIProvider } from './components/ui'
import { ErrorBoundary } from './components/ErrorBoundary'

export default function AdminApp() {
  return <StrictMode><BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><UIProvider><AuthProvider><EventProvider><ErrorBoundary><App /></ErrorBoundary></EventProvider></AuthProvider></UIProvider></BrowserRouter></StrictMode>
}
