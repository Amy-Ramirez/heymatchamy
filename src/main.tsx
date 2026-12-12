import { render } from 'preact'
import './index.css'
import { App } from './app.tsx'

render(<App />, document.getElementById('app')!)

// la voz con IA ya no está: su clave no se queda guardada en el móvil
localStorage.removeItem('elevenlabs')

// Modo app instalable: funciona sin conexión. Se actualiza sola porque el service worker
// pide siempre primero la versión nueva a internet (sin recargar a mitad de una exportación).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // iOS no recarga la app al volver a abrirla: al volver, mira si hay versión nueva
    // y recarga sola, pero solo en la pantalla de inicio (nunca a mitad de un análisis o exportación).
    const mirar = async () => {
      if (document.visibilityState !== 'visible') return
      reg.update().catch(() => {})
      try {
        const html = await (await fetch('./index.html', { cache: 'no-store' })).text()
        const nuevo = html.match(/assets\/index-[\w-]+\.js/)?.[0]
        const actual = [...document.scripts].map((s) => s.src.match(/assets\/index-[\w-]+\.js/)?.[0]).find(Boolean)
        if (nuevo && actual && nuevo !== actual && document.body.dataset.pantalla === 'inicio') location.reload()
      } catch { /* sin conexión */ }
    }
    document.addEventListener('visibilitychange', mirar)
    mirar()
  }).catch(() => {})
}
