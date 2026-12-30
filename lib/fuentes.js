// Fuentes públicas sin clave: AniList y Kitsu (anime); sugerencias de IMDb y Cinemeta (películas y series).
import { etiquetaEstreno, normal, parecido } from '../public/nucleo.js'

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const pedir = async (url, op = {}) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), ...op })
  if (!r.ok) throw Object.assign(new Error(`${new URL(url).host} respondió ${r.status}`), { status: r.status, res: r })
  return r.json()
}

// ---------- AniList ----------
// Límite: 30 peticiones/min. Todas pasan en fila y respetan el retry-after.
let turno = Promise.resolve()
export function anilist(query, variables = {}) {
  const tarea = turno.then(async () => {
    for (let i = 0; i < 6; i++) {
      try {
        const j = await pedir('https://graphql.anilist.co', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }),
        })
        return j.data
      } catch (e) {
        if (e.status === 429) await espera((Number(e.res.headers.get('retry-after')) || 30) * 1000 + 500)
        else if (e.status >= 400 && e.status < 500) throw e
        else await espera(2000 * (i + 1))
      }
    }
    throw new Error('AniList no responde')
  })
  turno = tarea.catch(() => {}).then(() => espera(700))
  return tarea
}

const CAMPOS = `id title{romaji english native} synonyms format status episodes duration season seasonYear isAdult
  startDate{year month day} nextAiringEpisode{episode airingAt} coverImage{extraLarge large} bannerImage description(asHtml:false)
  genres tags{name rank isMediaSpoiler} averageScore popularity trailer{id site} streamingEpisodes{thumbnail} externalLinks{site url type} studios(isMain:true){nodes{name}}
  relations{edges{relationType node{id type format}}}`
const RECOS = 'recommendations(perPage:8,sort:RATING_DESC){nodes{rating mediaRecommendation{id}}}'

const GENERO = {
  Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama', Ecchi: 'Ecchi', Fantasy: 'Fantasía', Horror: 'Terror',
  'Mahou Shoujo': 'Chicas mágicas', Mecha: 'Mecha', Music: 'Música', Mystery: 'Misterio', Psychological: 'Psicológico', Romance: 'Romance',
  'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Vida cotidiana', Sports: 'Deportes', Sport: 'Deportes', Supernatural: 'Sobrenatural',
  Thriller: 'Suspenso', Hentai: '+18', Animation: 'Animación', Biography: 'Biografía', Crime: 'Crimen', Documentary: 'Documental',
  Family: 'Familiar', History: 'Historia', War: 'Guerra', Western: 'Western', Musical: 'Musical', 'Film-Noir': 'Cine negro',
}
const TEMA = {
  // Solo las que ayudan a elegir: lo que no está aquí se ignora.
  Isekai: 'Isekai', School: 'Escolar', 'Time Skip': 'Salto temporal', 'Female Harem': 'Harem', 'Female Protagonist': 'Protagonista femenina',
  Magic: 'Magia', Gore: 'Gore', Parody: 'Parodia', Historical: 'Histórico', Military: 'Militar', 'Super Power': 'Superpoderes',
  Swordplay: 'Espadas', Demons: 'Demonios', Vampire: 'Vampiros', Cyberpunk: 'Cyberpunk', Space: 'Espacio', Reincarnation: 'Reencarnación',
  'Coming of Age': 'Madurar', Tragedy: 'Tragedia', 'Love Triangle': 'Triángulo amoroso', Tsundere: 'Tsundere', 'Video Games': 'Videojuegos',
  'Time Manipulation': 'Viajes en el tiempo', Survival: 'Supervivencia', Revenge: 'Venganza', Food: 'Comida', Gyaru: 'Gyaru', Work: 'Trabajo',
  'Primarily Adult Cast': 'Personajes adultos', 'Martial Arts': 'Artes marciales', Gods: 'Dioses', Seinen: 'Seinen', Shounen: 'Shounen', Shoujo: 'Shoujo', Josei: 'Josei',
}
const aGenero = (g) => GENERO[g] ?? g
const ESTADO = { FINISHED: 'emitida', RELEASING: 'en_emision', NOT_YET_RELEASED: 'por_estrenar', HIATUS: 'en_emision', CANCELLED: 'cancelada' }

// YouTube guarda tres fotogramas de cada video: sirven de capturas cuando no hay de los capítulos.
const fotogramas = (id) => (id ? [1, 2, 3].map((n) => `https://i.ytimg.com/vi/${id}/hq${n}.jpg`) : [])
const ytId = (x) => (/^[\w-]{11}$/.test(x ?? '') ? x : null)

