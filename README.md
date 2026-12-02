# heymatchamy · app

Editor de vídeos para @heymatchamy. Subes los clips de una cafetería, sin ordenar, y la app:

1. **Los analiza en el móvil** (nada se sube a internet). Mira qué sale en cada uno: matcha, vertido, preparación, fachada, carta, arte, tu cara. También mira si hay risas o charla, la nitidez y el movimiento.
2. **Monta un vídeo de 20–30 s** con el formato de los vídeos de cafeterías que funcionan:
   - gancho en el primer segundo;
   - dónde está;
   - ambiente;
   - preparación (a cámara lenta);
   - sorbo;
   - ficha de color, textura y sabor;
   - veredicto;
   - **tomas falsas**: pitido, blanco y negro y el audio original.
3. **Graba tu voz** mientras ves el vídeo. Después la transcribe (Whisper), ajusta los cortes a lo que dices y pone **subtítulos palabra a palabra**.
4. **Exporta un MP4 1080×1920** sin marca de agua. Desde ahí puedes guardarlo en Fotos o compartirlo directamente a TikTok o Instagram. También saca la portada y el texto de la publicación con hashtags.

Todo se puede retocar: cada plano, los textos, los subtítulos y qué toma falsa sale.

## Instalarla en el iPhone

1. Abre **https://amy-ramirez.github.io/heymatchamy/** en **Safari**.
2. Toca **Compartir** (el cuadrado con la flecha) → **Añadir a pantalla de inicio**.
3. Ábrela desde el icono 🍵. La primera vez que analices vídeos se descarga la IA (unos 300 MB). Hazlo con wifi; después funciona sin conexión.

Se actualiza sola: cada vez que la abres con internet carga la última versión.

Tus vídeos y proyectos se guardan **solo en el móvil**, dentro de la app. Si borras la app de la pantalla de inicio o los datos de Safari, se pierden. Guarda el MP4 final en Fotos.

## Para desarrollar (ordenador)

```
npm install
npm run dev        # http://localhost:5173
npm run build      # genera dist/
```

En `npm run dev` aparece un botón para cargar los clips de prueba de Jade desde `../brutos/2026-11-jade/`. Ese botón no existe en la versión publicada.

Al subir cambios a `main`, GitHub Actions publica la app en GitHub Pages (`.github/workflows/pages.yml`).

Piezas principales:
- `src/lib/analyze.ts`: análisis de clips (CLIP, detector de caras, detector de risas).
- `src/lib/autoedit.ts`: la plantilla del montaje y la elección de planos y de tomas falsas.
- `src/lib/render.ts`: dibujo de cada fotograma (zoom, textos, subtítulos), igual en la vista previa y en el MP4.
- `src/lib/guion.ts`: guion y sincronización de la voz.
- `src/lib/audio.ts`: mezcla de sonido (voz, sonido original y pitido).
- `src/lib/export.ts`: creación del MP4.
- `scripts/embeddings.mjs`: vuelve a generar `src/lib/clip-text.json` si cambias las categorías.
