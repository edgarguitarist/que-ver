// La noticia de cada anuncio, en español. Se busca en el RSS de Google Noticias y solo pasa lo que habla de eso mismo.
import { normal } from '../public/nucleo.js'

// Medios en español que cubren anime y cine. Lista cerrada: en la búsqueda aparecen también webs de relleno y traducciones automáticas.
const MEDIOS = ['crunchyroll.com', 'ramenparados.com', 'somoskudasai.com', 'espinof.com', 'elcomercio.pe', '3djuegos.com', 'vidaextra.com', 'vandal.elespanol.com', 'hobbyconsolas.com',
  'areajugones.sport.es', 'universo-nintendo.com.mx', 'as.com', 'sensacine.com', 'ign.com', 'xataka.com', 'infobae.com', 'depor.com', 'milenio.com', 'cinepremiere.com.mx', 'fotogramas.es', 'ecartelera.com', 'elpais.com', 'marca.com']
const llano = (s) => normal(s).replace(/ou/g, 'o').replace(/[^a-z0-9]+/g, ' ').trim()
const ORDINAL = { primera: 1, segunda: 2, tercera: 3, cuarta: 4, quinta: 5, sexta: 6, septima: 7, octava: 8, novena: 9 }

/** Número de temporada que dice un texto: «2nd Season», «Season 3», «temporada 6», «quinta temporada». */
export function temporadaDe(texto) {
  const t = llano(texto), m = t.match(/(\d{1,2})(?:st|nd|rd|th) season|season (\d{1,2})\b|temporada (\d{1,2})\b|\b(\d{1,2})(?:a|ª)? temporada/)
  if (m) return +(m[1] ?? m[2] ?? m[3] ?? m[4])
  const o = Object.keys(ORDINAL).find((k) => new RegExp(`\\b${k}( y final)? temporada`).test(t))
  return o ? ORDINAL[o] : null
}
/** El nombre de la obra sin lo que solo indica la entrega: así «X 2nd Season» y «X: Subtítulo» también dan «X». */
export function nombresBase(nombres) {
  const r = new Set()
  for (const n of nombres) {
    const corto = String(n).replace(/\b(the )?(\d+(st|nd|rd|th)|final) season\b.*|\b(season|part|cour|temporada|parte) ?\d+.*|\((tv|zoku-hen)\)|\bmovie\b.*/gi, ' ')
    for (const x of [corto, corto.split(/:\s/)[0]]) { const l = llano(x).replace(/ \d$/, ''); if (l.length >= 5 && /[a-z]{3}/.test(l)) r.add(l) }
  }
  return [...r]
}
const ANUNCIO = /\b(anunci\w*|confirm\w*|tendra\w*|renov\w*|aprobad\w*|secuela|continuacion|luz verde|en camino|sera adaptad\w*|adaptacion|produccion|sumara|habra)\b/
const DUDOSO = /\b(filtracion|filtrad[oa]|rumor\w*|podria\w*|teoria|chasco|no (estaba|habra|tendra|hay))\b/
const ESPANOL = /\b(temporada|pelicula|revela\w*|estren\w*|llegara|nuev[oa]s?|el|la|los|las|de|del|su|sus|una?|con|para|que|en|y|tendra|sera|anuncia\w*|confirma\w*)\b/

/**
 * lista: [{ titulo, medio, dominio, url, en }]. obra: { nombres, propias, numero, pelicula, primera, desde }.
 * Devuelve hasta tres: primero la del anuncio y luego las más recientes, de medios distintos.
 */
export function elegirNoticias(lista, { nombres, propias = [], numero = null, pelicula = false, primera = false, desde = 0 }) {
  const buenas = lista.filter((n) => {
    const t = ` ${llano(n.titulo)} `, num = temporadaDe(n.titulo)
    if (n.en < desde || !MEDIOS.some((m) => n.dominio === m || n.dominio.endsWith(`.${m}`)) || !ESPANOL.test(t)) return false
    if (!nombres.some((x) => t.includes(` ${x} `))) return false
    if (DUDOSO.test(t) || /¿\s*(habr|tendr|cu[aá]ndo|qu[eé]|se )/i.test(n.titulo)) return false
    const propia = propias.some((p) => t.includes(` ${p} `)), cine = /\b(pelicula|film|cines)\b/.test(t)
    if (num && num !== numero) return false
    if (pelicula) return cine
    if (cine && !num) return false
    return num === numero && num ? true : (propia || primera || /\b(secuela|continuacion|temporada)\b/.test(t)) && ANUNCIO.test(t)
  }).sort((a, b) => a.en - b.en)
  if (!buenas.length) return []
  // De una obra puede haber varias películas: vale el anuncio de la última tanda, no el de la primera.
  const pelis = pelicula ? buenas.filter((n) => /\banunci/.test(llano(n.titulo))) : [], corte = (pelis.at(-1)?.en ?? 0) - 365 * 864e5
  const anuncio = pelis.find((n) => n.en >= corte) ?? buenas.find((n) => ANUNCIO.test(llano(n.titulo)))
  const salida = anuncio ? [{ ...anuncio, anuncio: true }] : []
  for (const n of buenas.slice().reverse()) if (salida.length < 3 && n.en >= (anuncio?.en ?? 0) && !salida.some((s) => s.dominio === n.dominio)) salida.push(n)
  return salida
}

const texto = (s) => (s ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()
export async function buscarNoticias(q) {
  const r = await fetch(`https://news.google.com/rss/search?hl=es-419&gl=US&ceid=US:es-419&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw Object.assign(new Error(`Google Noticias respondió ${r.status}`), { status: r.status })
  return (await r.text()).split('<item>').slice(1).map((x) => {
    const de = (k) => texto(x.match(new RegExp(`<${k}[^>]*>([\\s\\S]*?)</${k}>`))?.[1]), medio = de('source')
    return { titulo: de('title').replace(new RegExp(` - ${medio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), ''), medio, dominio: x.match(/<source url="https?:\/\/(?:www\.)?([^"/]+)/)?.[1] ?? '', url: de('link'), en: Date.parse(de('pubDate')) || 0 }
  }).filter((n) => n.titulo && n.url.startsWith('https://news.google.com/'))
}
