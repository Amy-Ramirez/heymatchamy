# heymatchamy · app

Editor de vídeos para @heymatchamy. Subes los clips de una cafetería, sin ordenar, y la app:

1. **Los analiza en el móvil en cuanto los eliges**, mientras rellenas lo demás. Mira qué sale en cada uno (matcha, vertido, preparación, fachada, carta, comida, local, tu cara) y cómo es: tipo de matcha, si es con hielo, color, comida, estilo del local… El progreso se guarda vídeo a vídeo: si iOS cierra la app, al volver sigue donde lo dejó.
2. **Escribe sola la ficha** (qué pediste, color, textura, sabor, comida, lo que destacarías, el gancho) a partir de lo que se ve. Lo que cambias tú se respeta. El nombre de la cafetería y el precio los escribes tú.
3. **La parte graciosa la eliges tú**: subes el vídeo (o tocas uno de los que ya subiste) y recortas los segundos. Va al final, tras el pitido, en blanco y negro y con el sonido real.
4. **Monta un vídeo de 20–30 s** con el formato de los vídeos de cafeterías que funcionan (ver `ESTILO.md`): gancho en el primer segundo, dónde está con el precio, ambiente, preparación con su sonido, sorbo, ficha, comida (máx. 3 s), veredicto con «Guárdalo» y la parte graciosa.
5. **Música de fondo sin copyright**, compuesta por la app (lo-fi, bossa o chill), bajita y que baja más cuando hablas. También puedes subir la tuya.
6. **Graba tu voz** leyendo el guion. La transcribe (Whisper), ajusta los cortes a lo que dices y pone **subtítulos palabra a palabra**.
7. **Exporta un MP4 1080×1920** y lo **publica en TikTok o Instagram**: copia el texto con los hashtags de cada red y abre el menú de compartir del iPhone. Solo tienes que pegar el texto y darle a publicar.

Todo se puede retocar: cada plano, añadir o quitar vídeos, los textos, los subtítulos, la parte graciosa y la música.

## Instalarla en el iPhone

1. Abre **https://amy-ramirez.github.io/heymatchamy/** en **Safari**.
2. Toca **Compartir** (el cuadrado con la flecha) → **Añadir a pantalla de inicio**.
3. Ábrela desde el icono 🍵. La primera vez que analices vídeos se descarga la IA (unos 150 MB, y otros 150 MB la primera vez que grabes la voz). Hazlo con wifi; después funciona sin conexión.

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
- `src/lib/trabajo.ts`: análisis en segundo plano, que se guarda vídeo a vídeo y se puede reanudar.
- `src/lib/analyze.ts`: análisis de cada clip (CLIP con categorías y rasgos, detector de caras, volumen). Lee solo los fotogramas clave, que es mucho más rápido.
- `src/lib/sugerencias.ts`: escribe la ficha y las ideas de gancho a partir de los rasgos.
- `src/lib/musica.ts`: genera la música de fondo.
- `src/lib/autoedit.ts`: la plantilla del montaje y la elección de planos y de tomas falsas.
- `src/lib/render.ts`: dibujo de cada fotograma (zoom, textos, subtítulos), igual en la vista previa y en el MP4.
- `src/lib/guion.ts`: guion y sincronización de la voz.
- `src/lib/audio.ts`: mezcla de sonido (voz, sonido original y pitido).
- `src/lib/export.ts`: creación del MP4.
- `scripts/embeddings.mjs`: vuelve a generar `src/lib/clip-rasgos.json` (rasgos) y, con `--categorias`, `src/lib/clip-text.json`.
