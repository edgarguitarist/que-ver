// Lógica pura: parecido entre nombres, temporadas vistas o pendientes, estrenos y gustos. Sin red ni base.

// ---------- Nombres ----------
export const normal = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const pares = (s) => {
  const t = s, m = new Map()
  for (let i = 0; i < t.length - 1; i++) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) ?? 0) + 1) }
  return m
}

/**
 * 0–1: cuánto se parece lo escrito a un título, por pares de letras en común.
 * Escribir solo el comienzo del título cuenta como acierto. Al revés no: «Oyasumi Punpun» no es «Oyasumi»,
 * ni «Vagabond» es una serie que lleva esa palabra en medio (los dos son mangas sin anime).
 */
export function parecido(escrito, titulo) {
  const a = normal(escrito).replace(/ /g, ''), b = normal(titulo).replace(/ /g, '')
  if (!a || !b) return 0
  if (a === b) return 1
  const A = pares(a), B = pares(b)
  let comun = 0, nA = 0, nB = 0
  for (const [p, n] of A) { nA += n; comun += Math.min(n, B.get(p) ?? 0) }
  for (const n of B.values()) nB += n
  const dice = nA + nB ? (2 * comun) / (nA + nB) : 0
  const enteras = normal(titulo).startsWith(normal(escrito) + ' ')
  return (a.length >= 5 && enteras) || (a.length >= 10 && b.startsWith(a)) ? Math.max(dice, 0.9) : dice
}

/** Separa del texto anotado el año y la temporada: «Zodiac 2007», «Nippon sangoku - temp 2». */
export function leerNota(texto) {
  let t = String(texto).trim(), anio = null, temporada = null
  t = t.replace(/[\s\-–(]*\b(?:temp(?:orada)?|season|t)\.?\s*(\d{1,2})\b\)?/i, (_, n) => { temporada = +n; return ' ' })
  // El año solo se separa si va al final y queda algo delante («1917» es un título).
  t = t.replace(/(.+?)[\s\-–(]+(19\d\d|20[0-3]\d)\)?\s*$/, (_, x, y) => { anio = +y; return x })
  return { titulo: t.replace(/\s+/g, ' ').trim() || String(texto).trim(), anio, temporada }
}

/**
 * Ordena candidatos { ref, nombres, anio, votos } por parecido y dice si el primero es seguro.
 * Seguro = se parece mucho y ningún otro título distinto se le acerca. Si no, decide Edgar.
 */
export function elegir(texto, candidatos) {
  const { titulo, anio } = leerNota(texto)
  const lista = candidatos.map((c) => {
    let p = Math.max(0, ...c.nombres.map((n) => Math.max(parecido(titulo, n), parecido(texto, n))))
    if (anio && c.anio) p += Math.abs(c.anio - anio) <= 1 ? 0.08 : -0.25
    return { ...c, p }
  }).sort((a, b) => b.p - a.p || (b.votos ?? 0) - (a.votos ?? 0))
  const [uno, ...resto] = lista
  // Las secuelas del primero no son «otro título»: comparten el comienzo del nombre.
  const rival = resto.find((c) => c.p > 0.6 && !(uno.tipo === 'anime' && c.tipo === 'anime' && mismaSaga(uno, c)))
  const seguro = !!uno && uno.p >= 0.78 && (!rival || uno.p - rival.p >= 0.08)
  return { lista, seguro: seguro ? uno : null }
}
const mismaSaga = (a, b) => a.nombres.some((x) => b.nombres.some((y) => {
  const [p, q] = [normal(x), normal(y)].sort((m, n) => m.length - n.length)
  return p.length >= 4 && q.startsWith(p)
}))

/** El nombre por el que salió un resultado, si no es el que se muestra: «Kamisama Hajimemashita» para Kamisama Kiss. */
export function porNombre(texto, { titulo, nombres }) {
  const { titulo: t } = leerNota(texto), [mejor] = nombres.map((n) => [parecido(t, n), n]).sort((a, b) => b[0] - a[0])
  return mejor && normal(mejor[1]) !== normal(titulo) && mejor[0] > parecido(t, titulo) ? mejor[1] : null
}

