import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Library besar dipisah agar di-cache browser dan hanya dimuat saat dibutuhkan (ExcelJS/JSZip dimuat dinamis).
export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2020', chunkSizeWarningLimit: 1000,
    rollupOptions: { output: { manualChunks(id) {
      if (!id.includes('node_modules')) return
      if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler|@remix-run)\//.test(id)) return 'react'
      if (/node_modules\/(@firebase|firebase)\//.test(id)) return 'firebase'
    } } },
  },
})
