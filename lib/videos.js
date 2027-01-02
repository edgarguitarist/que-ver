// Los videos de una carpeta de la PC: qué capítulo es cada archivo, qué pistas trae y sus subtítulos. Nunca modifica un video.
import fs from 'node:fs'
import path from 'node:path'
import { elegir, normal, parecido, temporada } from '../public/nucleo.js'

const VIDEO = /\.(mkv|mp4|m4v|webm)$/i
// Openings sin créditos, avances, menús y música del disco: no son capítulos.
const SOBRA = /\b(NC ?(OP|ED)|Creditless|PV|CM|Menu|Teaser|Trailer|(Web )?Preview|OP|ED|Sample)[ _]?\d*\b/i
const CARPETA_SOBRA = /^(SPs?|CDs?|Scans?|Extras?|Fonts?|NC|Menus?|Bonus|Sample)$/i
const CALIDAD = /\b(HD|FHD|UHD|4K|\d{3,4}p|BD|BDRip|Blu-?Ray|WEB(-?(DL|Rip))?|x26[45]|HEVC|AVC|AV1|H ?26[45]|10 ?bits?|AAC|FLAC|Opus|Latino|Castellano|Espa[nñ]ol|Sub(titulado)?|Dual( Audio)?|Multi( Subs?)?|Uncensored|Batch)\b.*$/i

