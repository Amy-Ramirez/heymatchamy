// Ajustes de la app (solo en este móvil).
export interface Ajustes {
  ciudad: string;
  hashtagsTikTok: string;   // siempre se añaden en TikTok
  hashtagsInsta: string;    // siempre se añaden en Instagram
}

const DEF: Ajustes = {
  ciudad: 'Madrid',
  hashtagsTikTok: '#heymatchamy #matcha #matchalatte',
  hashtagsInsta: '#heymatchamy #matchalatte',
};

export function ajustes(): Ajustes {
  try { return { ...DEF, ...JSON.parse(localStorage.getItem('ajustes') || '{}') }; } catch { return { ...DEF }; }
}

export function guardarAjustes(a: Partial<Ajustes>) {
  localStorage.setItem('ajustes', JSON.stringify({ ...ajustes(), ...a }));
}