/** Dónde anuncian ellos mismos: la página de la obra y sus cuentas. */
const RED = { 'Official Site': 'Página oficial', Twitter: 'X (Twitter) oficial', Instagram: 'Instagram oficial', YouTube: 'YouTube oficial' }
const oficiales = (l) => [...new Map(l.filter((x) => RED[x.site] && ['INFO', 'SOCIAL'].includes(x.type) && /^https?:/.test(x.url)).reverse().map((x) => [RED[x.site], x.url]))]
  .sort((a, b) => Object.values(RED).indexOf(a[0]) - Object.values(RED).indexOf(b[0])).slice(0, 3)
function fichaAnime(m) {
  const f = m.startDate ?? {}, trailer = m.trailer?.site === 'youtube' ? ytId(m.trailer.id) : null
  const caps = [...new Set((m.streamingEpisodes ?? []).map((e) => e.thumbnail).filter(Boolean))].slice(0, 12)
  return {
    ref: `a${m.id}`, tipo: 'anime', titulo: m.title.english || m.title.romaji, original: m.title.romaji,
    nombres: [...new Set([m.title.romaji, m.title.english, m.title.native, ...(m.synonyms ?? [])].filter(Boolean))],
    formato: m.format, estado: ESTADO[m.status] ?? 'emitida', eps: m.episodes, min: m.duration,
    emitidos: m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : (m.status === 'FINISHED' ? m.episodes : null),
    proximo: m.nextAiringEpisode ? { n: m.nextAiringEpisode.episode, en: m.nextAiringEpisode.airingAt * 1000 } : null,
    anio: f.year ?? m.seasonYear ?? null,
    estreno: etiquetaEstreno({ d: f.day, m: f.month, a: f.year ?? m.seasonYear, estacion: m.season }),
    portada: m.coverImage?.extraLarge ?? m.coverImage?.large ?? null, fondo: m.bannerImage,
    sinopsis: (m.description ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n').trim().slice(0, 900),
    generos: m.genres.map(aGenero),
    temas: m.tags.filter((t) => t.rank >= 65 && !t.isMediaSpoiler && TEMA[t.name]).slice(0, 7).map((t) => TEMA[t.name]),
    equipo: m.studios.nodes.map((s) => s.name), nota: m.averageScore, votos: m.popularity, adulto: m.isAdult, trailer, capturas: caps.length > 2 ? caps : fotogramas(trailer),
    enlaces: [...new Map((m.externalLinks ?? []).filter((l) => l.type === 'STREAMING' && /^https:/.test(l.url)).map((l) => [l.site, l.url]))].slice(0, 6),
    oficial: oficiales(m.externalLinks ?? []),
    saga: m.relations.edges.filter((e) => ['PREQUEL', 'SEQUEL'].includes(e.relationType) && e.node.type === 'ANIME').map((e) => ({ ref: `a${e.node.id}`, r: e.relationType })),
    recos: (m.recommendations?.nodes ?? []).filter((n) => n.mediaRecommendation && n.rating > 0).map((n) => [`a${n.mediaRecommendation.id}`, n.rating]),
  }
}

export async function animes(refs, { recos = false } = {}) {
  const ids = refs.map((r) => +r.slice(1)), salida = []
  const lote = recos ? 25 : 50
  for (let i = 0; i < ids.length; i += lote) {
    const d = await anilist(`query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:ANIME){${CAMPOS} ${recos ? RECOS : ''}}}}`, { ids: ids.slice(i, i + lote) })
    salida.push(...d.Page.media.map(fichaAnime))
  }
  return salida
}

const FORMATO = { TV: 'Serie', TV_SHORT: 'Capítulos cortos', ONA: 'Serie web', MOVIE: 'Película', OVA: 'OVA', SPECIAL: 'Especial' }
/** Lo que ha hecho un estudio como principal, de lo más visto a lo menos. Solo si el nombre es exactamente ese. */
export async function obrasDeEstudio(nombre) {
  const d = await anilist(`query($q:String){Page(perPage:10){studios(search:$q){name media(isMain:true,sort:POPULARITY_DESC,perPage:50){nodes{id type isAdult}}}}}`, { q: nombre })
  const e = d.Page.studios.find((s) => normal(s.name) === normal(nombre))
  return e ? animes(e.media.nodes.filter((m) => m.type === 'ANIME' && !m.isAdult).map((m) => `a${m.id}`)) : []
}

const breveAnime = (m) => ({
  ref: `a${m.id}`, tipo: 'anime', titulo: m.title.english || m.title.romaji, nombres: [m.title.romaji, m.title.english, m.title.native, ...m.synonyms].filter(Boolean),
  anio: m.startDate.year, portada: m.coverImage.large, detalle: [FORMATO[m.format], m.episodes > 1 && `${m.episodes} caps`].filter(Boolean).join(' · '), votos: m.popularity,
})
const BREVE = 'id title{romaji english native} synonyms format episodes startDate{year} coverImage{large} popularity'

export async function buscarAnime(texto) {
  const d = await anilist(`query($q:String){Page(perPage:8){media(search:$q,type:ANIME,sort:SEARCH_MATCH){${BREVE}}}}`, { q: texto })
  return d.Page.media.filter((m) => m.format !== 'MUSIC').map(breveAnime)
}

/** Kitsu perdona faltas de ortografía; sus aciertos se traducen a AniList por el id que publica o por el título. */
export async function buscarAnimeConFaltas(texto) {
  const j = await pedir(`https://kitsu.io/api/edge/anime?page[limit]=4&fields[anime]=canonicalTitle,titles,mappings&include=mappings&filter[text]=${encodeURIComponent(texto)}`)
  const ids = (j.included ?? []).filter((x) => x.type === 'mappings' && x.attributes.externalSite === 'myanimelist/anime').map((x) => +x.attributes.externalId)
  if (!ids.length) return []
  const d = await anilist(`query($ids:[Int]){Page(perPage:20){media(idMal_in:$ids,type:ANIME){${BREVE}}}}`, { ids })
  return d.Page.media.map(breveAnime)
}

// ---------- Cine y series ----------
const ES_SERIE = /tvSeries|tvMiniSeries/
export async function buscarCine(texto) {
  const [imdb, cm, cs] = await Promise.all([
    pedir(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(texto.toLowerCase().slice(0, 60))}.json`).catch(() => ({})),
    ...['movie', 'series'].map((t) => pedir(`https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(texto)}.json`).catch(() => ({}))),
  ])
  const lista = (imdb.d ?? []).filter((x) => x.id.startsWith('tt') && /^(movie|tvMovie|video|tvSpecial|tvSeries|tvMiniSeries)$/.test(x.qid ?? '')).map((x, i) => ({
    ref: x.id, tipo: ES_SERIE.test(x.qid) ? 'serie' : 'pelicula', titulo: x.l, nombres: [x.l], anio: x.y,
    portada: x.i?.imageUrl?.replace(/\._V1_.*$/, '._V1_UX300_.jpg') ?? null, detalle: x.s, votos: 1e7 / (x.rank || 1e7),
    // IMDb encuentra por el título en español pero responde en inglés: su primer resultado vale aunque no se parezca.
    primero: i === 0,
  }))
  for (const x of [...(cm.metas ?? []).slice(0, 6), ...(cs.metas ?? []).slice(0, 4)]) {
    if (!lista.some((l) => l.ref === x.imdb_id) && x.imdb_id) lista.push({
      ref: x.imdb_id, tipo: x.type === 'series' ? 'serie' : 'pelicula', titulo: x.name, nombres: [x.name], anio: parseInt(x.releaseInfo ?? x.year) || null, portada: x.poster, detalle: '', votos: 0,
    })
  }
  return lista
}

export function fichaCine(m, ahora = Date.now()) {
  const serie = m.type === 'series'
  const min = parseInt(m.runtime) || null
  const videos = [...new Set((m.trailers ?? []).map((t) => ytId(t.source)).filter(Boolean))].slice(0, 2)
  const caps = (m.videos ?? []).filter((v) => v.season === 1 && v.thumbnail).slice(0, 12).map((v) => v.thumbnail)
  const f = {
    ref: m.imdb_id ?? m.id, tipo: serie ? 'serie' : 'pelicula', titulo: m.name, original: m.name, nombres: [m.name],
    anio: parseInt(m.releaseInfo ?? m.year) || null, min, portada: m.poster ?? null, fondo: m.background ?? null,
    sinopsis: (m.description ?? '').slice(0, 900), generos: (m.genres ?? m.genre ?? []).map(aGenero), temas: [],
    equipo: [...(m.director ?? []), ...(m.cast ?? []).slice(0, 3)].filter(Boolean), nota: m.imdbRating ? Math.round(m.imdbRating * 10) : null,
    pais: m.country ?? '', adulto: false, saga: [], recos: [], trailer: videos[0] ?? null, capturas: caps.length > 2 ? caps : videos.flatMap(fotogramas),
  }
  const fecha = (iso) => { const d = new Date(iso); return isNaN(d) ? {} : { d: d.getUTCDate(), m: d.getUTCMonth() + 1, a: d.getUTCFullYear() } }
  if (!serie) {
    const t = Date.parse(m.released), futura = t > ahora || (!m.released && f.anio > new Date(ahora).getFullYear())
    f.partes = [{ id: f.ref, nombre: f.titulo, eps: 1, emitidos: futura ? 0 : 1, min, estado: futura ? 'por_estrenar' : 'emitida', estreno: etiquetaEstreno(m.released ? fecha(m.released) : { a: f.anio }), proximo: null }]
    return f
  }
  const temps = new Map()
  for (const v of m.videos ?? []) if (v.season > 0) (temps.get(v.season) ?? temps.set(v.season, []).get(v.season)).push(v)
  f.partes = [...temps].sort((a, b) => a[0] - b[0]).map(([n, vs]) => {
    const con = vs.map((v) => ({ n: v.episode ?? v.number, t: Date.parse(v.released ?? v.firstAired) })).filter((v) => !isNaN(v.t)).sort((a, b) => a.t - b.t)
    const emitidos = con.filter((v) => v.t <= ahora).length, prox = con.find((v) => v.t > ahora)
    return {
      id: `T${n}`, nombre: `Temporada ${n}`, eps: vs.length, emitidos, min,
      estado: !emitidos ? 'por_estrenar' : prox ? 'en_emision' : 'emitida',
      estreno: etiquetaEstreno(con[0] ? fecha(con[0].t) : {}), proximo: prox && emitidos ? { n: prox.n, en: prox.t } : null,
    }
  })
  return f
}

export async function cine(ref, tipo) {
  for (const t of tipo === 'serie' ? ['series', 'movie'] : ['movie', 'series']) {
    const j = await pedir(`https://v3-cinemeta.strem.io/meta/${t}/${ref}.json`).catch((e) => { if (e.status === 404 || e instanceof SyntaxError) return {}; throw e })
    if (j.meta?.name) return fichaCine(j.meta)
  }
  return null
}

const GENEROS_CINE = ['Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War']
/** Lo popular de cada género: de aquí salen las películas y series de «Para ti». */
export async function catalogoCine() {
  const urls = []
  for (const g of GENEROS_CINE) { for (const s of ['', '&skip=50', '&skip=100']) urls.push(['movie', g, s]); urls.push(['series', g, '']) }
  const todo = new Map()
  let i = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < urls.length) {
      const [t, g, s] = urls[i++]
      const j = await pedir(`https://v3-cinemeta.strem.io/catalog/${t}/top/genre=${g}${s}.json`).catch(() => ({}))
      for (const m of j.metas ?? []) if (m.imdb_id && m.poster) { const f = fichaCine({ ...m, videos: [] }); delete f.partes; todo.set(f.ref, f) }
    }
  }))
  return [...todo.values()]
}

