export type Cat =
  | 'matcha' | 'vertido' | 'preparacion' | 'fachada' | 'interior'
  | 'carta' | 'comida' | 'persona' | 'arte' | 'nada';

/** Partes del vídeo, en el orden de la serie (el «gancho» es la intro con tu voz y la máquina de escribir). */
export type SectionId =
  | 'gancho' | 'lugar' | 'carta' | 'sorbo' | 'ficha' | 'comida' | 'veredicto' | 'ambiente' | 'preparacion' | 'tomas';

export const SECCIONES: { id: SectionId; nombre: string; color: string }[] = [
  { id: 'gancho', nombre: 'Intro', color: '#e85d75' },
  { id: 'lugar', nombre: 'El sitio', color: '#f0a33a' },
  { id: 'carta', nombre: 'Carta y precio', color: '#e0c341' },
  { id: 'sorbo', nombre: 'Tú bebiendo', color: '#2f9e8f' },
  { id: 'ficha', nombre: 'Tu matcha (removiendo)', color: '#3d7dd8' },
  { id: 'comida', nombre: 'Comida', color: '#d9773c' },
  { id: 'veredicto', nombre: 'Tu opinión', color: '#7b5cd6' },
  { id: 'ambiente', nombre: 'El local', color: '#c9a227' },
  { id: 'preparacion', nombre: 'Cómo lo preparan', color: '#57b36a' },
  { id: 'tomas', nombre: 'Parte graciosa', color: '#666' },
];

export interface FrameInfo {
  t: number;
  sharp: number;   // nitidez 0..1
  bright: number;  // brillo 0..1
  motion: number;  // movimiento respecto al anterior 0..1
  green: number;   // proporción de píxeles "verde matcha"
  face: number;    // 0..1 cara visible (tamaño y confianza)
  cats: Record<Cat, number>; // probabilidad por categoría (CLIP)
  /** centro de la cara más grande (0..1 del ancho/alto), para encuadrar */
  fx?: number; fy?: number;
  /** centro de lo verde (el matcha), para encuadrar los planos de bebida */
  gx?: number; gy?: number;
  /** huella de color 4×4 (RGB): sirve para no repetir planos casi iguales */
  firma?: number[];
}

export interface AudioWin { t: number; dur: number; rms: number; laugh: number; speech: number }

export interface ClipInfo {
  id: string;
  name: string;
  dur: number;
  w: number;
  h: number;
  hasAudio: boolean;
  thumb: string;       // dataURL pequeño
  frames: FrameInfo[];
  audio: AudioWin[];
  /** Rasgos de lo que se ve (tipo de matcha, comida, estilo del local…), 0..1. */
  rasgos?: Record<string, number>;
  /** Cuánta evidencia hay para cada grupo de rasgos (bebida, comida, local…). */
  peso?: Record<string, number>;
  /** Color medio del matcha en los planos de bebida (HSL). */
  verde?: { h: number; s: number; l: number; n: number };
  /** Solo se usa para la parte graciosa: no entra en el resto del montaje. */
  soloGraciosa?: boolean;
  /** Lo has quitado del vídeo (p. ej. es de otra cafetería): no vuelve a salir en ninguna parte. */
  fuera?: boolean;
  /** Una toma de un vídeo que traía varias: el archivo guardado (el id del vídeo) y dónde empieza la toma en él. */
  archivo?: string;
  desde?: number;
  /** Ya se han buscado cortes dentro (si no hay este campo, es un vídeo de antes sin revisar). */
  cortes?: number[];
}

export type Zoom = 'in' | 'out' | 'golpe' | 'fijo' | 'paneo';

export interface Segment {
  id: string;
  clipId: string;
  section: SectionId;
  start: number;  // segundo de inicio en el clip
  dur: number;    // duración en el vídeo final
  speed: number;  // 1 normal, 0.6 cámara lenta
  zoom: Zoom;
  focus: [number, number];
  crop: number;   // 1 = sin recorte extra; 1.4 = acercar hacia el foco
  bw: boolean;
  clipVol: number; // volumen del sonido original (0..3; 1 = tal cual)
  /** punto a encuadrar (cara o matcha), 0..1 del clip; si está, manda sobre focus */
  sujeto?: [number, number];
}

