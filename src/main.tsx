import { render } from 'preact'
import './index.css'
import { App } from './app.tsx'
import { iniciarCopia } from './lib/copia'

render(<App />, document.getElementById('app')!)

// copia de seguridad en tu Google Drive (si la has conectado): sube sola lo que cambias
iniciarCopia()

// la voz con IA ya no está: su clave no se queda guardada en el móvil
localStorage.removeItem('elevenlabs')

// Modo app instalable: funciona sin conexión. Se actualiza sola porque el service worker
// pide siempre primero la versión nueva a internet (sin recargar a mitad de una exportación).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // iOS no recarga la app al volver a abrirla (vuelve a donde la dejaste, p. ej. dentro de un vídeo).
    // Así que mira a menudo si hay versión nueva: en el inicio recarga sola; en otra pantalla
    // avisa con un botón (nunca recarga sola a mitad de una grabación o una exportación).
    let hayNueva = false
    const enInicio = () => document.body.dataset.pantalla === 'inicio'
    const aplicar = () => {
      if (!hayNueva) return
      if (enInicio()) { location.reload(); return }
      if (document.getElementById('version-nueva') || document.body.dataset.pantalla === 'subs') return
      const d = document.createElement('div')
      d.id = 'version-nueva'
      d.innerHTML = '<span>🆕 Hay una versión nueva de la app</span><button class="si">Actualizar</button><button class="no" aria-label="Luego">✕</button>'
      d.querySelector<HTMLButtonElement>('.si')!.onclick = () => location.reload()
      d.querySelector<HTMLButtonElement>('.no')!.onclick = () => d.remove()
      document.body.appendChild(d)
    }
    const mirar = async () => {
      if (document.visibilityState !== 'visible') return
      reg?.update?.().catch(() => {})
      try {
        const html = await (await fetch('./index.html', { cache: 'no-store' })).text()
        const nuevo = html.match(/assets\/index-[\w-]+\.js/)?.[0]
        const actual = [...document.scripts].map((s) => s.src.match(/assets\/index-[\w-]+\.js/)?.[0]).find(Boolean)
        if (nuevo && actual && nuevo !== actual) { hayNueva = true; aplicar() }
      } catch { /* sin conexión */ }
    }
    document.addEventListener('visibilitychange', mirar)
    // al volver al inicio con una versión nueva esperando, se pone ya
    new MutationObserver(aplicar).observe(document.body, { attributes: true, attributeFilter: ['data-pantalla'] })
    setInterval(mirar, 2 * 60 * 1000)
    mirar()
  }).catch(() => {})
}
