import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore'

// Kunci web Firebase memang publik; keamanan data dijaga oleh aturan Firestore (firestore.rules) dan fungsi server.
const cfg = {
  apiKey: import.meta.env.VITE_FB_API_KEY as string | undefined, authDomain: import.meta.env.VITE_FB_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FB_PROJECT_ID as string | undefined, storageBucket: import.meta.env.VITE_FB_STORAGE_BUCKET as string | undefined,
  appId: import.meta.env.VITE_FB_APP_ID as string | undefined,
}
export const firebaseReady = !!cfg.apiKey && !!cfg.projectId && !!cfg.appId
const app = initializeApp({ ...cfg, apiKey: cfg.apiKey || 'missing-key', projectId: cfg.projectId || 'missing-project', appId: cfg.appId || 'missing-app' })
export const auth = getAuth(app)
// Cache memori saja (bukan IndexedDB): data tenant tidak tertinggal di perangkat bersama setelah pengguna keluar.
// Deteksi otomatis long-polling: tetap realtime di jaringan yang memblokir WebSocket/proxy (wifi gedung, kantor).
let _db: Firestore
try { _db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true }) } catch { _db = getFirestore(app) }
export const db: Firestore = _db
