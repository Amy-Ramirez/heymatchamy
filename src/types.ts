export type Cat =
  | 'matcha' | 'vertido' | 'preparacion' | 'fachada' | 'interior'
  | 'carta' | 'comida' | 'persona' | 'arte' | 'nada';

export type SectionId =
  | 'gancho' | 'lugar' | 'ambiente' | 'preparacion' | 'sorbo' | 'ficha' | 'veredicto' | 'tomas';

export const SECCIONES: { id: SectionId; nombre: string; color: string }[] = [
  { id: 'gancho', nombre: 'Gancho', color: '#e85d75' },
  { id: 'lugar', nombre: 'Dónde', color: '#f0a33a' },
  { id: 'ambiente', nombre: 'Ambiente', color: '#c9a227' },
  { id: 'preparacion', nombre: 'Preparación', color: '#57b36a' },
  { id: 'sorbo', nombre: 'Sorbo', color: '#2f9e8f' },
  { id: 'ficha', nombre: 'Ficha', color: '#3d7dd8' },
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
  analizado: boolean;
}