// ---------- Estrenos ----------
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const ESTACION = {
  WINTER: ['Invierno', 'ene–mar', 1], SPRING: ['Primavera', 'abr–jun', 4],
  SUMMER: ['Verano', 'jul–sep', 7], FALL: ['Otoño', 'oct–dic', 10],
}
export const estacionDe = (mes) => ['WINTER', 'SPRING', 'SUMMER', 'FALL'][Math.floor((mes - 1) / 3)]

/** { d, m, a, estacion } → etiqueta con la precisión que haya, y `orden` para ordenar (sin fecha, al final). */
export function etiquetaEstreno({ d, m, a, estacion } = {}) {
  const est = m ? estacionDe(m) : estacion ?? null
  if (a && m && d) return { texto: `${d} ${MESES[m - 1]} ${a}`, precision: 'dia', estacion: est, orden: a * 1e4 + m * 100 + d }
  if (a && m) return { texto: `${MESES[m - 1]} ${a}`, precision: 'mes', estacion: est, orden: a * 1e4 + m * 100 + 50 }
  if (a && est) return { texto: `${ESTACION[est][0]} ${a} (${ESTACION[est][1]})`, precision: 'estacion', estacion: est, orden: a * 1e4 + (ESTACION[est][2] + 2) * 100 + 60 }
  if (a) return { texto: String(a), precision: 'anio', estacion: null, orden: a * 1e4 + 1300 }
  return { texto: 'Sin fecha', precision: 'nada', estacion: null, orden: 99999999 }
}

/**
 * Nombre en español de un anime. `latino` manda; muchos se estrenan aquí en inglés y entonces vale el de España.
 * No cuenta el japonés escrito de otra manera ni el catalán, que JustWatch mezcla con el de España.
 */
export function nombreEspanol({ titulo, original }, latino, espana) {
  // shortcut: el catalán se reconoce por unas pocas palabras; si se cuela otro, añadirla aquí.
  const vale = (n) => n && normal(n) !== normal(titulo) && parecido(n, original ?? '') < 0.8 && !/\b(nit|els|amb|dels|vegada|havia una)\b/i.test(n)
  return [latino, espana].find(vale) ?? null
}

// ---------- En qué vas ----------
/**
 * partes: temporadas y películas de la saga, en orden:
 *   { id, nombre, eps, emitidos, min, estado: 'emitida' | 'en_emision' | 'por_estrenar', estreno, proximo: { n, en } }
 * item: { estado, ep, en }: capítulos vistos de la parte `en`; sin ella, de la primera que falte.
 * Marcar algo como visto guarda QUÉ partes se vieron; si luego aparece otra, el título vuelve solo a «a medias».
 */
export function enQueVas(item, partes, vistas) {
  const v = new Set(vistas.map(String))
  const salidas = partes.filter((p) => p.estado !== 'por_estrenar')
  const hecha = (p) => v.has(String(p.id))
  const faltan = salidas.filter((p) => !hecha(p))
  const algo = salidas.some(hecha)
  let sigue = faltan.find((p) => p.id === item.en) ?? faltan[0] ?? null
  let ep = sigue && item.ep > 0 ? item.ep : 0
  // Terminó la parte que iba siguiendo por capítulos: cuenta como vista.
  if (sigue && sigue.estado === 'emitida' && sigue.eps && ep >= sigue.eps) { faltan.splice(faltan.indexOf(sigue), 1); sigue = faltan[0] ?? null; ep = 0 }
  const anunciada = partes.find((p) => p.estado === 'por_estrenar') ?? null
  const alDiaEnEmision = sigue?.estado === 'en_emision' && ep > 0 && ep >= (sigue.emitidos ?? 0)

  let estado
  if (item.estado === 'abandonado') estado = 'abandonado'
  else if (!partes.length) estado = item.estado
  else if (alDiaEnEmision) estado = 'espera'
  else if (!sigue && salidas.length) estado = anunciada ? 'espera' : 'visto'
  else if (algo || ep > 0 || ['viendo', 'pausa', 'visto'].includes(item.estado)) estado = !salidas.length ? 'pendiente' : item.estado === 'pausa' ? 'pausa' : 'viendo'
  else estado = 'pendiente'

  const minutos = faltan.reduce((t, p) => t + Math.max(0, (p.eps ?? p.emitidos ?? 0) - (p === sigue ? ep : 0)) * (p.min ?? 0), 0)
  const falta = faltan.some((p) => !(p.eps ?? p.emitidos) || !p.min)
  // «Nuevo» es lo que salió después de que lo diste por terminado, no lo que dejaste a medias.
  const nueva = item.estado === 'visto' && estado === 'viendo'
  const caps = nueva && sigue.estado === 'en_emision' && ep > 0 ? (sigue.emitidos ?? 0) - ep : 0
  return { estado, sigue: sigue?.id ?? null, ep, anunciada: anunciada?.id ?? null, nueva, caps, minutos: falta && !minutos ? null : minutos }
}

