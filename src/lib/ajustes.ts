// Ajustes de la app (solo en este móvil).
export interface Ajustes {
  ciudad: string;
  hashtagsTikTok: string;   // siempre se añaden en TikTok
  hashtagsInsta: string;    // siempre se añaden en Instagram
  /** las dos líneas de la intro de la serie */
  serie1: string;
  serie2: string;
}

const DEF: Ajustes = {
  ciudad: 'Madrid',
  hashtagsTikTok: '#heymatchamy #matcha #matchalatte',
  hashtagsInsta: '#heymatchamy #matchalatte',
  serie1: '21 días probando',
  serie2: 'Matchas',
};

export function ajustes(): Ajustes {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem('ajustes') || '{}') }; } catch { return { ...DEF }; }
}

/** Volumen del sonido de la cafetería en los clips (lo que se oye de fondo), para los vídeos nuevos: 5 % si no lo cambias. */
export function volAmbiente(): number {
  const v = parseFloat(localStorage.getItem('volAmbiente') ?? '');
  return isFinite(v) ? v : 0.05;
}
export function guardarVolAmbiente(v: number) { localStorage.setItem('volAmbiente', String(v)); }

export function guardarAjustes(a: Partial<Ajustes>) {
  localStorage.setItem('ajustes', JSON.stringify({ ...ajustes(), ...a }));
}