/** «[Grupo] Serie - S02E05 [1080p].mkv» → { titulo, temporada, n, extra }. `n` es null en una película; null entero si no es un capítulo. */
export function leerNombre(archivo) {
  let t = archivo.replace(VIDEO, '').replace(/_/g, ' ')
  if (!/ /.test(t)) t = t.replace(/\./g, ' ')
  t = t.replace(/^(\s*\[[^\]]*\])+\s*(?=\S)/, (x) => (x.length === t.length ? x : ''))
  if (SOBRA.test(t.replace(/^[^[(]*?(?= - |\[|\(|$)/, ''))) return null
  let titulo, temp = null, n = null, extra = false, m
  if ((m = /^(.*?)[\s-]*\bS(\d{1,2}) ?E(\d{1,4})/i.exec(t))) { titulo = m[1]; temp = +m[2]; n = +m[3] }
  else if ((m = /^(.*?)\s*\[(\d{2,3})(?:v\d)?(?: ?(?:END|FIN))?\]/i.exec(t))) { titulo = m[1]; n = +m[2] }
  else {
    titulo = t.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').trim()
    if ((m = /^(.*?)[\s-]*\b(?:-\s*|ep(?:isodio|isode)?\.?\s*|cap(?:[ií]tulo)?\.?\s*|e|ex|sp)?(\d{1,4})(?:v\d)?(?:\s*(?:END|FIN(?:AL)?))?$/i.exec(titulo)) && m[1].trim() && !/^(19|20)\d\d$/.test(m[2])) { extra = /\b(ex|sp) ?\d+(v\d)?$/i.test(titulo); titulo = m[1]; n = +m[2] }
  }
  titulo = titulo.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(CALIDAD, '')
  if ((m = /[\s-]+\b(OVAs?|Specials?|Especial(es)?)[\s-]*$/i.exec(titulo))) { extra = true; titulo = titulo.slice(0, m.index) }
  if ((m = /[\s-]+\b(?:S|Season |Temporada )(\d{1,2})\s*$|[\s-]+(\d)(?:st|nd|rd|th) Season\s*$/i.exec(titulo))) { temp ??= +(m[1] ?? m[2]); titulo = titulo.slice(0, m.index) }
  titulo = titulo.replace(/[\s-]+$/, '').replace(/\s+/g, ' ').trim()
  return titulo ? { titulo, temporada: temp, n, extra } : null
}

/**
 * De qué título de la lista son los archivos con ese nombre. `items`: [{ uid, nota, ficha, partes }]. Sin un parecido
 * claro, undefined: se pregunta. `alias` es la ficha que se eligió a mano para ese nombre.
 */
export function duenio(titulo, items, alias = null) {
  const cands = items.filter((i) => i.ficha).map((i) => ({ i, tipo: i.tipo, nombres: [i.nota, ...i.ficha.nombres ?? [i.ficha.titulo], ...i.partes.flatMap((p) => [p.titulo, ...(p.nombres ?? [])])].filter(Boolean) }))
  return (alias && items.find((z) => z.ref === alias || z.partes.some((p) => p.id === alias))) || elegir(titulo, cands).seguro?.i
}
/** Qué capítulo de ese título es el archivo: { parte, n }. `parte` es null en los extras y en lo que no se sabe ubicar. */
export function enParte(x, i, alias = null) {
  if (x.extra) return { parte: null, n: x.n }
  const ps = i.partes.filter((p) => p.estado !== 'por_estrenar'), ts = ps.filter(temporada)
  // Por su nombre (Boruto dentro de Naruto), y si no, por el número de temporada.
  const [mejor] = ps.map((p) => ({ p, v: Math.max(0, ...[p.titulo, ...(p.nombres ?? (p.id === i.ref ? i.ficha.nombres ?? [] : []))].filter(Boolean).map((t) => parecido(x.titulo, t))) })).sort((a, b) => b.v - a.v)
  let p = alias ? ps.find((z) => z.id === alias) : null
  p ??= mejor?.v >= 0.9 && (x.n == null || temporada(mejor.p)) ? mejor.p : x.n == null ? ps[0] : ts[0]
  if (x.temporada > 1) p = ts[ts.indexOf(ts.includes(p) ? p : ts[0]) + x.temporada - 1]
  if (!p) return { parte: null, n: x.n }
  let n = x.n ?? 1
  // Numerados de corrido: el 27 de una serie de 26 es el 1 de la siguiente.
  while (p.eps && n > p.eps && p.estado === 'emitida' && ts[ts.indexOf(p) + 1]) { n -= p.eps; p = ts[ts.indexOf(p) + 1] }
  return { parte: p.id, n }
}

/** Todos los videos de la carpeta, sin los extras del disco. */
export async function recorrer(raiz, dir = raiz, nivel = 0) {
  const r = [], hay = await fs.promises.readdir(dir, { withFileTypes: true }).catch((x) => { if (nivel) return []; throw x }), archivos = hay.map((e) => e.name)
  for (const e of hay) {
    const ruta = path.join(dir, e.name)
    if (e.isDirectory()) { if (nivel < 3 && !CARPETA_SOBRA.test(e.name)) r.push(...await recorrer(raiz, ruta, nivel + 1)) }
    else if (VIDEO.test(e.name)) { const s = await fs.promises.stat(ruta).catch(() => null), x = s && leerNombre(e.name); if (x) r.push({ ...x, lado: alLado(e.name, archivos), ruta, tam: s.size, mtime: Math.round(s.mtimeMs) }) }
  }
  return r
}

// ---------- MKV: las pistas, leídas de la cabecera ----------
const leerEn = async (fd, n, en) => { const b = Buffer.alloc(n), { bytesRead } = await fd.read(b, 0, n, en); return b.subarray(0, bytesRead) }
/** Un elemento EBML en `o`: { id, desde, fin }. */
function elemento(b, o) {
  const a = Math.clz32(b[o]) - 23
  if (!(a >= 1 && a <= 4) || o + a >= b.length) return null
  const id = b.readUIntBE(o, a), q = o + a, l = Math.clz32(b[q]) - 23
  if (!(l >= 1 && l <= 8) || q + l > b.length) return null
  let t = b[q] & (0xff >> l), todo = t === 0xff >> l
  for (let k = 1; k < l; k++) { t = t * 256 + b[q + k]; todo &&= b[q + k] === 0xff }
  return { id, desde: q + l, fin: todo ? Infinity : q + l + t }
}
const hijos = function* (b, desde, fin) { for (let o = desde, e; o < fin && (e = elemento(b, o)); o = e.fin) yield e }
/** { pistas: [{ tipo, codec, idioma, nombre, en }], fin } o null si aún no se puede leer. `en`: dónde está el byte de su tipo. */
export async function pistasMkv(ruta) {
  const fd = await fs.promises.open(ruta)
  try {
    const cab = await leerEn(fd, 64, 0), ebml = elemento(cab, 0)
    if (ebml?.id !== 0x1a45dfa3) return null
    const seg = elemento(await leerEn(fd, 16, ebml.fin), 0)
    if (seg?.id !== 0x18538067) return null
    for (let o = ebml.fin + seg.desde, k = 0; k < 40; k++) {
      const e = elemento(await leerEn(fd, 16, o), 0)
      if (!e || e.id === 0x1f43b675 || e.fin === Infinity) return null   // ya empezó el video
      if (e.id !== 0x1654ae6b) { o += e.fin; continue }
      if (e.fin > 8e6) return null
      const b = await leerEn(fd, e.fin, o), pistas = []
      for (const t of hijos(b, e.desde, b.length)) {
        if (t.id !== 0xae) continue
        const p = { tipo: 0, codec: '', idioma: 'eng', nombre: '', en: 0 }   // sin decir nada, el formato entiende inglés
        let moderno = null
        for (const c of hijos(b, t.desde, t.fin)) {
          const s = () => b.toString('utf8', c.desde, c.fin).replace(/\0+$/, '')
          if (c.id === 0x83) { p.tipo = b[c.fin - 1]; p.en = o + c.fin - 1 }
          else if (c.id === 0x86) p.codec = s()
          else if (c.id === 0x22b59c) p.idioma = s()
          else if (c.id === 0x22b59d) moderno = s()
          else if (c.id === 0x536e) p.nombre = s()
        }
        pistas.push({ ...p, idioma: moderno ?? p.idioma })
      }
      return pistas.length ? { pistas, fin: o + e.fin } : null
    }
    return null
  } finally { await fd.close() }
}
const AUDIO = 2, SUBTITULO = 17
export const esEspanol = (p) => /^(spa|es)\b/i.test(p.idioma)
const esJapones = (p) => /^(jpn|ja)\b/i.test(p.idioma)
export const audiosDe = (c) => c?.pistas.filter((p) => p.tipo === AUDIO) ?? []
/** El audio que suena si no se elige: español, japonés o el primero. */
export const audioPreferido = (as) => Math.max(0, as.findIndex(esEspanol) >= 0 ? as.findIndex(esEspanol) : as.findIndex(esJapones))
/** La pista de diálogos en español, o si no hay, la inglesa para traducir. Las que son imágenes no sirven. */
export function subtituloDe(c) {
  const l = (c?.pistas.filter((p) => p.tipo === SUBTITULO) ?? []).map((p, n) => ({ ...p, n })).filter((p) => /^S_TEXT/.test(p.codec))
  const mejor = (f) => l.filter(f).sort((a, b) => /sign|song|cartel|canci|forz|forced/i.test(a.nombre) - /sign|song|cartel|canci|forz|forced/i.test(b.nombre))[0]
  const s = mejor(esEspanol) ?? mejor((p) => /^(eng?|und)\b/i.test(p.idioma))
  return s ? { n: s.n, es: esEspanol(s) } : null
}
/** El comienzo del archivo con un solo audio a la vista. El navegador no deja elegir pista: a las demás se les cambia el tipo y las ignora. */
export async function cabeceraCon(ruta, c, audio) {
  const fd = await fs.promises.open(ruta)
  try {
    const b = await leerEn(fd, c.fin, 0)
    audiosDe(c).forEach((p, k) => { if (k !== audio) b[p.en] = 0x10 })
    return b
  } finally { await fd.close() }
}

/** Un torrent a medias ya ocupa su tamaño, relleno de ceros; un video terminado no tiene 4 KB seguidos de ceros. */
export async function completo({ ruta, tam, mtime }, ya = Date.now()) {
  if (ya - mtime < 60e3 || tam < 1e6) return false
  const fd = await fs.promises.open(ruta)
  try {
    for (let k = 0; k <= 40; k++) if ((await leerEn(fd, 4096, Math.floor((tam - 4096) * k / 40))).every((x) => !x)) return false
    return true
  } finally { await fd.close() }
}

// ---------- Subtítulos ----------
const seg = (t) => { const [h, m, s] = t.trim().replace(',', '.').split(':'); return h * 3600 + m * 60 + +s }
const hora = (s, coma) => { const ms = Math.round(s * 1000), d = (n, c = 2) => String(n).padStart(c, '0'); return `${d(Math.floor(ms / 36e5))}:${d(Math.floor(ms / 6e4) % 60)}:${d(Math.floor(ms / 1e3) % 60)}${coma}${d(ms % 1000, 3)}` }
/** ASS o SRT → [{ de, a, texto, arriba }], sin dibujos, sin animaciones cuadro a cuadro y sin repetidos. */
export function leerSubtitulo(t) {
  const r = [], vistos = new Set()
  const poner = (de, a, crudo, arriba) => {
    const texto = crudo.replace(/\{[^}]*\}|<[^>]+>/g, '').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean).join('\n'), k = `${de}|${texto}`
    if (texto && a > de && !vistos.has(k)) { vistos.add(k); r.push({ de, a, texto, arriba }) }
  }
  if (/^\[Events\]/m.test(t)) {
    for (const l of t.split(/\r?\n/)) {
      if (!l.startsWith('Dialogue:')) continue
      const c = l.slice(9).split(','), crudo = c.slice(9).join(','), de = seg(c[1]), a = seg(c[2])
      if (/\\p[1-9]/.test(crudo) || (/\\(pos|move|clip)/.test(crudo) && a - de < 0.3)) continue
      poner(de, a, crudo, /\\an[789]/.test(crudo))
    }
  } else for (const b of t.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/)) { const m = /(\d+:\d\d:\d\d[.,]\d+) --> (\d+:\d\d:\d\d[.,]\d+).*\r?\n([\s\S]+)/.exec(b); if (m) poner(seg(m[1]), seg(m[2]), m[3].replace(/\r/g, ''), /\{\\an[789]\}/.test(m[3])) }
  return r.sort((a, b) => a.de - b.de)
}
export const aSrt = (l) => l.map((c, k) => `${k + 1}\n${hora(c.de, ',')} --> ${hora(c.a, ',')}\n${c.arriba ? '{\\an8}' : ''}${c.texto}\n`).join('\n')
export const aVtt = (l) => `WEBVTT\n\n${l.map((c) => `${hora(c.de, '.')} --> ${hora(c.a, '.')}${c.arriba ? ' line:0' : ''}\n${c.texto.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')}`
/**
 * El .srt o .ass que va con un video, entre los archivos de su carpeta. Primero el que dice ser español. Los hechos con
 * traducción automática se llaman `.es.auto.srt`, y cualquier otro va antes.
 */
export function alLado(video, archivos) {
  const base = video.replace(VIDEO, ''), l = archivos.filter((a) => a.startsWith(base) && /\.(srt|ass)$/i.test(a)).map((a) => [a, normal(a.slice(base.length, -4))])
  const es = l.filter(([, k]) => /^(es|spa|esp|lat|espanol|latino)\b/.test(k)), s = es.find(([, k]) => !/\bauto$/.test(k)) ?? l.find(([, k]) => !k) ?? es[0]
  return s ? { archivo: s[0], auto: /\bauto$/.test(s[1]) } : null
}