/** Estado que corresponde al marcar o desmarcar temporadas a mano. */
export const segunVistas = (partes, vistas) => (!vistas.length ? 'pendiente'
  : partes.every((p) => p.estado === 'por_estrenar' || vistas.includes(p.id)) ? 'visto' : 'viendo')

/** Al ponerte al día con lo emitido cuenta como terminado: así los capítulos siguientes salen como nuevos. */
export function segunEp(partes, vistas, n, en) {
  const faltan = partes.filter((x) => x.estado !== 'por_estrenar' && !vistas.includes(x.id)), p = faltan.find((x) => x.id === en) ?? faltan[0]
  return n > 0 && p?.estado === 'en_emision' && n >= (p.emitidos ?? Infinity) ? 'visto' : n > 0 ? 'viendo' : segunVistas(partes, vistas)
}

/** «A medias» es lo que dejó para después: decir en qué capítulo quedó no lo devuelve a «Viendo». */
export const enPausa = (antes, despues) => (antes === 'pausa' && despues === 'viendo' ? 'pausa' : despues)

/** Marca o desmarca una temporada o película. Si no es la que vas viendo, no pierdes el capítulo. */
export function marcarParte(item, partes, vistas, parte, vista) {
  const vs = vistas.filter((v) => v !== parte).concat(vista ? parte : []), va = enQueVas(item, partes, vistas)
  const sigue = va.ep > 0 && va.sigue !== parte
  return { vistas: vs, ep: sigue ? va.ep : 0, en: sigue ? va.sigue : null, estado: enPausa(item.estado, sigue ? segunEp(partes, vs, va.ep, va.sigue) : segunVistas(partes, vs)) }
}

/**
 * «Viendo» sobre algo que ya figuraba terminado: reabre lo último que salió, para decir por qué capítulo vas.
 * Si todavía faltaba algo por ver, no toca nada.
 */
export function reabrir(partes, vistas, ep, en = null) {
  if (enQueVas({ estado: 'viendo', ep, en }, partes, vistas).estado === 'viendo') return { vistas, ep, en }
  const salidas = partes.filter((p) => p.estado !== 'por_estrenar'), p = salidas.find((x) => !vistas.includes(String(x.id))) ?? salidas.pop()
  return { vistas: vistas.filter((v) => v !== String(p?.id)), ep: p?.estado === 'en_emision' ? Math.max(0, (p.emitidos ?? 0) - 1) : 0, en: p?.id ?? null }
}

