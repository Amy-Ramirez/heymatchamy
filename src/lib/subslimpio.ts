// Subtítulos «en limpio»: en el iPhone, escuchar tu voz con el vídeo abierto gasta tanta memoria que iOS cierra la app.
// Así que la app se recarga, escucha tu voz sin nada más abierto, guarda los subtítulos y te devuelve a tu vídeo.
import { esIOS } from './ai';
import { hayNube } from './nube';

const CLAVE = 'subsPendientes';
export interface Pendiente { pid: string; intentos: number; tab?: string; t?: number; todas?: boolean }

/** En el iPhone (salvo con Groq, que no gasta memoria del móvil); en el ordenador solo si se pide (para probarlo). */
export const modoLimpio = () => (esIOS && !hayNube()) || !!localStorage.getItem('subsLimpio');

export function subsPendientes(): Pendiente | null {
  try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch { return null; }
}
export function guardarPendiente(x: Pendiente) { localStorage.setItem(CLAVE, JSON.stringify(x)); }
export function acabarSubs() { localStorage.removeItem(CLAVE); }

/** Recarga la app para poner los subtítulos que faltan; al acabar vuelve a esta pestaña y a este instante. */
export function pedirSubsLimpio(pid: string, volver: { tab?: string; t?: number; todas?: boolean } = {}) {
  guardarPendiente({ pid, intentos: 0, ...volver });
  location.reload();
}
