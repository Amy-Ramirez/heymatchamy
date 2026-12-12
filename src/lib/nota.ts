// La nota de voz de la cafetería: la cuentas como hablas («Estoy en…, me he pedido…, estaba…»)
// y la app rellena sola la cafetería, lo que pediste, los precios, tu opinión, tu consejo y tu nota.
// Todo se hace en el móvil: la nota no sale de aquí.
import type { Info } from '../types';
import { actualizarProyecto, cargarArchivo, cargarProyecto } from './db';
import { decodificar } from './audio';
import { transcribir } from './ai';
import { esperarFin, estaAnalizando } from './trabajo';
import { bandera } from './serie';

export type Entendido = { info: Partial<Info>; entendido: string[] };

// ------------------------------------------------------------------ números dichos con palabras
const UNIDADES: Record<string, number> = {
  cero: 0, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciséis: 16, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiuno: 21, veintidós: 22, veintidos: 22, veintitrés: 23, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiséis: 26, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
};
const DECENAS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };

/** «cuatro cincuenta» → «4 50», «ocho y medio» → «8,5», «cuarenta y cinco» → «45». */
function cifras(t: string): string {
  let s = t;
  // decenas compuestas: «cuarenta y cinco»
  s = s.replace(/\b(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s+y\s+(uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/gi,
    (_, d, u) => String(DECENAS[d.toLowerCase()] + (UNIDADES[u.toLowerCase()] ?? 1)));
  s = s.replace(/\b(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\b/gi, (d) => String(DECENAS[d.toLowerCase()]));
  s = s.replace(/\b([a-záéíóúñ]+)\b/gi, (w) => (UNIDADES[w.toLowerCase()] !== undefined ? String(UNIDADES[w.toLowerCase()]) : w));
  // «un/una» delante de euros o de otro número: «un euro cincuenta», «un 8 y medio» se queda como está
  s = s.replace(/\b(un|uno|una)\s+(euros?|libras?)\b/gi, '1 $2');
  // «8 y medio» / «8 coma 5» / «4 con 50»
  s = s.replace(/\b(\d{1,2})\s+y\s+medi[oa]\b/gi, '$1,5');
  s = s.replace(/\b(\d{1,2})\s+coma\s+(\d{1,2})\b/gi, '$1,$2');
  return s;
}

// ------------------------------------------------------------------ precios
const MONEDA = String.raw`(?:euros?|€|libras?|£|pounds?)`;
/** Un precio dicho de cualquier forma: «4,50», «4.50», «4 50 euros», «4 euros 50», «4 con 50», «£4.50», «5 euros». */
const PRECIO = new RegExp(
  String.raw`(?:£\s*)?\b(\d{1,2})(?:\s*${MONEDA})?(?:\s*(?:con|y|,|\.|-|')\s*|\s+)(\d{2})\b(?:\s*(?:${MONEDA}|céntimos))?` +
  String.raw`|(?:£\s*)\b(\d{1,2})\b` +
  String.raw`|\b(\d{1,2})(?:[.,](\d))?\s*${MONEDA}`,
  'gi',
);
function precioDe(m: RegExpExecArray): string {
  if (m[1]) return `${+m[1]},${m[2]}`;
  if (m[3]) return m[3];
  return m[5] ? `${+m[4]},${m[5]}0` : m[4];
}
/** El primer precio de un trozo de texto (y dónde está). */
function primerPrecio(t: string): { v: string; i: number; f: number } | null {
  PRECIO.lastIndex = 0;
  const m = PRECIO.exec(t);
  return m ? { v: precioDe(m), i: m.index, f: m.index + m[0].length } : null;
}

// ------------------------------------------------------------------ utilidades de texto
const limpiar = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,;:–-]+|[\s,;:–-]+$/g, '').trim();
const sinPunto = (s: string) => limpiar(s).replace(/[.!…]+$/, '');
const mayus = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const minus1 = (s: string) => (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sinArticulo = (s: string) => s.replace(/^(?:un|una|unos|unas|el|la|los|las|otro|otra)\s+/i, '');
const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const frases = (t: string) => t.split(/(?<=[.!?])\s+|\s*;\s*/).map((x) => x.trim()).filter(Boolean);

const ESPANA = /^(madrid|barcelona|valencia|sevilla|bilbao|malaga|zaragoza|granada|san sebastian|donostia|alicante|valladolid|salamanca|palma|cordoba|murcia|santander|oviedo|gijon|vigo|a coruna|la coruna|pamplona|toledo|segovia|cadiz)$/;
const esCiudad = (c: string) => !!bandera(c) || ESPANA.test(norm(c));

const BEBIDA = /matcha|latte|lat[eé]\b|\bt[eé]\b|caf[eé]|chai|hojicha|frap|batido|smoothie|tonic|zumo|limonada|cold brew|iced|bebida|cortado|capuchino|cappuccino|espresso|mocha/i;
const PEDIR = /(?:me\s+he\s+pedido|me\s+pedí|he\s+pedido|pedí|me\s+pido|nos\s+hemos\s+pedido|nos\s+pedimos|hemos\s+pedido|pedimos|me\s+he\s+tomado|me\s+tomé|he\s+tomado|tomé|me\s+he\s+cogido|me\s+cogí|he\s+cogido|cogí|he\s+probado|probé|voy\s+a\s+probar|me\s+voy\s+a\s+tomar|vamos\s+a\s+probar)\s+/i;
const SABOR = /buen|bon[ií]sim|ric[oa]|riqu[ií]sim|dulce|amarg|suave|cremos|intens|aguad|ins[ií]pid|sabor|sab[ií]a|normal|normalito|espectacular|incre[ií]ble|mal[oa]\b|flojo|fuerte|perfect|delicios|brutal|top|leche|empalagos|azúcar|azucar/i;
const SITIO = /\b(?:el\s+sitio|la\s+cafeter[ií]a|el\s+local|el\s+lugar|el\s+ambiente|la\s+decoraci[oó]n|la\s+terraza|el\s+espacio)\b/i;
const SITIO_ADJ = /mon[oa]s?\b|bonit|acogedor|pequeñ|grande|amplio|luminos|minimal|tranquil|cuqui|precios|plantas|terraza|ambiente|íntim|intim|ruidos|lleno|cola\b|portátil|portatil/i;
const CALIDAD = /calidad|ceremonial|se\s+nota|verde\s+(?:intenso|brillante|apagado)|grumos|polvo|de\s+verdad|origen|jap[oó]n|uji|batid[oa]\s+(?:al\s+momento|a\s+mano)|chasen/i;
const CONSEJO = /(?:mi\s+consejo(?:\s+es)?|el\s+consejo|consejo|os\s+recomiendo|te\s+recomiendo|recomiendo|mi\s+recomendaci[oó]n(?:\s+es)?|recomendaci[oó]n)\s*:?\s*(?:que\s+)?/i;
const IMPERATIVO = /^(?:p[ií]delo|p[ií]dela|pedidlo|pedidla|pide|pedid|id|ve|venid|ven|probad|prueba|no\s+os\s+perd[aá]is|no\s+te\s+pierdas|reservad|reserva)\b/i;

/** Lo que el transcriptor suele oír mal al hablar de matcha. */
export function arreglarTexto(t: string): string {
  return t
    .replace(/\bm[ae]t?ch?a\s*-?\s*lat(?:t)?e\b/gi, 'matcha latte')
    .replace(/\bmatchada\b/gi, 'matcha de')
    .replace(/\b(m[ae]t?chas?|m[ae]tch|matchal)\b/gi, (m) => (m[0] === 'M' ? 'M' : 'm') + 'atcha' + (/s$/i.test(m) ? 's' : ''))
    .replace(/\b(matcha|iced|chai|hojicha)\s+late\b/gi, '$1 latte')
    .replace(/\bice\s+matcha\b/gi, 'iced matcha')
    .replace(/\bp[ií]de\s+lo\b/gi, 'pídelo').replace(/\bp[ií]de\s+la\b/gi, 'pídela').replace(/\bpedid\s+lo\b/gi, 'pedidlo');
}

/**
 * Entiende lo que dices en la nota y lo pasa a los campos del vídeo.
 * casa: tu ciudad de siempre (si dices otra, se apunta como ciudad del vídeo).
 */
export function entenderNota(texto: string, casa = 'Madrid'): Entendido {
  const info: Partial<Info> = {};
  const entendido: string[] = [];
  let t = cifras(' ' + arreglarTexto(texto).replace(/\s+/g, ' ').trim() + ' ');
  const usadas = new Set<string>(); // frases ya usadas para la opinión

  // --- tu nota: «le doy un 8,5», «un 9 sobre 10», «mi nota es un 8»
  const mNota = /(?:le\s+(?:doy|pongo|dar[ií]a|pondr[ií]a|damos|ponemos)|(?:mi\s+)?nota(?:\s+(?:es|final|de))?|lo\s+punt[uú]o\s+con|puntuaci[oó]n)\s*[:,]?\s*(?:es\s+)?(?:un|una|de\s+un)?\s*(\d{1,2}(?:[.,]\d)?)(?:\s*(?:sobre|de)\s*10)?/i.exec(t)
    ?? /\b(\d{1,2}(?:[.,]\d)?)\s*(?:sobre|de|\/)\s*10\b/i.exec(t);
  if (mNota) {
    const n = +mNota[1].replace(',', '.');
    if (n > 0 && n <= 10) {
      info.nota = `${String(n).replace('.', ',')}/10`;
      entendido.push(`nota ${info.nota}`);
      t = t.slice(0, mNota.index) + ' '.repeat(mNota[0].length) + t.slice(mNota.index + mNota[0].length);
    }
  }

  // --- la ciudad (solo si dices una ciudad: «estoy en Londres», «aquí en Madrid»)
  for (const m of t.matchAll(/\ben\s+([A-ZÁÉÍÓÚ][\wáéíóúñ]+(?:\s+(?:de\s+)?[A-ZÁÉÍÓÚ][\wáéíóúñ]+)?)/g)) {
    const c = m[1];
    if (!esCiudad(c)) continue;
    info.ciudad = norm(c) === norm(casa) ? '' : c;
    if (info.ciudad) entendido.push(`ciudad ${c}`);
    break;
  }

  // --- la cafetería: «estoy en Jade», «hemos venido a…», «se llama…»
  const reLugar = /(?:estoy\s+en|estamos\s+en|hemos\s+venido\s+a|he\s+venido\s+a|vengo\s+a|venimos\s+a|hemos\s+ido\s+a|he\s+ido\s+a|fuimos\s+a|fui\s+a|(?:la\s+cafeter[ií]a|el\s+sitio|el\s+caf[eé])\s+se\s+llama|que\s+se\s+llama|se\s+llama|os\s+traigo\s+a|hoy\s+toca)\s+(?:la\s+cafeter[ií]a\s+|el\s+caf[eé]\s+|a\s+)?([^,.;!?]+)/gi;
  for (const m of t.matchAll(reLugar)) {
    let nombre = m[1].split(/\s(?:en|que|una|un|y|donde|para|con|cerca|al\s+lado|junto)\s/i)[0];
    nombre = sinPunto(nombre).split(/\s+/).slice(0, 4).join(' ');
    if (!nombre || esCiudad(nombre) || /^(?:una?|la|el|mi|esta|este)\b/i.test(nombre) || nombre.length < 2) continue;
    info.lugar = mayus(nombre);
    entendido.push('cafetería');
    // «…una cafetería bastante mona e íntima»
    const resto = t.slice(m.index! + m[0].length - m[1].length + nombre.length);
    const mc = /^\s*,?\s*(?:que\s+es\s+)?una\s+cafeter[ií]a\s+([^,.;!?]+)/i.exec(resto);
    if (mc && !/\bque\s+se\s+llama\b/i.test(mc[1])) { info.sitio = sinPunto(mc[1]); entendido.push('cómo es el sitio'); }
    break;
  }
  // «…en Londres, en Matcha House»: un nombre con mayúsculas detrás de «en» que no es una ciudad ni una calle
  if (!info.lugar) {
    for (const m of t.matchAll(/\ben\s+([A-ZÁÉÍÓÚ][\wáéíóúñ'&]*(?:\s+(?:de\s+|&\s+)?[A-ZÁÉÍÓÚ&][\wáéíóúñ'&]*){0,3})/g)) {
      const c = m[1];
      if (esCiudad(c) || /^(?:Calle|Avenida|Plaza|Paseo|C\/)/i.test(c)) continue;
      info.lugar = c; entendido.push('cafetería'); break;
    }
  }

  // --- la dirección: «en la calle Fuencarral 20», «20 Old Street»
  const mDir = /\b(calle|c\/|avenida|avda\.?|plaza|paseo|ronda|traves[ií]a|glorieta|carrera)\s+((?:de\s+(?:la\s+|los\s+|las\s+)?)?[^,.;]+?)(?:,?\s*(?:n[uú]mero|n[º°]\.?)?\s*(\d{1,4}))?(?=\s*[,.;]|\s(?:y|que|en|donde|una|un|es|está)\s|\s*$)/i.exec(t)
    ?? /\b(\d{1,4})\s+((?:[A-Z][\w']+\s+){1,3})(Street|St|Road|Rd|Lane|Square|Avenue|Place|Row|Yard|Market)\b/.exec(t);
  if (mDir) {
    const zona = /^\d/.test(mDir[1]) ? `${mDir[1]} ${mDir[2].trim()} ${mDir[3]}` : `${mayus(mDir[1].toLowerCase())} ${mDir[2].trim()}${mDir[3] ? ' ' + mDir[3] : ''}`;
    info.zona = limpiar(zona);
    entendido.push('dirección');
  }

  // --- lo que pediste y los precios
  const asignados: { v: string; i: number }[] = [];
  const mPed = PEDIR.exec(t);
  const items: { nombre: string; precio?: string }[] = [];
  if (mPed) {
    const ini = mPed.index + mPed[0].length;
    const finRel = t.slice(ini).search(/[.!?;](?!\d)/);
    const clausula = t.slice(ini, finRel < 0 ? undefined : ini + finRel);
    const trozos = clausula.split(/\s*,?\s+(?:y\s+(?:también\s+)?(?:para\s+(?:compartir|comer|picar)\s+)?(?=(?:un|una|unos|unas|el|la|los|las|otro|otra)\s)|y\s+para\s+(?:compartir|comer|picar)\s+|y\s+de\s+(?:comer|picar)\s+|para\s+(?:compartir|comer|picar)\s+|con\s+(?=(?:un|una|unos|unas)\s))/i);
    let cursor = ini;
    for (const tr of trozos) {
      const base = t.indexOf(tr, cursor);
      if (base >= 0) cursor = base + tr.length;
      const p = primerPrecio(tr);
      let nombre = p ? tr.slice(0, p.i) : tr;
      // «… que costaba», «… por», «… de», «… a»
      nombre = nombre.split(/\s(?:que|por|a|de\s+(?=\d)|,)\s|\s(?:que\s+(?:me\s+)?(?:costaba|cuesta|costó|ha\s+costado|valía|vale))\b/i)[0];
      nombre = sinArticulo(sinPunto(nombre.replace(/\s(?:que|por|a|de)\s*$/i, '')));
      if (!nombre || nombre.length < 2) continue;
      items.push({ nombre, precio: p?.v });
      if (p) asignados.push({ v: p.v, i: (base >= 0 ? base : ini) + p.i });
    }
  }
  const iBeb = Math.max(0, items.findIndex((x) => BEBIDA.test(x.nombre)));
  const beb = items[iBeb];
  const com = items.find((_, k) => k !== iBeb);
  if (beb) { info.bebida = mayus(beb.nombre); entendido.push('bebida'); if (beb.precio) info.precio = beb.precio; }
  if (com) { info.comida = mayus(com.nombre); entendido.push('comida'); if (com.precio) info.precioComida = com.precio; }

  // precios dichos aparte: «el matcha me costó 4,50», «la tarta 5 euros»
  if ((beb && !info.precio) || (com && !info.precioComida) || !beb) {
    const usados = new Set(asignados.map((a) => a.i));
    PRECIO.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = PRECIO.exec(t))) {
      if (usados.has(m.index)) continue;
      // «menos de 5 euros», «más de 6»: es una comparación, no lo que costó
      if (/(?:menos|m[aá]s|por\s+debajo|por\s+encima)\s+de\s*$|(?:unos|casi|hasta)\s*$/i.test(t.slice(Math.max(0, m.index - 20), m.index))) continue;
      // de qué hablabas justo antes del precio (en la misma frase)
      const previo = t.slice(0, m.index);
      const corte = Math.max(previo.search(/[.!?][^.!?]*$/), ...[...usados].filter((x) => x < m!.index));
      const antes = norm(previo.slice(Math.max(0, corte)));
      const ultima = (re: RegExp) => { let k = -1; for (const x of antes.matchAll(re)) k = x.index!; return k; };
      const kCom = com ? ultima(new RegExp(escapar(norm(com.nombre).split(' ')[0]) + '|la comida|para comer|de comer', 'g')) : -1;
      const kBeb = ultima(new RegExp((beb ? escapar(norm(beb.nombre).split(' ')[0]) + '|' : '') + 'matcha|latte|bebida', 'g'));
      const deComida = kCom > kBeb;
      if (deComida && com && !info.precioComida) info.precioComida = precioDe(m);
      else if (!info.precio) info.precio = precioDe(m);
      else if (com && !info.precioComida) info.precioComida = precioDe(m);
    }
  }
  if (info.precio) entendido.push(`precio ${info.precio}`);
  if (info.precioComida) entendido.push(`precio de la comida ${info.precioComida}`);

  // --- tu opinión, frase a frase
  const fs = frases(t);
  // consejo
  for (const f of fs) {
    const m = CONSEJO.exec(f);
    const txt = m ? f.slice(m.index + m[0].length) : IMPERATIVO.test(f) ? f : '';
    if (txt && sinPunto(txt).length > 3) { info.consejo = minus1(sinPunto(txt)); usadas.add(f); entendido.push('tu consejo'); break; }
  }
  // ¿se nota buen matcha?
  for (const f of fs) {
    if (usadas.has(f) || !CALIDAD.test(f)) continue;
    info.calidad = mayus(sinPunto(f.replace(/^(?:y|pero|aunque|bueno|vale|pues)\s*,?\s+/i, ''))) + '.';
    usadas.add(f); entendido.push('la calidad'); break;
  }
  // ¿está bueno?  «…que me pareció que estaba bastante bueno, aunque un poco amargo»
  const reBueno = /(?:me\s+(?:ha\s+)?parecido\s+que\s+estaba|me\s+pareci[oó]\s+que\s+estaba|me\s+(?:ha\s+)?parecido|me\s+pareci[oó]|estaba|est[aá]|sab[ií]a|sabe|era|es|lo\s+(?:he\s+)?encontr[eé]|lo\s+he\s+encontrado)\s+(.+)$/i;
  for (const f of fs) {
    if (usadas.has(f) || SITIO.test(f) || CALIDAD.test(f) && !/\b(?:estaba|sab[ií]a)\b/i.test(f)) continue;
    if (!SABOR.test(f) || !(BEBIDA.test(f) || /\b(?:estaba|sab[ií]a|sabe)\b/i.test(f))) continue;
    const m = reBueno.exec(f);
    if (!m) continue;
    let txt = sinPunto(m[1]).replace(/^que\s+estaba\s+/i, '');
    if (!SABOR.test(txt)) continue;
    txt = txt.split(/\s*[,]?\s+(?:y\s+)?(?:el\s+sitio|la\s+cafeter[ií]a|el\s+local|mi\s+nota|le\s+doy)\b/i)[0];
    info.bueno = minus1(txt);
    usadas.add(f); entendido.push('qué te pareció'); break;
  }
  // cómo es el sitio
  if (!info.sitio) {
    for (const f of fs) {
      if (usadas.has(f) || !(SITIO.test(f) && SITIO_ADJ.test(f))) continue;
      const m = /(?:es|est[aá]|era|tiene)\s+(.+)$/i.exec(f.slice(f.search(SITIO)));
      if (!m) continue;
      info.sitio = minus1(sinPunto(m[1]));
      usadas.add(f); entendido.push('cómo es el sitio'); break;
    }
  }
  return { info, entendido };
}
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ------------------------------------------------------------------ escuchar la nota guardada
const enCurso = new Map<string, Promise<(Entendido & { texto: string }) | null>>();

/**
 * Escucha la nota de voz guardada del vídeo (`${pid}/nota`) y rellena sus datos.
 * Espera a que acaben de prepararse los vídeos (en el iPhone no caben los dos «cerebros» a la vez).
 */
export function procesarNota(pid: string, casa: string, prog?: (m: string) => void): Promise<(Entendido & { texto: string }) | null> {
  const ya = enCurso.get(pid);
  if (ya) return ya;
  const pr = (async () => {
    const p0 = await cargarProyecto(pid);
    if (!p0?.notaVoz || p0.notaVoz.estado === 'hecha') return null;
    if (estaAnalizando(pid)) { prog?.('Tu nota está guardada. La escucho en cuanto termine de preparar los vídeos…'); await esperarFin(pid); }
    const blob = await cargarArchivo(`${pid}/nota`);
    if (!blob) return null;
    try {
      prog?.('Escuchando tu nota…');
      const buf = await decodificar(blob);
      const oc = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000);
      const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start();
      const mono = (await oc.startRendering()).getChannelData(0);
      const ws = await transcribir(mono, prog);
      const texto = arreglarTexto(ws.map((w) => w.w).join(' ').replace(/\s+([,.!?])/g, '$1'));
      const r = entenderNota(texto, casa);
      await actualizarProyecto(pid, (q) => {
        Object.assign(q.info, r.info);
        q.notaVoz = { estado: 'hecha', texto, entendido: r.entendido };
      });
      return { ...r, texto };
    } catch (e) {
      await actualizarProyecto(pid, (q) => { q.notaVoz = { estado: 'error', error: (e as Error).message }; });
      throw e;
    }
  })().finally(() => enCurso.delete(pid));
  enCurso.set(pid, pr);
  return pr;
}