export const temporada = (p) => !['MOVIE', 'SPECIAL', 'OVA'].includes(p.formato)
/** «Attack on Titan Final Season» continúa «Attack on Titan»; «Naruto: Shippuden» o «Dragon Ball Z» son otra serie, aunque vayan después. */
function continua(de, p) {
  const base = normal(de.titulo ?? '').replace(/[^a-z0-9]+$/, ''), t = normal(p.titulo ?? '')
  return !!base && t.startsWith(base) && /^[^a-z0-9]*($|[ :-]+((the )?(final|last) )?(season|part|cour|chapters?|s?\d+(st|nd|rd|th)?\b|[ivx]+\b))/.test(t.slice(base.length))
}
/**
 * Cómo se llama cada temporada de una saga. «Temporada 2» solo si es la misma serie con un número más; Naruto Shippuden y
 * Boruto van por su nombre, y entonces también la primera.
 */
export function nombrar(partes) {
  const ts = partes.filter(temporada), propias = new Set()
  for (const p of ts.slice(1)) {
    const deOtra = [...propias].some((q) => continua(q, p))
    // Las anunciadas llegan a veces con el nombre en japonés, pero dicen qué temporada son.
    if (deOtra || !(continua(ts[0], p) || /\b(\d+(st|nd|rd|th) season|(second|third|fourth) season|season \d+)\b/i.test(p.titulo))) propias.add(p)
  }
  if (propias.has(ts[1])) propias.add(ts[0])
  return partes.map((p) => {
    const n = ts.indexOf(p) + 1
    return n ? { ...p, n, nombre: propias.has(p) ? p.titulo : `Temporada ${n}` } : { ...p, nombre: { MOVIE: 'Película', SPECIAL: 'Especial', OVA: 'OVA' }[p.formato] }
  })
}
/**
 * Si lo escrito es un nombre de este título: `true`. Si solo lo es de algo que lleva dentro (Boruto, en la ficha de
 * Naruto), esa parte. Si no, `null`. `t` llega ya pasado por `normal`.
 */
export function coincide(i, t) {
  const alguno = (l) => l.some((n) => n && normal(n).includes(t))
  if (alguno([i.nota, ...(i.ficha?.nombres ?? [])])) return true
  const ps = i.partes.filter((p) => p.titulo && alguno([p.titulo, ...(p.nombres ?? [])]))
  return ps.find(temporada) ?? ps[0] ?? null
}
/** Al decir hasta qué temporada se vio: qué temporadas hay que marcar o desmarcar. Las películas no se tocan. */
export function marcasHasta(partes, vistas, hasta) {
  const ts = partes.filter((p) => p.estado === 'emitida' && temporada(p)), n = ts.findIndex((p) => p.id === hasta)
  return n < 0 ? [] : ts.map((p, k) => ({ parte: p.id, vista: k <= n })).filter((m) => m.vista !== vistas.includes(m.parte))
}
/** «Me quedé en esta»: las temporadas de antes que hay que dar por vistas. Las películas no, que no se sabe. */
export const anteriores = (partes, vistas, parte) => partes.slice(0, Math.max(0, partes.findIndex((p) => p.id === parte)))
  .filter((p) => p.estado === 'emitida' && temporada(p) && !vistas.includes(p.id)).map((p) => p.id)

/**
 * «Ya lo vi» al elegir un título: cuenta ese y sus temporadas anteriores, no la saga entera (quien vio Naruto Shippuden
 * no vio Boruto) ni las películas de en medio, que no se sabe si se vieron. Sí las temporadas que son la misma serie con
 * un número más: quien dice que vio Attack on Titan no habla solo de la primera.
 * Una serie de cine no se elige por temporada: ahí cuenta entera.
 */
export function vistoHasta(partes, ref, vistas = [], item = {}) {
  const n = partes.findIndex((p) => p.id === ref), hasta = n < 0 ? partes : partes.slice(0, n + 1).filter((p) => p.id === ref || (temporada(p) && temporada(partes[n])))
    .concat(temporada(partes[n]) ? partes.slice(n + 1).filter((p) => p.estado === 'emitida' && !['MOVIE', 'OVA'].includes(p.formato) && continua(partes[n], p)) : [])
  const va = enQueVas(item, partes, vistas)
  const vs = [...new Set([...vistas, ...hasta.filter((p) => p.estado === 'emitida').map((p) => p.id)])]
  const aire = hasta.find((p) => p.estado === 'en_emision' && p.emitidos)
  const sigue = va.ep > 0 && !vs.includes(va.sigue)
  return { vistas: vs, ep: aire ? aire.emitidos : sigue ? va.ep : 0, en: aire ? aire.id : sigue ? va.sigue : null, estado: aire ? 'visto' : segunVistas(partes, vs) }
}

