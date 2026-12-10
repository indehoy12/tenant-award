import { createRoot } from 'react-dom/client'
import './index.css'

// Halaman undangan tamu dimuat ringan: tanpa Firebase, Auth, atau kode dashboard (jauh lebih cepat di HP/jaringan lambat).
const root = createRoot(document.getElementById('root')!)
if (/^\/golf\/[^/]+\/?$/.test(location.pathname)) {
  void import('./GolfPublic').then(m => root.render(<m.default />))
} else if (/^\/undangan\/[^/]+\/?$/.test(location.pathname)) {
  void import('./PublicApp').then(m => root.render(<m.default />))
} else {
  void import('./AdminApp').then(m => root.render(<m.default />))
}
