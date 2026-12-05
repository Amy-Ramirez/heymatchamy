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

// Rasgos para escribir las descripciones solas: dentro de cada grupo gana una opción.
export const RASGOS = {
  temp: {
    helado: ['an iced drink with ice cubes in a clear glass', 'a cold iced latte with ice'],
    caliente: ['a hot latte in a ceramic cup', 'a steaming hot drink in a mug'],
  },
  tipo: {
    latte: ['a green matcha latte with milk', 'a layered matcha latte, green on top of white milk'],
    solo: ['a bowl of whisked green matcha tea with fine foam', 'traditional japanese matcha tea in a chawan bowl'],
    fresa: ['a strawberry matcha latte with a pink strawberry layer', 'a pink and green layered drink with strawberries'],
    crema: ['a matcha drink topped with whipped cream or cold foam', 'a green drink with a thick white foam topping'],
    frappe: ['a blended iced matcha frappe with whipped cream', 'a green smoothie frappe in a tall cup'],
    tonica: ['a sparkling matcha tonic with lemon', 'a clear sparkling drink with green matcha on top'],
    coco: ['a matcha latte with coconut', 'a matcha drink served in a coconut'],
  },
  color: {
    intenso: ['a vivid bright green matcha drink', 'a deep emerald green matcha'],
    clarito: ['a pale light green matcha latte', 'a pastel mint green drink'],
    amarillento: ['a yellowish olive green matcha drink', 'a dull khaki green tea'],
    beige: ['a beige milky drink with very little green', 'a light brown milky latte'],
  },
  arte: {
    si: ['latte art heart drawn in milk foam', 'a latte with a leaf pattern in the foam'],
    no: ['a plain drink without latte art', 'a drink with a straw'],
  },
  vaso: {
    cristal: ['a drink in a clear glass', 'a transparent glass cup'],
    ceramica: ['a drink in a handmade ceramic cup', 'a drink in a ceramic bowl'],
    llevar: ['a takeaway plastic cup with a lid and straw', 'a paper takeaway coffee cup'],
  },
  prep: {
    batidor: ['a bamboo whisk whisking matcha in a bowl', 'whisking green tea powder with a chasen'],
    bascula: ['weighing matcha powder on a digital scale', 'a barista using a kitchen scale'],
    vertido: ['pouring green matcha over milk and ice', 'pouring a drink into a glass'],
    maquina: ['a barista steaming milk with an espresso machine', 'an espresso machine at a coffee bar'],
  },
  comida: {
    croissant: ['a croissant on a plate', 'flaky croissants'],
    tarta: ['a slice of cake on a plate', 'a cheesecake slice'],
    galleta: ['a big cookie on a plate', 'chocolate chip cookies'],
    tostada: ['avocado toast on a plate', 'a toast with toppings on a plate'],
    tortitas: ['a stack of pancakes with syrup', 'fluffy japanese souffle pancakes'],
    japones: ['japanese sweets mochi or dorayaki', 'mochi on a plate'],
    bowl: ['an acai bowl or yogurt bowl with fruit', 'a healthy brunch bowl'],
    bollo: ['a cinnamon roll or pastry on a plate', 'a donut on a plate'],
    sandwich: ['a sandwich on a plate', 'a bagel sandwich'],
  },
  local: {
    minimalista: ['a minimalist cafe interior with white walls and light wood', 'a clean minimal scandinavian cafe'],
    plantas: ['a cozy cafe full of green plants', 'a cafe decorated with many plants'],
    japones: ['a japanese style cafe interior', 'a cafe with japanese decoration and wood'],
    acogedor: ['a cozy warm cafe with soft lighting', 'a small cozy coffee shop'],
    industrial: ['an industrial cafe with concrete walls and metal', 'a loft style cafe with exposed brick'],
    luminoso: ['a bright cafe with big windows and natural light', 'a sunny cafe with large windows'],
    galeria: ['an art gallery with paintings on white walls', 'a cafe inside an art gallery'],
    rosa: ['a pastel pink aesthetic cafe', 'a cute pastel colored cafe'],
  },
  fuera: {
    terraza: ['an outdoor cafe terrace with tables on the sidewalk', 'people sitting at tables outside a cafe'],
    fachada: ['a cafe storefront facade from the street', 'a shop entrance with a sign'],
  },
};

const tok = await AutoTokenizer.from_pretrained(MODEL);
const model = await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: 'fp32' });
async function embeber(list) {
  const inputs = tok(list, { padding: true, truncation: true });
  const { text_embeds } = await model(inputs);
  const d = text_embeds.dims[1];
  const data = text_embeds.data;
  return list.map((_, i) => {
    const v = Array.from(data.slice(i * d, (i + 1) * d));
    const n = Math.hypot(...v);
    return v.map((x) => +(x / n).toFixed(4));
  });
}

// Las categorías solo se regeneran con --categorias (cambian un poco según la versión de la librería
// y el montaje está afinado con las actuales). Los rasgos se regeneran siempre.
const out = {};
if (process.argv.includes('--categorias')) {
  for (const [cat, list] of Object.entries(PROMPTS)) out[cat] = await embeber(list);
  writeFileSync('src/lib/clip-text.json', JSON.stringify(out));
}
const rasgos = {};
for (const [g, ops] of Object.entries(RASGOS)) {
  rasgos[g] = {};
  for (const [o, list] of Object.entries(ops)) rasgos[g][o] = await embeber(list);
}
writeFileSync('src/lib/clip-rasgos.json', JSON.stringify(rasgos));
console.log('ok', Object.keys(out).length, 'categorías regeneradas,', Object.keys(rasgos).length, 'grupos de rasgos');