// ---------- Filtro ----------
/** Deja solo valores utilizables: el filtro llega de una dirección web o de una versión anterior de la app. */
export function filtroLimpio(q) {
  const num = (x) => (Number.isFinite(x) ? x : null)
  return {
    tmax: num(q?.tmax), desde: num(q?.desde), hasta: num(q?.hasta), tipo: typeof q?.tipo === 'string' ? q.tipo : '', sitio: typeof q?.sitio === 'string' ? q.sitio : '',
    gen: Object.fromEntries(Object.entries(q?.gen ?? {}).filter(([, v]) => v === 1 || v === -1)), eq: Array.isArray(q?.eq) ? q.eq.filter((x) => typeof x === 'string') : [],
  }
}
/**
 * x: { minutos, anio, tipo, generos, temas, equipo, donde }. Los géneros pedidos se exigen todos y basta uno excluido
 * para descartar; de los estudios vale cualquiera. Lo que no tiene el dato por el que se filtra no pasa.
 */
export function cumple(x, q, mias = []) {
  const g = [...(x.generos ?? []), ...(x.temas ?? [])]
  return (!q.tipo || x.tipo === q.tipo)
    && (q.tmax == null || (x.minutos > 0 && x.minutos <= q.tmax))
    && (q.desde == null || x.anio >= q.desde) && (q.hasta == null || (x.anio > 0 && x.anio <= q.hasta))
    && Object.entries(q.gen).every(([k, v]) => g.includes(k) === (v === 1))
    && (!q.eq.length || q.eq.some((e) => (x.equipo ?? []).includes(e)))
    && (!q.sitio || (x.donde ?? []).some((d) => (q.sitio === '*' ? d.modo === 'gratis' || (d.modo === 'incluido' && mias.includes(d.n)) : d.n === q.sitio && ['incluido', 'gratis'].includes(d.modo))))
}

// ---------- Gustos ----------
/** Cuánto dice de tus gustos cada título. Anotarlo ya es interés; terminarlo, algo más; tu voto manda. */
export function pesoGusto({ estrellas, estado }) {
  if (estrellas) return [-2.2, -1.2, 0.4, 1.5, 2.6][estrellas - 1]
  return { visto: 0.6, espera: 0.8, viendo: 0.6, pausa: 0.3, pendiente: 0.35, abandonado: -0.9 }[estado] ?? 0
}

export function rasgos(f) {
  const r = (f.generos ?? []).map((g) => `g:${g}`)
  for (const t of f.temas ?? []) r.push(`t:${t}`)
  for (const e of f.equipo ?? []) r.push(`e:${e}`)
  if (f.anio) r.push(`d:${Math.floor(f.anio / 10) * 10}`)
  return r
}

/**
 * Cuánto tira lo último que marcó. `ultimos`: [{ ficha, interes }], de lo más reciente a lo más viejo, con interés de -1 a 1.
 * Devuelve una función: ficha → { puntos, por }. De qué va y quién la hace se miran aparte: si no, cuatro actores que no se
 * repiten tapan que las dos sean de ciencia ficción. Compartir un género raro cuenta más que uno común.
 */