// ---------- Dónde verlo ----------
// JustWatch separa por país. Es la API de su propia web, sin contrato: si un día cambia, solo se pierde este dato.
export const PAIS = (process.env.PAIS ?? 'EC').toUpperCase()
// «Sueño de fuga» en América, «Cadena perpetua» en España.
const IDIOMA = PAIS === 'ES' ? 'es' : 'es-419'
const JW = (k) => `t${k}:popularTitles(country:$c,filter:$f${k},first:5){edges{node{objectType
  content(country:$c,language:$l){title originalTitle originalReleaseYear shortDescription externalIds{imdbId} backdrops{backdropUrl}} esp:content(country:$c,language:"es"){title}
  offers(country:$c,platform:WEB){monetizationType standardWebURL package{clearName}}}}}`
/** Varios nombres en una sola consulta: así se le pregunta ocho veces menos. */
async function buscarJW(textos) {
  const query = `query($c:Country!,$l:Language!,${textos.map((_, k) => `$f${k}:TitleFilter`).join()}){${textos.map((_, k) => JW(k)).join('\n')}}`
  const j = await pedir('https://apis.justwatch.com/graphql', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { c: PAIS, l: IDIOMA, ...Object.fromEntries(textos.map((q, k) => [`f${k}`, { searchQuery: q }])) } }),
  })
  if (j.errors) throw new Error(`JustWatch: ${j.errors[0].message}`)
  return textos.map((_, k) => j.data[`t${k}`].edges.map((e) => e.node))
}
const MODO = { FLATRATE: 'incluido', FREE: 'gratis', ADS: 'gratis', RENT: 'alquiler', BUY: 'compra' }