/** Punto de la línea de tiempo pegado a un plano: si el plano se mueve o cambia de duración, el texto va con él. */
export interface Ancla { seg: string; off: number; t: number }
export type TipoRotulo =
  | 'gancho'    // la intro: «21 días probando / Matchas / Día N» a máquina de escribir
  | 'lugar'     // nombre y dirección, como en el Día 1
  | 'carta'     // pegatina con tu bebida y su precio
  | 'carta2'    // pegatina con la comida y su precio (se mueve aparte)
  | 'sitio' | 'bueno' | 'calidad' | 'consejo' // notas a mano con tu opinión
  | 'comida' | 'veredicto' | 'libre'
  | 'ciudad'    // «🇬🇧 En Londres» cuando grabas fuera de casa (en vídeos ya editados va aparte)
  | 'color' | 'textura' | 'sabor'; // de versiones antiguas
/** Un texto en pantalla (pista de textos del editor). */
export interface Rotulo {
  id: string; tipo: TipoRotulo; texto?: string; a: Ancla; b: Ancla;
  /** desplazamiento respecto a su sitio de siempre (en píxeles del vídeo 1080×1920) */
  pos?: [number, number];
  /** tamaño (1 = normal) */
  escala?: number;
  /** color del texto (o de la pegatina) */
  color?: string;
  /** título de las notas a mano («la calidad», «para comer»…); vacío = sin título */
  etiqueta?: string;
}

export interface Word { w: string; a: number; b: number }

export interface Info {
  lugar: string;
  zona: string;
  bebida: string;
  precio: string;
  serie: string;
  gancho: string;
  color: string;
  textura: string;
  sabor: string;
  notaColor: number;   // 0 = sin puntuación
  notaTextura: number;
  notaSabor: number;
  nota: string;        // "9/10"
  volveria: boolean;
  destacado: string;   // lo que más le gustó (texto libre)
  comida?: string;     // qué comiste (vacío si nada)
  /** número de día de la serie («Día 4») */
  dia?: number;
  precioComida?: string;
  /** tu opinión, con tus palabras (salen como notas a mano en el vídeo) */
  bueno?: string;      // ¿está bueno?
  calidad?: string;    // ¿se nota que es buen matcha?
  sitio?: string;      // cómo es el local
  consejo?: string;    // tu consejo para quien vaya
  /** ciudad de este vídeo (si no es la tuya de siempre, sale «En Londres» en la intro) */
  ciudad?: string;
}

/** Un trozo de la voz en off: de qué grabación sale y en qué parte del vídeo suena. */
export interface TrozoVoz {
  sec: SectionId;
  src: 'voz' | 'parte' | 'nada'; // grabación entera, grabación solo de esa parte, o sin voz
  desde: number;  // segundo de la grabación
  dur: number;    // lo que dura en el vídeo
  en: number;     // segundo del vídeo donde empieza
  /** lo que suena de voz, si la parte dura más que la frase (para que ninguna parte sea un flash) */
  voz?: number;
}

/**
 * Un trozo de tu voz grabado encima del vídeo, mientras lo ves: suena en su sitio y el vídeo no cambia.
 * Varias tomas pueden salir de la misma grabación (si grabas encima de una parte, la toma vieja se corta).
 */
export interface TomaVoz {
  id: string;
  archivo: string;  // la grabación: `${proyecto}/${archivo}`
  en: number;       // segundo del vídeo donde empieza
  desde: number;    // segundo de la grabación
  dur: number;
  dicho?: Word[];   // lo que dices (tiempo de la grabación); sin esto aún no tiene subtítulos
  fallo?: string;   // no se pudieron crear sus subtítulos
}

/** Cómo salen los subtítulos en una parte del vídeo (lo eliges tú en cada escena). */
export interface EstiloSubs {
  /** tamaño (1 = normal) */
  escala?: number;
  /** cuánto se ha movido desde su sitio, en píxeles del vídeo (las palabras sueltas son de la versión anterior) */
  pos?: [number, number] | 'arriba' | 'centro' | 'abajo';
  tam?: 's' | 'm' | 'l' | 'xl';
  /** sin subtítulos en esta escena */
  no?: boolean;
}

/** Una parte regrabada aparte. */
export interface ParteVoz { offset: number; dur: number; dicho: Word[]; /** subtítulos del guion a tu ritmo (aún sin escuchar tus palabras exactas) */ aprox?: boolean }

