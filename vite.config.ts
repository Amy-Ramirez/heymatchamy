import preact from '@preact/preset-vite'
import { defineConfig, type Plugin } from 'vite'
import { readdirSync, createReadStream, statSync } from 'node:fs'
import { basename, join } from 'node:path'

// Solo en el ordenador (npm run dev): sirve los clips de prueba de Jade.
const DEMO = join(import.meta.dirname, '..', 'brutos', '2026-11-jade')
function demo(): Plugin {
  return {
    name: 'demo-clips',
    apply: 'serve',
    configureServer(s) {
      s.middlewares.use('/demo', (req, res) => {
        const n = decodeURIComponent((req.url || '/').slice(1))
        if (n === 'lista') {
          const fs = readdirSync(DEMO).filter((f) => f.endsWith('.mp4'))
          res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(fs)); return
        }
        const p = join(DEMO, basename(n.replace(/\\/g, '/')))
        res.setHeader('content-type', 'video/mp4'); res.setHeader('content-length', statSync(p).size)
        createReadStream(p).pipe(res)
      })
    },
  }
}

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) },
  plugins: [preact(), demo()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
})
