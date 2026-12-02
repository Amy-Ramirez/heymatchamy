// Precalcula los embeddings de texto de CLIP para las categorías de planos.
// Así el móvil solo descarga el modelo de visión.
import { AutoTokenizer, CLIPTextModelWithProjection } from '@huggingface/transformers';
import { writeFileSync } from 'node:fs';

const MODEL = 'Xenova/clip-vit-base-patch32';
export const PROMPTS = {
  matcha: ['a close-up photo of an iced green matcha latte in a cup', 'a green matcha drink with a straw', 'a matcha latte in a glass on a table'],
  vertido: ['pouring green matcha into a glass of milk', 'a barista pouring a drink'],
  preparacion: ['a barista preparing matcha with a bamboo whisk', 'a barista weighing ingredients on a scale', 'hands making a drink behind a coffee bar'],
  fachada: ['the storefront facade of a cafe seen from the street', 'a shop sign on a building in the street', 'a sidewalk sign in front of a shop'],
  interior: ['the interior of a modern cafe', 'an empty art gallery room with white walls', 'a cafe counter with coffee machines'],
  carta: ['a printed menu with prices', 'a menu held in a hand'],
  comida: ['a plate of food or dessert on a table', 'pancakes or a cake on a plate'],
  persona: ['a young woman drinking a drink through a straw', 'a smiling woman looking at the camera', 'a selfie of a girl holding a drink', 'a person laughing'],
  arte: ['a painting hanging on a white wall', 'a sculpture or artwork in a gallery', 'a label next to an artwork with a price'],
  nada: ['a blurry photo', 'a photo of the floor', 'a dark blurry image', 'a blank white wall'],
};

const tok = await AutoTokenizer.from_pretrained(MODEL);
const model = await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: 'q8' });
const out = {};
for (const [cat, list] of Object.entries(PROMPTS)) {
  const inputs = tok(list, { padding: true, truncation: true });
  const { text_embeds } = await model(inputs);
  const d = text_embeds.dims[1];
  const data = text_embeds.data;
  out[cat] = list.map((_, i) => {
    const v = Array.from(data.slice(i * d, (i + 1) * d));
    const n = Math.hypot(...v);
    return v.map((x) => +(x / n).toFixed(5));
  });
}
writeFileSync('src/lib/clip-text.json', JSON.stringify(out));
console.log('ok', Object.keys(out).length, 'categorías');
