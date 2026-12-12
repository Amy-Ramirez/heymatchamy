// Tu voz con IA (ElevenLabs): copia tu voz una vez y luego lee el guion de cada vídeo.
// La clave y el número de tu voz se guardan SOLO en este móvil (nunca en el código ni en los proyectos).
import type { Word } from '../types';

const API = import.meta.env.DEV && localStorage.getItem('elevenPrueba') ? '/eleven-prueba' : 'https://api.elevenlabs.io';
const CLAVE = 'elevenlabs';
const MODELO = 'eleven_multilingual_v2';

export interface ConfigVoz { clave?: string; voz?: string }
export const configVoz = (): ConfigVoz => { try { return JSON.parse(localStorage.getItem(CLAVE) || '{}'); } catch { return {}; } };
export function guardarConfigVoz(c: ConfigVoz) { localStorage.setItem(CLAVE, JSON.stringify(c)); }
export const vozLista = () => { const c = configVoz(); return !!(c.clave && c.voz); };

/** Llama a ElevenLabs y traduce sus errores a algo que se entienda. */
async function llamar(ruta: string, init: RequestInit = {}): Promise<any> {
  const { clave } = configVoz();
  if (!clave) throw new Error('falta tu clave de ElevenLabs (en Ajustes)');
  let r: Response;
  try {
    r = await fetch(API + ruta, { ...init, headers: { 'xi-api-key': clave, ...(init.headers ?? {}) } });
  } catch {
    throw new Error('no hay conexión con ElevenLabs (¿tienes internet?)');
  }
  const txt = await r.text();
  let j: any = null;
  try { j = JSON.parse(txt); } catch { /* */ }
  if (r.ok) return j;
  const d = j?.detail ?? {};
  const st = String(d.status ?? d.code ?? '');
  const msg = String(d.message ?? (typeof j?.detail === 'string' ? j.detail : '') ?? '');
  if (st === 'invalid_api_key' || (r.status === 401 && !/permission/i.test(st + msg))) throw new Error('la clave de ElevenLabs no vale: cópiala otra vez');
  if (/permission/i.test(st + msg)) throw new Error('a tu clave de ElevenLabs le falta un permiso: créala con todos los permisos');
  if (/quota|credit|character_limit/i.test(st + msg)) throw new Error('te has quedado sin créditos este mes en ElevenLabs');
  if (/voice_not_found/i.test(st) || (r.status === 404 && /voice/i.test(msg))) throw new Error('no encuentro tu voz en ElevenLabs: créala otra vez en Ajustes');
  if (/instant_voice_cloning|can_not_use|subscription|plan/i.test(st + msg)) throw new Error('tu plan de ElevenLabs no deja copiar voces: necesitas el plan Starter o superior');
  throw new Error(`ElevenLabs dice: ${msg || st || r.status}`);
}

/** Comprueba la clave: tu plan y los caracteres que te quedan este mes. */
export async function comprobarClave(): Promise<{ plan: string; usados: number; limite: number } | null> {
  try {
    const s = await llamar('/v1/user/subscription');
    return { plan: s.tier ?? '', usados: s.character_count ?? 0, limite: s.character_limit ?? 0 };
  } catch (e) {
    // una clave con permisos limitados puede no dejar ver el plan, pero valer para todo lo demás
    if (/permiso/.test((e as Error).message)) return null;
    throw e;
  }
}

/** Audio a WAV (lo aceptan todos los servicios, venga del iPhone o del ordenador). */
async function aWav(b: Blob): Promise<Blob> {
  const ac = new OfflineAudioContext(1, 1, 44100);
  const buf = await ac.decodeAudioData(await b.arrayBuffer());
  const sr = buf.sampleRate, n = buf.length, x = buf.getChannelData(0);
  const dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 0x7fff, true);
  return new Blob([dv], { type: 'audio/wav' });
}

/** Copia tu voz a partir de tu grabación. Devuelve el número de tu voz en ElevenLabs. */
export async function crearVoz(muestra: Blob): Promise<string> {
  const f = new FormData();
  f.append('name', 'heymatchamy');
  f.append('description', 'Voz para los vídeos de matcha');
  f.append('files', await aWav(muestra), 'muestra.wav');
  f.append('remove_background_noise', 'false');
  const r = await llamar('/v1/voices/add', { method: 'POST', body: f });
  if (!r?.voice_id) throw new Error('ElevenLabs no ha devuelto tu voz');
  return r.voice_id;
}

/** Borra tu voz de ElevenLabs. */
export async function borrarVoz(id: string) {
  await llamar(`/v1/voices/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch((e) => {
    if (!/no encuentro tu voz/.test((e as Error).message)) throw e;
  });
}

/** Lee un texto con tu voz. Devuelve el audio y cada palabra con su momento (para los subtítulos y para ajustar el vídeo). */
export async function hablar(texto: string): Promise<{ audio: Blob; palabras: Word[] }> {
  const { voz } = configVoz();
  if (!voz) throw new Error('aún no has creado tu voz (en Ajustes)');
  const r = await llamar(`/v1/text-to-speech/${encodeURIComponent(voz)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text: texto,
      model_id: MODELO,
      voice_settings: { stability: 0.45, similarity_boost: 0.85, style: 0.15, use_speaker_boost: true },
    }),
  });
  const bin = atob(r.audio_base64 ?? '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const tipo = bytes[0] === 0x52 && bytes[1] === 0x49 ? 'audio/wav' : 'audio/mpeg';
  return { audio: new Blob([bytes], { type: tipo }), palabras: palabrasDeAlineacion(r.alignment ?? r.normalized_alignment) };
}

/** De letras con su momento a palabras con su momento. */
function palabrasDeAlineacion(al: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } | undefined): Word[] {
  if (!al?.characters?.length) return [];
  const out: Word[] = [];
  let w = '', a = 0, b = 0;
  al.characters.forEach((c, i) => {
    if (/\s/.test(c)) { if (w) out.push({ w, a: +a.toFixed(3), b: +b.toFixed(3) }); w = ''; return; }
    if (!w) a = al.character_start_times_seconds[i];
    w += c;
    b = al.character_end_times_seconds[i];
  });
  if (w) out.push({ w, a: +a.toFixed(3), b: +b.toFixed(3) });
  return out;
}

/** Lo que leerá tu voz: el guion de las partes que salen en el vídeo, en orden. */
export function textoGuion(partes: string[]): string {
  return partes.map((x) => x.trim()).filter(Boolean).map((x) => (/[.!?…]$/.test(x) ? x : x + '.')).join(' ');
}

/** Texto para leer en voz alta al crear tu voz (un minuto, con tu tono de siempre). */
export const TEXTO_MUESTRA = `Hoy hemos venido a una cafetería pequeñita y muy acogedora, de esas que encuentras por casualidad. Yo me pedí un iced matcha latte con leche de avena y, para compartir, una tarta de queso. ¿Sabéis qué es lo que más me gusta de probar matchas? Que cada sitio lo prepara a su manera: unos lo hacen más suave, otros más intenso, y algunos le ponen tanta leche que casi no se nota. Este, sinceramente, estaba buenísimo: cremoso, nada amargo y con un verde precioso. El sitio tiene mucha luz, plantas por todas partes y una música que te dan ganas de quedarte toda la tarde. Mi consejo: id entre semana, porque el fin de semana hay cola. Le doy un ocho y medio sobre diez. Y vosotros, ¿qué matcha queréis que pruebe la semana que viene? Os leo en comentarios. ¡Nos vemos en el siguiente!`;
