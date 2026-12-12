import preact from '@preact/preset-vite'
import { defineConfig, type Plugin } from 'vite'
import { readdirSync, createReadStream, statSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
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

// Solo en el ordenador: imita a ElevenLabs (con la voz del Mac) para probar la app sin gastar créditos.
// Se activa con localStorage.elevenPrueba = '1'.
function elevenPrueba(): Plugin {
  return {
    name: 'eleven-prueba',
    apply: 'serve',
    configureServer(s) {
      s.middlewares.use('/eleven-prueba', (req, res) => {
        const json = (c: number, o: unknown) => { res.statusCode = c; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)) }
        if (req.headers['xi-api-key'] === 'mala') return json(401, { detail: { status: 'invalid_api_key', message: 'Invalid API key' } })
        const url = req.url || ''
        const trozos: Buffer[] = []
        req.on('data', (c: Buffer) => trozos.push(c))
        req.on('end', () => {
          const cuerpo = Buffer.concat(trozos)
          if (url.startsWith('/v1/user/subscription')) return json(200, { tier: 'starter', character_count: 1234, character_limit: 30000 })
          if (url.startsWith('/v1/voices/add')) return json(200, { voice_id: 'voz-prueba', requires_verification: false, recibido: cuerpo.length })
          if (req.method === 'DELETE') return json(200, { status: 'ok' })
          if (/\/v1\/text-to-speech\/[^/]+\/with-timestamps/.test(url)) {
            const { text } = JSON.parse(cuerpo.toString() || '{}') as { text: string }
            const wav = join(tmpdir(), 'eleven-prueba.wav')
            execFileSync('say', ['-v', 'Mónica', '-r', '180', '-o', wav, '--file-format=WAVE', '--data-format=LEI16@22050', text])
            const b = readFileSync(wav)
            const dur = (b.length - 44) / (22050 * 2)
            // reparto de las letras en el tiempo (las pausas en comas y puntos)
            const ch = [...text]
            const peso = ch.map((c) => (/\s/.test(c) ? 0.6 : /[.,;:!?]/.test(c) ? 4 : 1))
            const tot = peso.reduce((a, x) => a + x, 0)
            let t = 0.15
            const ini: number[] = [], fin: number[] = []
            ch.forEach((_, i) => { const d = (peso[i] / tot) * (dur - 0.3); ini.push(+t.toFixed(3)); t += d; fin.push(+t.toFixed(3)) })
            const al = { characters: ch, character_start_times_seconds: ini, character_end_times_seconds: fin }
            return json(200, { audio_base64: b.toString('base64'), alignment: al, normalized_alignment: al })
          }
          json(404, { detail: { status: 'not_found', message: 'no existe en la prueba' } })
        })
      })
    },
  }
}

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })) },
  plugins: [preact(), demo(), elevenPrueba()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
})
