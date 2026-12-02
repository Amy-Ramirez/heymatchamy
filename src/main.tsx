import { render } from 'preact'
import './index.css'
import { App } from './app.tsx'

render(<App />, document.getElementById('app')!)

// Modo app instalable: funciona sin conexión. Se actualiza sola porque el service worker
// pide siempre primero la versión nueva a internet (sin recargar a mitad de una exportación).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}
