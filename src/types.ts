export type Cat =
  | 'matcha' | 'vertido' | 'preparacion' | 'fachada' | 'interior'
  | 'carta' | 'comida' | 'persona' | 'arte' | 'nada';

export type SectionId =
  | 'gancho' | 'lugar' | 'ambiente' | 'preparacion' | 'sorbo' | 'comida' | 'ficha' | 'veredicto' | 'tomas';

export const SECCIONES: { id: SectionId; nombre: string; color: string }[] = [
  { id: 'gancho', nombre: 'Gancho', color: '#e85d75' },
  { id: 'lugar', nombre: 'Dónde', color: '#f0a33a' },
  { id: 'ambiente', nombre: 'Ambiente', color: '#c9a227' },
  { id: 'preparacion', nombre: 'Preparación', color: '#57b36a' },
  { id: 'sorbo', nombre: 'Sorbo', color: '#2f9e8f' },
  { id: 'ficha', nombre: 'Ficha', color: '#3d7dd8' },
  { id: 'comida', nombre: 'Comida', color: '#d9773c' },
  { id: 'veredicto', nombre: 'Veredicto', color: '#7b5cd6' },
  { id: 'tomas', nombre: 'Tomas falsas', color: '#666' },
];

export interface FrameInfo {
  t: number;
  sharp: number;   // nitidez 0..1
  bright: number;  // brillo 0..1
  motion: number;  // movimiento respecto al anterior 0..1
  green: number;   // proporción de píxeles "verde matcha"
  face: number;    // 0..1 cara visible (tamaño y confianza)
  cats: Record<Cat, number>; // probabilidad por categoría (CLIP)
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
}

export type Zoom = 'in' | 'out' | 'golpe' | 'fijo';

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
  clipVol: number; // volumen del sonido original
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
}

export interface Project {
  id: string;
  creado: number;
  info: Info;
  clips: ClipInfo[];
  segments: Segment[];
  guion: Partial<Record<SectionId, string>>;
  voz?: { offset: number; dur: number };
  palabras: Word[];      // subtítulos (tiempo del vídeo final)
  dicho?: Word[];        // transcripción bruta de la voz (tiempo de la nota de voz)
  subsOn: boolean;
  tomasIdx: number;      // qué candidata de tomas falsas se usa
  tomasCands: { clipId: string; start: number; dur: number; score: number }[];
  /** true cuando el vídeo ya está montado y se puede abrir en el editor. */
  analizado: boolean;
  /** Vídeos ya guardados en el móvil que faltan por analizar (permite reanudar). */
  /** copiando: aún se está guardando en la app (si la app se cierra antes, ese vídeo se perdió). */
  /** versión del montaje automático con la que se hizo (para rehacer los de versiones viejas) */
  plantilla?: number;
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