export function loUltimo(ultimos, fondo) {
  const en = new Map()
  for (const f of fondo) for (const r of rasgos(f)) en.set(r, (en.get(r) ?? 0) + 1)
  const raro = (r) => Math.log((fondo.length + 2) / ((en.get(r) ?? 0) + 1)) ** 2, suma = (rs) => rs.reduce((s, r) => s + raro(r), 0)
  const de = (f) => { const rs = rasgos(f), va = rs.filter((r) => /^[gt]:/.test(r)); return { va, quien: rs.filter((r) => r.startsWith('e:')), largo: Math.sqrt(suma(va)) || 1 } }
  const us = ultimos.map(({ ficha, interes }, k) => ({ titulo: ficha.titulo, ...de(ficha), peso: interes * 0.75 ** k }))
  return (f) => {
    const x = de(f)
    let total = 0, mejor = { v: 0.2, por: null }
    for (const u of us) {
      const va = suma(x.va.filter((r) => u.va.includes(r))) / (x.largo * u.largo), v = u.peso * (va ** 2 + (x.quien.some((r) => u.quien.includes(r)) ? 0.6 : 0))
      total += v
      if (v > mejor.v) mejor = { v, por: u.titulo }
    }
    return { puntos: 2.4 * Math.tanh(total), por: mejor.por }
  }
}
/**
 * Lo recomendado de nuevo sobre lo que ya se ve: cada tarjeta que sigue valiendo se queda en su sitio, y en el hueco de la
 * que tocaste (o de la que dejó de encajar) entra una nueva.
 */
export function acomodar(antes, ahora, ya) {
  const nuevas = new Map(ahora.map((r) => [r.ref, r])), viejas = new Set(antes.map((r) => r.ref)), entran = ahora.filter((r) => !viejas.has(r.ref))
  const entra = () => { const r = entran.shift(); return r && { ...r, llego: ya } }
  return [...antes.map((r) => (nuevas.has(r.ref) ? { ...nuevas.get(r.ref), llego: r.llego, fuera: r.fuera } : entra())), ...entran.splice(0).map((r) => ({ ...r, llego: ya }))].filter(Boolean)
}

/** Lo que se puede marcar en «¿Qué no te gustó?»: [rasgo, texto]. La trama es de ese título y no dice nada de otros. */
export const motivosDe = (f) => [['trama', 'La trama'], ...rasgos(f).map((r) => [r, r.startsWith('d:') ? `Los años ${+r.slice(2) < 2000 ? r.slice(4) : r.slice(2)}` : r.slice(2)])]

/** Peso de cada rasgo: promedio de tus títulos frente a lo que es común en el fondo. Con pocos datos se acerca a 0. */
export function perfil(mios, fondo) {
  const suma = new Map(), n = new Map(), base = new Map(), culpa = new Map()
  let total = 0, abs = 0
  for (const { ficha, peso, motivos } of mios) {
    // Dijo qué no le gustó: pesa en contra solo eso, y de lo demás de ese título no se deduce nada.
    if (motivos?.length) {
      const w = Math.min(peso, -1.2)
      abs -= w
      for (const r of motivos) if (r !== 'trama') { culpa.set(r, (culpa.get(r) ?? 0) + w); suma.set(r, suma.get(r) ?? 0); n.set(r, (n.get(r) ?? 0) + 3) }
      continue
    }
    total += peso; abs += Math.abs(peso)
    for (const r of rasgos(ficha)) { suma.set(r, (suma.get(r) ?? 0) + peso); n.set(r, (n.get(r) ?? 0) + 1) }
  }
  for (const f of fondo) for (const r of rasgos(f)) base.set(r, (base.get(r) ?? 0) + 1)
  const p = new Map()
  if (!abs) return p
  for (const [r, s] of suma) {
    const esperado = total * ((base.get(r) ?? 0) + 1) / (fondo.length + 2)
    p.set(r, ((s - esperado + (culpa.get(r) ?? 0)) / Math.sqrt(abs)) * (n.get(r) / (n.get(r) + 2)))
  }
  return p
}

export function puntuar(f, p) {
  const rs = rasgos(f).map((r) => [r, p.get(r) ?? 0])
  const puntos = rs.reduce((s, [, x]) => s + x, 0) / Math.sqrt(rs.length || 1) + ((f.nota ?? 65) - 65) / 40
  const porque = rs.filter(([r, x]) => x > 0.15 && !r.startsWith('d:')).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => r.slice(2))
  return { puntos, porque }
}
