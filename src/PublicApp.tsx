import PublicInvitation from './pages/PublicInvitation'

/** Tanpa react-router/Firebase: token diambil langsung dari alamat /undangan/<token>. */
export default function PublicApp() {
  const token = decodeURIComponent(location.pathname.split('/')[2] || '')
  return <PublicInvitation token={token} />
}
