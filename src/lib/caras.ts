// Detector de caras (MediaPipe, dentro del móvil): sirve para encontrar tu sorbo, tu reacción y las tomas falsas.
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';

let det: FaceDetector | null = null;

export async function cargarCaras() {
  if (det) return det;
  const base = new URL('./mediapipe', document.baseURI).href;
  const files = await FilesetResolver.forVisionTasks(base);
  det = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + '/blaze_face_short_range.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.55,
  });
  return det;
}

/** s: 0..1 según lo grande y clara que se ve la cara más grande; x, y: su centro (0..1). */
export async function caraEn(c: HTMLCanvasElement): Promise<{ s: number; x?: number; y?: number }> {
  const d = await cargarCaras();
  const r = d.detect(c);
  let mejor: { s: number; x?: number; y?: number } = { s: 0 };
  for (const f of r.detections) {
    const b = f.boundingBox;
    if (!b) continue;
    const area = (b.width * b.height) / (c.width * c.height);
    const conf = f.categories[0]?.score ?? 0.5;
    const s = Math.min(1, Math.sqrt(area) * 3.2) * conf;
    if (s > mejor.s) mejor = { s, x: (b.originX + b.width / 2) / c.width, y: (b.originY + b.height / 2) / c.height };
  }
  return mejor;
}

export function liberarCaras() {
  det?.close();
  det = null;
}