// Con ritmo de persona: a unas 700 consultas seguidas respondió 403 (26-dic-2026).
/** ¿Es la misma obra? En cine decide el id de IMDb; en anime, el título original (o uno casi idéntico del mismo año). */
export function mismaObra(f, n) {
  const c = n.content
  if (f.tipo !== 'anime') return c.externalIds?.imdbId === f.ref
  if ((n.objectType === 'MOVIE') !== (f.formato === 'MOVIE')) return false
  const cerca = !f.anio || !c.originalReleaseYear || Math.abs(f.anio - c.originalReleaseYear) <= 1
  return cerca && f.nombres.some((x) => [c.title, c.originalTitle].some((y) => y && (corto(x) === corto(y) || parecido(corto(x), corto(y)) >= 0.92)))
}
/** Cada sitio pasa el japonés a letras a su manera: «Kyoushitsu», «Kyôshitsu» y «Kyoshitsu» son lo mismo. */
const corto = (t) => normal(t).replace(/ou|oo/g, 'o').replace(/uu/g, 'u')

/** Id de IMDb de un anime, solo si el nombre y el año coinciden. Sirve para reconocerlo cuando los títulos no se parecen. */
async function imdbDe(f) {
  const j = await pedir(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(f.titulo.toLowerCase().slice(0, 60))}.json`).catch(() => ({}))
  return (j.d ?? []).find((x) => x.id.startsWith('tt') && Math.abs((x.y ?? 0) - f.anio) <= 1 && (x.qid === 'movie') === (f.formato === 'MOVIE') && f.nombres.some((n) => corto(n) === corto(x.l)))?.id ?? null
}

/** Lo que interesa de un título: dónde está, y su nombre, sinopsis e imágenes en español. */
export function leerJW(n) {
  const donde = new Map()
  for (const o of n.offers) {
    // «Paramount+ Apple TV channel» es la misma plataforma vendida dentro de otra.
    const nombre = o.package.clearName, modo = MODO[o.monetizationType]
    if (!modo || / channel$/i.test(nombre) || !/^https:/.test(o.standardWebURL)) continue
    const antes = donde.get(nombre)
    if (!antes || Object.values(MODO).indexOf(modo) < Object.values(MODO).indexOf(antes.modo)) donde.set(nombre, { n: nombre, modo, url: o.standardWebURL })
  }
  return {
    donde: [...donde.values()].sort((a, b) => Object.values(MODO).indexOf(a.modo) - Object.values(MODO).indexOf(b.modo)), sinopsis: n.content.shortDescription || null, titulo: n.content.title || null, esp: n.esp?.title || null,
    imagenes: (n.content.backdrops ?? []).map((b) => `https://images.justwatch.com${b.backdropUrl.replace('{profile}', 's640').replace('{format}', 'webp')}`).slice(0, 8),
  }
}
/** Nombre en español de lo que JustWatch no conoce, por su id de IMDb. Una sola consulta para todos. */
export async function nombresWikidata(refs) {
  const q = `SELECT ?i ?n WHERE { VALUES ?i {${refs.filter((r) => /^tt\d+$/.test(r)).map((r) => `"${r}"`).join(' ')}} ?p wdt:P345 ?i; rdfs:label ?n. FILTER(lang(?n)="es") }`
  const j = await pedir(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'que-ver/1.7 (lista personal de peliculas)' } })
  return new Map(j.results.bindings.map((b) => [b.i.value, b.n.value]))
}
/** De varios a la vez, por su nombre principal. Lo que no aparece así queda en null y se busca aparte con `dondeVer`. */
export async function dondeVerVarios(fs) {
  const l = await buscarJW(fs.map((f) => f.titulo))
  return fs.map((f, k) => { const n = l[k].find((x) => mismaObra(f, x)); return n ? leerJW(n) : null })
}
/** Lo de `leerJW`, o null si JustWatch no conoce el título (que no es lo mismo que «no está»). */
export async function dondeVer(f) {
  const nativo = f.nombres.find((x) => /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(x))
  let imdb
  for (const q of new Set([f.titulo, f.original, nativo].filter(Boolean))) {
    const [nodos] = await buscarJW([q])
    let n = nodos.find((x) => mismaObra(f, x))
    if (!n && f.tipo === 'anime' && nodos.length) {
      imdb ??= await imdbDe(f)
      n = nodos.find((x) => imdb && x.content.externalIds?.imdbId === imdb)
    }
    if (n) return leerJW(n)
  }
  return null
}