export interface Project {
  id: string;
  creado: number;
  info: Info;
  clips: ClipInfo[];
  segments: Segment[];
  guion: Partial<Record<SectionId, string>>;
  /** la voz que lee el guion (el vídeo se ajusta a ella); ia: creada con tu voz de ElevenLabs */
  voz?: { offset: number; dur: number; ia?: boolean; texto?: string };
  /** lo que grabas tú encima del vídeo, a trozos */
  tomas?: TomaVoz[];
  /** tamaño y sitio de los subtítulos en cada parte */
  subsEstilo?: Partial<Record<SectionId, EstiloSubs>>;
  /** planos que has quitado (trozo de cada vídeo): el montaje automático no los vuelve a poner */
  descartes?: { clipId: string; a: number; b: number }[];
  palabras: Word[];      // subtítulos (tiempo del vídeo final)
  dicho?: Word[];        // transcripción bruta de la voz (tiempo de la nota de voz)
  dichoAprox?: boolean;  // dicho = el guion repartido al ritmo de tu voz (falta escuchar las palabras exactas)
  subsOn: boolean;
  tomasIdx: number;      // qué candidata de tomas falsas se usa
  tomasCands: { clipId: string; start: number; dur: number; score: number }[];
  /** true cuando el vídeo ya está montado y se puede abrir en el editor. */
  analizado: boolean;
  /** versión del montaje automático con la que se hizo (para rehacer los de versiones viejas) */
  plantilla?: number;
  /** Textos en pantalla con su momento (si no están, se ponen solos según las secciones). */
  rotulos?: Rotulo[];
  /** true si has movido o cambiado algún texto a mano (entonces no se recolocan solos). */
  rotulosEditados?: boolean;
  /** Vídeos ya guardados en el móvil que faltan por analizar (permite reanudar).
   *  copiando: aún se está guardando en la app (si la app se cierra antes, ese vídeo se perdió). */
  pendientes?: { id: string; name: string; soloGraciosa?: boolean; copiando?: boolean }[];
  /** Vídeos que no se pudieron leer. */
  fallidos?: string[];
  /** La parte graciosa que eliges tú (va al final, tras el pitido, en blanco y negro). */
  graciosa?: { clipId: string; start: number; dur: number };
  /** Última sugerencia automática de cada texto: si no la has cambiado, se puede mejorar sola. */
  auto?: Partial<Record<keyof Info, string>>;
  /** Frases del guion propuestas a partir de los vídeos (ambiente, preparación, comida). */
  frases?: Partial<Record<SectionId, string>>;
  /** Ideas de gancho personalizadas. */
  ganchos?: string[];
  musica?: Musica;
  /** Textos de publicación que has retocado (si no, se generan solos). */
  textos?: { tiktok?: string; instagram?: string };
  /** portada: de qué vídeo y segundo sale la foto, y su título */
  portada?: { clipId: string; t: number; titulo?: string; enVideo?: boolean };
  /** El iPhone cerró la app buscando cortes en sus vídeos: no se vuelve a intentar. */
  sinRevisarCortes?: boolean;
  /** 'editado': un vídeo que ya editaste tú (solo se le ponen pegatinas, subtítulos y portada) */
  modo?: 'serie' | 'editado';
  /** voz por partes: las que has regrabado y las que has dejado sin voz */
  partes?: Partial<Record<SectionId, ParteVoz>>;
  sinVoz?: SectionId[];
  vozMapa?: TrozoVoz[];
  /** partes y textos que puso el montaje automático (para aprender lo que quitas) */
  seccionesMontaje?: SectionId[];
  /** cuándo lo diste por terminado (la app aprende de él) */
  terminado?: number;
  /** la nota de voz de la cafetería (rellena los datos sola) */
  notaVoz?: { estado: 'pendiente' | 'hecha' | 'error'; texto?: string; entendido?: string[]; error?: string };
  editado?: number;      // última vez que cambiaste algo en el editor
  finalCreado?: number;  // cuándo se creó el MP4 final guardado
}

export interface Musica {
  on: boolean;
  estilo: 'lofi' | 'bossa' | 'chill';
  semilla: number;
  vol: number;      // 0..2 (1 = volumen por defecto, ya bajito)
  propia?: string;  // nombre del archivo si subiste tu música
}
