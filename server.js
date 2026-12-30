// Qué ver: inventario de animes, películas y series. Un solo usuario en su red local.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import * as F from './lib/fuentes.js'
import { buscarNoticias, elegirNoticias, nombresBase, temporadaDe } from './lib/noticias.js'
import { cumple, elegir, enQueVas, filtroLimpio, leerNota, marcarParte, nombreEspanol, normal, perfil, pesoGusto, puntuar, reabrir, segunEp, vistoHasta } from './public/nucleo.js'

const AQUI = import.meta.dirname
const PUERTO = Number(process.env.PUERTO ?? 4330)
const DATOS = process.env.DATOS ?? path.join(AQUI, 'datos')
const DIA = 864e5
fs.mkdirSync(DATOS, { recursive: true })

const db = new DatabaseSync(path.join(DATOS, 'que-ver.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS items (uid TEXT PRIMARY KEY, nota TEXT NOT NULL, tipo TEXT, ref TEXT UNIQUE, estado TEXT NOT NULL DEFAULT 'pendiente',
    estrellas INTEGER, opinion TEXT, ep INTEGER NOT NULL DEFAULT 0, candidatos TEXT, buscado INTEGER, creado INTEGER NOT NULL, cambiado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS vistas (uid TEXT NOT NULL, parte TEXT NOT NULL, PRIMARY KEY (uid, parte));
  CREATE TABLE IF NOT EXISTS fichas (ref TEXT PRIMARY KEY, datos TEXT NOT NULL, al INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS catalogo (ref TEXT PRIMARY KEY, datos TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS donde (ref TEXT PRIMARY KEY, datos TEXT NOT NULL, al INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS noticias (parte TEXT PRIMARY KEY, datos TEXT NOT NULL, al INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS alias (texto TEXT PRIMARY KEY, ref TEXT NOT NULL, tipo TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS descartes (ref TEXT PRIMARY KEY, creado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS hechas (op TEXT PRIMARY KEY, creado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
`)
// Hasta la 1.0 el voto era -1, 1 o 2; ahora son estrellas de 1 a 5.
if (db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = 'gusto'").get()) {
  db.exec(`BEGIN; ALTER TABLE items ADD COLUMN estrellas INTEGER; ALTER TABLE items ADD COLUMN opinion TEXT;
    UPDATE items SET estrellas = CASE gusto WHEN 2 THEN 5 WHEN 1 THEN 4 WHEN -1 THEN 2 END; ALTER TABLE items DROP COLUMN gusto; COMMIT`)
}
if (!db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = 'en'").get()) db.exec('ALTER TABLE items ADD COLUMN en TEXT')
const q = {}
const sql = (s) => (q[s] ??= db.prepare(s))
const ajuste = (k) => sql('SELECT valor FROM ajustes WHERE clave = ?').get(k)?.valor
const ponerAjuste = (k, v) => sql('INSERT INTO ajustes VALUES (?,?) ON CONFLICT DO UPDATE SET valor = excluded.valor').run(k, String(v))
const enTransaccion = (f) => { db.exec('BEGIN'); try { const r = f(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e } }

// Con esto la app reconoce a su PC aunque el router le cambie la dirección, y no la confunde con la de otra persona.
if (!ajuste('id')) ponerAjuste('id', crypto.randomUUID())
const ID = ajuste('id')

// ---------- Fichas y sagas ----------
const fichas = new Map(sql('SELECT ref, datos, al FROM fichas').all().map((r) => [r.ref, { ...JSON.parse(r.datos), al: r.al }]))
function guardarFicha(f) {
  const al = Date.now()
  // Los animes de una saga se piden sin recomendaciones: no borrar las que ya había.
  if (!f.recos?.length && fichas.get(f.ref)?.recos?.length) f.recos = fichas.get(f.ref).recos
  fichas.set(f.ref, { ...f, al })
  sql('INSERT INTO fichas VALUES (?,?,?) ON CONFLICT DO UPDATE SET datos = excluded.datos, al = excluded.al').run(f.ref, JSON.stringify(f), al)
}

/** Refs de la saga (precuelas y secuelas en cadena). Devuelve también las que aún no se han pedido. */
function saga(ref) {
  const vistas = new Set([ref]), cola = [ref], faltan = []
  while (cola.length && vistas.size < 60) {
    const r = cola.shift(), f = fichas.get(r)
    if (!f) { faltan.push(r); continue }
    for (const s of f.saga ?? []) if (!vistas.has(s.ref)) { vistas.add(s.ref); cola.push(s.ref) }
  }
  return { refs: [...vistas], faltan }
}
async function traerSagas(refs) {
  for (let vuelta = 0; vuelta < 12; vuelta++) {
    const faltan = [...new Set(refs.filter((r) => r.startsWith('a')).flatMap((r) => saga(r).faltan))]
    if (!faltan.length) return
    const nuevas = await F.animes(faltan)
    nuevas.forEach(guardarFicha)
    // Un id que AniList ya no publica no debe pedirse en cada vuelta.
    for (const r of faltan) if (!nuevas.some((n) => n.ref === r)) fichas.set(r, { ref: r, tipo: 'anime', estado: 'cancelada', saga: [], al: Date.now() })
  }
}
const noticias = new Map(sql('SELECT parte, datos FROM noticias').all().map((r) => [r.parte, JSON.parse(r.datos)]))
// Un especial largo en la cadena es continuación (el final de Attack on Titan); los cortos son extras.
const DE_SAGA = new Set(['TV', 'TV_SHORT', 'ONA', 'MOVIE', null, undefined])
function partesDe(ref) {
  const f = fichas.get(ref)
  if (!f) return []
  if (f.partes) return f.partes.map((p) => (p.estado === 'por_estrenar' ? { ...p, anuncio: { trailer: null, oficial: [], noticias: noticias.get(p.id) ?? null } } : p))
  const lista = saga(ref).refs.map((r) => fichas.get(r)).filter((x) => x?.titulo && x.estado !== 'cancelada' && (x.ref === ref || DE_SAGA.has(x.formato) || (x.formato === 'SPECIAL' && x.min >= 40)))
    .sort((a, b) => a.estreno.orden - b.estreno.orden)
  let n = 0
  return lista.map((x) => ({
    // Entre una revisión y otra, la hora del próximo capítulo ya dice si salió.
    id: x.ref, titulo: x.titulo, eps: x.eps, emitidos: x.proximo && x.proximo.en <= Date.now() ? x.proximo.n : x.emitidos ?? x.eps, min: x.min, estado: x.estado, estreno: x.estreno, proximo: x.proximo, formato: x.formato, portada: x.portada,
    ...(x.estado === 'por_estrenar' && { anuncio: { trailer: x.trailer, oficial: x.oficial ?? [], noticias: noticias.get(x.ref) ?? null } }),
    nombre: x.formato === 'MOVIE' ? 'Película' : x.formato === 'SPECIAL' ? 'Especial' : x.formato === 'OVA' ? 'OVA' : `Temporada ${++n}`,
  }))
}

// ---------- Dónde verlo ----------
const donde = new Map(sql('SELECT * FROM donde').all().map((r) => [r.ref, { ...JSON.parse(r.datos), al: r.al }]))
function guardarDonde(ref, d, al = Date.now()) {
  donde.set(ref, { ...d, al })
  sql('INSERT INTO donde VALUES (?,?,?) ON CONFLICT DO UPDATE SET datos = excluded.datos, al = excluded.al').run(ref, JSON.stringify(d), al)
}
/**
 * Los catálogos cambian: cada título se vuelve a mirar una vez al mes, de a pocos por hora y despacio.
 * Si JustWatch rechaza la consulta, se deja de preguntar por dos días y se conserva lo que ya se sabía.
 */
const dondeEnPausa = () => Date.now() < (+ajuste('dondePausa') || 0)
const dondeFallo = (e) => { console.error('dónde ver', e.message); if ([401, 403, 429].includes(e.status)) ponerAjuste('dondePausa', Date.now() + 2 * DIA) }
async function mirarDonde(f) {
  if (dondeEnPausa()) return
  await F.dondeVer(f).then((d) => guardarDonde(f.ref, d ?? { donde: null }), dondeFallo)
}
let mirando = null
const sinSuerte = new Set()   // recomendaciones que no aparecen por su nombre: se buscan a fondo solo si las abres
const revisarDonde = () => (mirando ??= (async () => {
  const pausa = () => new Promise((r) => setTimeout(r, 5000)), viejo = (d) => !(d?.al > Date.now() - 30 * DIA)
  const mias = sql('SELECT ref FROM items WHERE ref IS NOT NULL').all().map((r) => fichas.get(r.ref)).filter((f) => f?.titulo)
  // Lo guardado antes de la 1.7 no traía el nombre en español ni las imágenes. Primero el cine, que es donde se ve el nombre.
  const faltan = mias.filter((f) => { const d = donde.get(f.ref); return viejo(d) || (d.donde && (d.titulo === undefined || (f.tipo === 'anime' && d.esp === undefined))) }).sort((a, b) => (a.tipo === 'anime') - (b.tipo === 'anime'))
  const nuevas = recos ? ['pelicula', 'serie', 'anime'].flatMap((t) => recos.lista.filter((f) => f.tipo === t).slice(0, 40)).map((f) => catalogo().find((x) => x.ref === f.ref)).filter((f) => f && !donde.has(f.ref) && !sinSuerte.has(f.ref)) : []
  const cola = [...faltan, ...nuevas].slice(0, 320), aFondo = []
  for (let k = 0; k < cola.length; k += 8) {
    if (dondeEnPausa()) return
    const lote = cola.slice(k, k + 8), l = await F.dondeVerVarios(lote).catch((e) => { dondeFallo(e); return null })
    if (!l) return
    lote.forEach((f, n) => {
      const d = donde.get(f.ref)
      if (l[n]) guardarDonde(f.ref, l[n])
      else if (!faltan.includes(f)) sinSuerte.add(f.ref)
      else if (viejo(d)) aFondo.push(f)
      else guardarDonde(f.ref, { donde: d.donde, sinopsis: d.sinopsis, imagenes: d.imagenes, titulo: d.titulo ?? null, esp: null }, d.al)
    })
    recosAl = 0
    await pausa()
  }
  for (const f of aFondo.slice(0, 15)) { if (dondeEnPausa()) break; await mirarDonde(f); await pausa() }
  const sinNombre = mias.filter((f) => f.tipo !== 'anime' && donde.has(f.ref) && !donde.get(f.ref).titulo && !donde.get(f.ref).wd).slice(0, 200)
  if (!sinNombre.length) return
  const nombres = await F.nombresWikidata(sinNombre.map((f) => f.ref))
  for (const { ref } of sinNombre) { const { al, ...d } = donde.get(ref); guardarDonde(ref, { ...d, titulo: nombres.get(ref) ?? null, wd: true }, al) }
})().finally(() => { mirando = null }))

// ---------- Qué se anunció y dónde ----------
/** Con qué se reconoce la noticia de una entrega que aún no sale. */
function pistasDe(ref, p) {
  const f = fichas.get(p.id), previa = f?.saga?.filter((s) => s.r === 'PREQUEL').map((s) => fichas.get(s.ref)).find((x) => x?.titulo)
  const suyos = f?.nombres ?? [p.titulo ?? ''], raiz = previa?.nombres ?? (f ? [] : fichas.get(ref).nombres ?? [fichas.get(ref).titulo])
  const nombres = nombresBase([...suyos, ...raiz]), dePrevia = new Set(raiz.flatMap((n) => normal(n).split(/[^a-z0-9]+/)))
  const salidas = partesDe(ref).filter((x) => x.estado !== 'por_estrenar')
  return {
    nombres, numero: suyos.map(temporadaDe).find(Boolean) ?? (f ? null : temporadaDe(p.nombre)), pelicula: p.formato === 'MOVIE', primera: !previa && !salidas.length,
    // Lo que distingue a esta entrega de las demás: «Terraforming», «Final».
    propias: previa ? [...new Set([f.titulo, f.original].flatMap((n) => normal(n).split(/[^a-z0-9]+/)).filter((x) => x.length > 4 && !dePrevia.has(x) && !['season', 'movie'].includes(x)))] : [],
    desde: previa?.estreno?.orden < 99999999 ? Date.UTC(Math.floor(previa.estreno.orden / 1e4), Math.max(0, Math.floor(previa.estreno.orden / 100) % 100 - 1), 1) : 0,
    busca: (previa?.titulo ?? (f ? f.titulo : fichas.get(ref).titulo)).replace(/\b(season|part|cour) ?\d+.*/i, '').split(/:\s/)[0].trim(),
  }
}
async function revisarNoticias() {
  if (Date.now() < (+ajuste('noticiasPausa') || 0)) return   // pidió ir más despacio
  const refs = sql("SELECT ref FROM items WHERE ref IS NOT NULL AND estado <> 'abandonado'").all().map((r) => r.ref)
  const faltan = refs.flatMap((r) => partesDe(r).filter((p) => p.estado === 'por_estrenar').map((p) => [r, p]))
  // Las fichas guardadas antes de esta función no traían las cuentas oficiales.
  const viejas = [...new Set(faltan.map(([, p]) => p.id).filter((id) => fichas.get(id)?.tipo === 'anime' && !fichas.get(id).oficial))]
  for (const f of viejas.length ? await F.animes(viejas) : []) guardarFicha(f)
  for (const [ref, p] of faltan) {
    const al = sql('SELECT al FROM noticias WHERE parte = ?').get(p.id)?.al ?? 0
    // Una vez por semana; si aún no hay noticia, cada dos días.
    if (Date.now() - al < (noticias.get(p.id)?.length ? 7 : 2) * DIA) continue
    const o = pistasDe(ref, p), q = o.pelicula ? 'película' : o.numero ? `temporada ${o.numero}` : o.propias.length ? o.propias.join(' ') : 'anime anuncio'
    // Con nombre propio («Dr. STONE: Terraforming») se busca tal cual; el de la temporada anterior desviaría la búsqueda.
    let l = elegirNoticias(await buscarNoticias(o.propias.length && !o.numero && !o.pelicula ? fichas.get(p.id).titulo.replace(/[.:]+/g, ' ') : `${o.busca} ${q}`), o)
    if (!l.length) { await new Promise((r) => setTimeout(r, 3000)); l = elegirNoticias(await buscarNoticias(`${o.busca} ${o.pelicula ? 'anime película' : 'anime nueva temporada anuncia'}`), o) }
    l = l.map(({ titulo, medio, url, en, anuncio }) => ({ titulo, medio, url, en, anuncio }))
    // Si esta vez no sale nada, se conserva lo que ya se había encontrado.
    if (!l.length) l = noticias.get(p.id) ?? []
    noticias.set(p.id, l)
    sql('INSERT INTO noticias VALUES (?,?,?) ON CONFLICT DO UPDATE SET datos = excluded.datos, al = excluded.al').run(p.id, JSON.stringify(l), Date.now())
    await new Promise((r) => setTimeout(r, 3000))
  }
}

// ---------- Identificar lo que se anota ----------
// Regla: nada entra como identificado sin una ficha real y un parecido claro; si no, queda con candidatos para elegir.
async function buscar(texto, tipo) {
  const { titulo, anio } = leerNota(texto)
  const listas = await Promise.all([
    !tipo || tipo === 'anime' ? F.buscarAnime(titulo) : [],
    !tipo || tipo !== 'anime' ? F.buscarCine(titulo) : [],
  ])
  let r = elegir(texto, listas.flat())
  if (!r.seguro && (!tipo || tipo === 'anime')) {
    const mas = await F.buscarAnimeConFaltas(titulo).catch(() => [])
    r = elegir(texto, [...listas.flat(), ...mas.filter((m) => !listas[0].some((x) => x.ref === m.ref))])
  }
  // IMDb reconoce títulos en español aunque conteste en inglés; con el año a favor es fiable.
  if (!r.seguro && tipo && tipo !== 'anime') {
    const p = r.lista.find((x) => x.primero)
    if (p && anio && p.anio === anio) r.seguro = p
  }
  return r
}
async function traerFicha(ref, tipo) {
  if (fichas.has(ref) && fichas.get(ref).titulo && (!ref.startsWith('a') || fichas.get(ref).recos?.length)) return fichas.get(ref)
  const f = ref.startsWith('a') ? (await F.animes([ref], { recos: true }))[0] : await F.cine(ref, tipo)
  if (!f) throw new Error('No hay ficha para ese título')
  guardarFicha(f)
  await traerSagas([f.ref])
  return fichas.get(ref)
}
/** El título al que ya pertenece esa ficha (la misma, u otra temporada de la misma saga). */
function duenioDe(ref, salvo) {
  const refs = new Set(ref.startsWith('a') ? saga(ref).refs : [ref])
  return sql('SELECT * FROM items WHERE ref IS NOT NULL AND uid <> ?').all(salvo ?? '').find((i) => refs.has(i.ref))
}
function marcarVistoTodo(uid, ref, hasta) {
  const ps = partesDe(ref).filter((p) => p.estado === 'emitida'), corte = hasta ? ps.filter((p) => /^Temporada/.test(p.nombre)).slice(0, hasta).map((p) => p.id) : null
  for (const p of ps) if (!corte || corte.includes(p.id)) sql('INSERT OR IGNORE INTO vistas VALUES (?,?)').run(uid, String(p.id))
  const aire = partesDe(ref).find((p) => p.estado === 'en_emision')
  if (aire && !hasta) sql('UPDATE items SET ep = ? WHERE uid = ?').run(aire.emitidos ?? 0, uid)
}
function marcarHasta(it, ref) {
  const { uid } = it
  const partes = partesDe(ref)
  if (!partes.length) return sql("UPDATE items SET estado = 'visto' WHERE uid = ?").run(uid)
  const r = vistoHasta(partes, ref, sql('SELECT parte FROM vistas WHERE uid = ?').all(uid).map((v) => v.parte), it)
  for (const v of r.vistas) sql('INSERT OR IGNORE INTO vistas VALUES (?,?)').run(uid, v)
  sql('UPDATE items SET ep = ?, en = ?, estado = ? WHERE uid = ?').run(r.ep, r.en, r.estado, uid)
}
// Lo recién anotado que resultó ser algo que ya tenías: la pantalla puede seguir usando el uid nuevo.
const fusiones = new Map()
async function asignar(uid, ref, tipo) {
  const f = await traerFicha(ref, tipo)
  const it = sql('SELECT * FROM items WHERE uid = ?').get(uid)
  if (!it) return null
  sql('INSERT INTO alias VALUES (?,?,?) ON CONFLICT DO UPDATE SET ref = excluded.ref, tipo = excluded.tipo').run(normal(it.nota), f.ref, f.tipo)
  const otro = duenioDe(f.ref, uid)
  if (otro) {
    // Ya lo tenías (con otro nombre o por otra temporada): se queda el de antes, con lo visto de los dos.
    enTransaccion(() => {
      if (it.estado === 'visto') marcarHasta(otro, f.ref)
      if (it.estado === 'viendo') OPS.estado({ uid: otro.uid, estado: 'viendo' })
      sql('UPDATE items SET cambiado = ? WHERE uid = ?').run(Date.now(), otro.uid)
      if (it.estrellas) sql('UPDATE items SET estrellas = ?, opinion = COALESCE(?, opinion) WHERE uid = ?').run(it.estrellas, it.opinion, otro.uid)
      sql('DELETE FROM items WHERE uid = ?').run(uid)
    })
    fusiones.set(uid, otro.uid)
    return { ...otro, yaEstaba: true }
  }
  enTransaccion(() => {
    sql('UPDATE items SET ref = ?, tipo = ?, candidatos = NULL, buscado = ? WHERE uid = ?').run(f.ref, f.tipo, Date.now(), uid)
    if (it.estado === 'visto') marcarHasta({ uid }, f.ref)
  })
  if (!donde.has(f.ref)) mirarDonde(f)   // sin esperar: la pantalla pregunta por las temporadas, no por las plataformas
  return sql('SELECT * FROM items WHERE uid = ?').get(uid)
}
let identificando = null
function identificarPendientes() {
  return (identificando ??= (async () => {
    // Sin candidatos y nunca buscado, o buscado sin red. Lo que ya tiene candidatos espera a Edgar.
    for (let it; (it = sql('SELECT * FROM items WHERE ref IS NULL AND buscado IS NULL ORDER BY creado LIMIT 1').get());) {
      try {
        const a = sql('SELECT * FROM alias WHERE texto = ?').get(normal(it.nota))
        const r = a ? { seguro: a, lista: [] } : await buscar(it.nota, it.tipo)
        if (r.seguro) await asignar(it.uid, r.seguro.ref, r.seguro.tipo)
        else sql('UPDATE items SET candidatos = ?, buscado = ? WHERE uid = ?').run(JSON.stringify(r.lista.slice(0, 6).map(({ nombres, primero, votos, ...c }) => c)), Date.now(), it.uid)
      } catch (e) { console.error('identificar', it.nota, e.message); break }   // sin red: se reintenta en la próxima pasada
    }
  })().finally(() => { identificando = null }))
}

// ---------- Cambios (web y app mandan la misma lista de operaciones) ----------
const ESTADOS = new Set(['pendiente', 'viendo', 'visto', 'abandonado'])
const TIPOS = new Set(['anime', 'pelicula', 'serie'])
const texto = (x, max = 200) => { if (typeof x !== 'string' || !x.trim() || x.length > max) throw new Error('Texto no válido'); return x.trim() }
const OPS = {
  agregar({ uid, nota, tipo, estado, ref }) {
    texto(uid, 60)
    if (ref != null && !/^(a\d+|tt\d+)$/.test(ref)) throw new Error('Ref no válida')
    sql('INSERT OR IGNORE INTO items (uid, nota, tipo, estado, creado, cambiado) VALUES (?,?,?,?,?,?)')
      .run(uid, texto(nota), TIPOS.has(tipo) ? tipo : null, ESTADOS.has(estado) ? estado : 'pendiente', Date.now(), Date.now())
    // Elegido de la lista de resultados: no hay nada que adivinar.
    if (ref) sql('INSERT INTO alias VALUES (?,?,?) ON CONFLICT DO UPDATE SET ref = excluded.ref, tipo = excluded.tipo').run(normal(nota), ref, TIPOS.has(tipo) ? tipo : 'anime')
  },
  estado({ uid, estado }) {
    if (!ESTADOS.has(estado)) throw new Error('Estado no válido')
    const it = sql('SELECT * FROM items WHERE uid = ?').get(uid)
    if (!it) return
    if (estado === 'pendiente') { sql('DELETE FROM vistas WHERE uid = ?').run(uid); sql('UPDATE items SET ep = 0, en = NULL WHERE uid = ?').run(uid) }
    if (estado === 'visto' && it.ref) marcarVistoTodo(uid, it.ref)
    if (estado === 'viendo' && it.ref) {
      const vs = sql('SELECT parte FROM vistas WHERE uid = ?').all(uid).map((v) => v.parte), r = reabrir(partesDe(it.ref), vs, it.ep, it.en)
      for (const v of vs) if (!r.vistas.includes(v)) sql('DELETE FROM vistas WHERE uid = ? AND parte = ?').run(uid, v)
      sql('UPDATE items SET ep = ?, en = ? WHERE uid = ?').run(r.ep, r.en, uid)
    }
    sql('UPDATE items SET estado = ? WHERE uid = ?').run(estado, uid)
  },
  parte({ uid, parte, vista }) {
    const it = sql('SELECT * FROM items WHERE uid = ?').get(uid)
    if (!it) return
    const r = marcarParte(it, it.ref ? partesDe(it.ref) : [], sql('SELECT parte FROM vistas WHERE uid = ?').all(uid).map((v) => v.parte), String(parte), !!vista)
    if (vista) sql('INSERT OR IGNORE INTO vistas VALUES (?,?)').run(uid, texto(String(parte), 20))
    else sql('DELETE FROM vistas WHERE uid = ? AND parte = ?').run(uid, String(parte))
    sql('UPDATE items SET ep = ?, en = ?, estado = ? WHERE uid = ?').run(r.ep, r.en, r.estado, uid)
  },
  ep({ uid, n, parte }) {
    if (!Number.isInteger(n) || n < 0 || n > 5000) throw new Error('Capítulo no válido')
    const it = sql('SELECT * FROM items WHERE uid = ?').get(uid)
    if (!it) return
    const ps = it.ref ? partesDe(it.ref) : [], vs = sql('SELECT parte FROM vistas WHERE uid = ?').all(uid).map((v) => v.parte)
    // Las versiones anteriores de la app no dicen de qué temporada es el capítulo: es de la que mostraban.
    // Si todavía no se conocen sus temporadas, se recuerda la que dijo.
    const en = ps.some((p) => p.id === parte) || (!ps.length && typeof parte === 'string' && parte.length < 20) ? parte : enQueVas(it, ps, vs).sigue
    sql('UPDATE items SET ep = ?, en = ?, estado = ? WHERE uid = ?').run(n, en, parte && !n ? 'viendo' : segunEp(ps, vs, n, en), uid)
  },
  calificar({ uid, estrellas, opinion }) {
    if (estrellas !== null && ![1, 2, 3, 4, 5].includes(estrellas)) throw new Error('Calificación no válida')
    sql('UPDATE items SET estrellas = ?, opinion = ? WHERE uid = ?').run(estrellas, opinion?.trim() ? texto(opinion, 1000) : null, uid)
  },
  borrar({ uid }) { sql('DELETE FROM items WHERE uid = ?').run(uid); sql('DELETE FROM vistas WHERE uid = ?').run(uid) },
  renombrar({ uid, nota, tipo }) { sql('UPDATE items SET nota = ?, tipo = ?, candidatos = NULL, buscado = NULL WHERE uid = ? AND ref IS NULL').run(texto(nota), TIPOS.has(tipo) ? tipo : null, uid) },
  plataformas({ lista }) {
    if (!Array.isArray(lista) || lista.length > 60) throw new Error('Lista no válida')
    ponerAjuste('plataformas', JSON.stringify([...new Set(lista.map((x) => texto(x, 60)))]))
  },
  descartar({ ref }) { sql('INSERT OR IGNORE INTO descartes VALUES (?,?)').run(texto(ref, 20), Date.now()) },
}
/** Cada operación lleva un id propio: si el celular la manda dos veces, la segunda no hace nada. */
async function aplicar(cambios) {
  if (!Array.isArray(cambios) || cambios.length > 2000) throw new Error('Lista de cambios no válida')
  const errores = []
  for (const c of cambios) {
    if (typeof c?.op !== 'string' || typeof c.id !== 'string' || sql('SELECT 1 FROM hechas WHERE op = ?').get(c.id)) continue
    if (fusiones.has(c.uid)) c.uid = fusiones.get(c.uid)
    try {
      if (c.op === 'identificar') await asignar(c.uid, c.ref, c.tipo)
      else if (Object.hasOwn(OPS, c.op)) enTransaccion(() => { OPS[c.op](c); if (c.uid) sql('UPDATE items SET cambiado = ? WHERE uid = ?').run(Date.now(), c.uid) })
      else throw new Error('Operación desconocida')
      sql('INSERT OR IGNORE INTO hechas VALUES (?,?)').run(c.id, Date.now())
    } catch (e) { errores.push({ id: c.id, op: c.op, error: e.message, reintentar: c.op === 'identificar' }) }
  }
  recosAl = 0
  return errores
}

// ---------- Lo que se manda a la pantalla ----------
const breve = (f) => f && ({
  ref: f.ref, tipo: f.tipo, titulo: f.titulo, original: f.original, nombres: f.nombres, anio: f.anio, portada: f.portada, fondo: f.fondo, sinopsis: f.sinopsis,
  generos: f.generos, temas: f.temas, equipo: f.equipo, nota: f.nota, eps: f.eps, min: f.min, formato: f.formato, adulto: f.adulto, trailer: f.trailer, capturas: f.capturas, enlaces: f.enlaces,
  ...enEspanol(f, donde.get(f.ref)),
})
/** En cine el nombre pasa a ser el español; en anime se añade, porque se los conoce por el inglés o el japonés. */
function enEspanol(f, d) {
  if (!d) return
  const espanol = f.tipo === 'anime' ? nombreEspanol(f, d.titulo, d.esp) : null
  const suyas = (f.capturas ?? []).filter((c) => !c.includes('i.ytimg')), capturas = [...suyas, ...(d.imagenes ?? [])]
  return {
    donde: d.donde, ...(d.sinopsis && { sinopsis: d.sinopsis, es: true }), ...(capturas.length && { capturas }),
    ...(d.titulo && { nombres: [...new Set([...f.nombres, d.titulo, espanol].filter(Boolean))], ...(f.tipo === 'anime' ? { espanol } : { titulo: d.titulo, original: f.titulo }) }),
  }
}
function estadoCompleto() {
  const vistas = Map.groupBy(sql('SELECT * FROM vistas').all(), (v) => v.uid)
  const items = sql('SELECT * FROM items ORDER BY creado DESC').all().map((it) => {
    const partes = it.ref ? partesDe(it.ref) : []
    const vs = (vistas.get(it.uid) ?? []).map((v) => v.parte)
    return {
      uid: it.uid, nota: it.nota, tipo: it.tipo, estrellas: it.estrellas, opinion: it.opinion, creado: it.creado, cambiado: it.cambiado, ref: it.ref,
      candidatos: it.candidatos ? JSON.parse(it.candidatos) : null, buscado: !!it.buscado, base: { estado: it.estado, ep: it.ep, en: it.en },
      ficha: breve(fichas.get(it.ref)), partes, vistas: vs, ...enQueVas(it, partes, vs),
    }
  })
  const p = perfilActual(items)
  for (const i of items) if (i.ficha) { const r = puntuar(i.ficha, p[mundo(i.ficha)]); i.afin = +r.puntos.toFixed(2); i.porque = r.porque }
  return { ahora: Date.now(), revisado: +ajuste('revisado') || null, mias: JSON.parse(ajuste('plataformas') ?? '[]'), pais: F.PAIS, items }
}
let fondoCache = null
const catalogo = () => (fondoCache ??= sql('SELECT datos FROM catalogo').all().map((r) => JSON.parse(r.datos)))
// Dos perfiles: que te guste la comedia romántica en anime no dice nada de las películas que buscas.
const mundo = (f) => (f.tipo === 'anime' ? 'anime' : 'cine')
const perfilActual = (items) => Object.fromEntries(['anime', 'cine'].map((m) => [m, perfil(
  items.filter((i) => i.ficha && mundo(i.ficha) === m).map((i) => ({ ficha: i.ficha, peso: pesoGusto(i) })),
  catalogo().filter((f) => mundo(f) === m),
)]))

/** Lo que no tienes anotado ni descartaste, puntuado según tus gustos. */
function puntuarNuevos(fuente, esContinuacion = (f) => (f.saga ?? []).some((s) => s.r === 'PREQUEL')) {
  const { items } = estadoCompleto(), p = perfilActual(items)
  const mios = new Set(items.flatMap((i) => (i.ref ? (i.ref.startsWith('a') ? saga(i.ref).refs : [i.ref]) : [])))
  const fuera = new Set(sql('SELECT ref FROM descartes').all().map((r) => r.ref))
  // Voz de la comunidad: «a quien le gustó X le gustó Y», pesada por lo que a ti te pareció X.
  const eco = new Map()
  for (const i of items) {
    const w = pesoGusto(i), rs = fichas.get(i.ref)?.recos ?? []
    const max = Math.max(1, ...rs.map(([, r]) => r))
    for (const [ref, r] of rs) { const e = eco.get(ref) ?? { s: 0, de: null, m: 0 }; const x = w * (r / max); e.s += x; if (x > e.m) { e.m = x; e.de = i.ficha.titulo } eco.set(ref, e) }
  }
  return fuente.filter((f) => !mios.has(f.ref) && !fuera.has(f.ref) && !f.adulto && f.estado !== 'cancelada' && !esContinuacion(f)).map((f) => {
    const { puntos, porque } = puntuar(f, p[mundo(f)]), e = eco.get(f.ref)
    return { ...breve(f), minutos: (f.tipo === 'pelicula' ? 1 : f.eps ?? 0) * (f.min ?? 0), puntos: puntos + (e ? 1.2 * Math.tanh(e.s) : 0), porque, por: e?.m > 0.3 ? e.de : null }
  }).sort((a, b) => b.puntos - a.puntos)
}
let recos = null, recosAl = 0
function paraTi(q) {
  if (!recos || Date.now() - recosAl > 6e5) {
    const p = perfilActual(estadoCompleto().items)
    const top = (m) => [...p[m]].filter(([r, x]) => x > 0 && !r.startsWith('d:')).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([r]) => r.slice(2))
    recos = { lista: puntuarNuevos(catalogo()), gustos: { anime: top('anime'), cine: top('cine') } }
    recosAl = Date.now()
    revisarDonde().catch((e) => console.error('dónde ver', e.message))
  }
  const pasan = recos.lista.filter((f) => cumple(f, q)), de = (t, n) => pasan.filter((f) => f.tipo === t).slice(0, n)
  return { anime: de('anime', 40), pelicula: de('pelicula', 40), serie: de('serie', 24), gustos: recos.gustos, facetas: facetas(recos.lista) }
}
/** Qué géneros y nombres se pueden elegir en el filtro, con cuántos títulos tiene cada uno. */
function facetas(lista) {
  const cuenta = (de, min) => { const m = new Map(); for (const f of lista) for (const x of de(f)) m.set(x, (m.get(x) ?? 0) + 1); return [...m].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]) }
  return { gen: cuenta((f) => [...f.generos, ...f.temas], 3), eq: cuenta((f) => f.equipo, 2).slice(0, 600) }
}
// Un estudio no estrena a diario: se recuerda una semana.
const estudios = new Map()
async function deEstudio(nombre) {
  const esAnime = [...fichas.values(), ...catalogo()].some((f) => f.tipo === 'anime' && f.equipo?.includes(nombre))
  if (esAnime && !(estudios.get(nombre)?.al > Date.now() - 7 * DIA)) {
    if (estudios.size > 200) estudios.clear()
    estudios.set(nombre, { al: Date.now(), obras: await F.obrasDeEstudio(nombre) })
  }
  const todas = new Map([...catalogo().filter((f) => f.equipo.includes(nombre)), ...(estudios.get(nombre)?.obras ?? [])].map((f) => [f.ref, f]))
  // Si el estudio tomó la serie ya empezada (MAPPA con Attack on Titan), se muestra desde donde entró.
  return puntuarNuevos([...todas.values()], (f) => (f.saga ?? []).some((s) => s.r === 'PREQUEL' && todas.has(s.ref))).slice(0, 60)
}

// ---------- Puesta al día ----------
let revisando = null
function revisar({ fuerza = false } = {}) {
  return (revisando ??= (async () => {
    await identificarPendientes()
    revisarDonde().catch((e) => console.error('dónde ver', e.message))   // va lento: no retrasa lo demás
    revisarNoticias().catch((e) => { console.error('noticias', e.message); if ([403, 429].includes(e.status)) ponerAjuste('noticiasPausa', Date.now() + DIA) })
    if (!fuerza && Date.now() - (+ajuste('revisado') || 0) < 20 * 36e5) return
    const refs = sql('SELECT ref, tipo FROM items WHERE ref IS NOT NULL').all()
    const mios = refs.filter((r) => r.ref.startsWith('a')).map((r) => r.ref)
    // Las recomendaciones y secuelas cambian poco, pero son pocas peticiones: se relee todo cada día.
    for (const f of await F.animes(mios, { recos: true })) guardarFicha(f)
    const resto = [...new Set(mios.flatMap((r) => saga(r).refs))].filter((r) => !mios.includes(r))
    for (const f of await F.animes(resto)) guardarFicha(f)
    await traerSagas(mios)
    for (const { ref, tipo } of refs.filter((r) => !r.ref.startsWith('a'))) {
      const v = fichas.get(ref)
      // Las películas ya estrenadas no cambian: una vez al mes basta.
      if (!fuerza && v && tipo === 'pelicula' && v.partes?.[0]?.estado === 'emitida' && Date.now() - v.al < 30 * DIA) continue
      const f = await F.cine(ref, tipo).catch(() => null)
      if (f) guardarFicha(f)
    }
    if (fuerza || Date.now() - (+ajuste('catalogado') || 0) > 7 * DIA) await actualizarCatalogo()
    // Lo que seguías capítulo a capítulo y ya terminó pasa a visto.
    for (const it of sql('SELECT * FROM items WHERE ep > 0 AND ref IS NOT NULL').all()) {
      const vs = sql('SELECT parte FROM vistas WHERE uid = ?').all(it.uid).map((v) => v.parte)
      // Del capítulo de la serie no se deduce nada sobre la película de antes.
      const faltan = partesDe(it.ref).filter((x) => x.estado !== 'por_estrenar' && !vs.includes(x.id)), p = faltan.find((x) => x.id === it.en) ?? faltan[0]
      if (p?.estado === 'emitida' && p.eps && it.ep >= p.eps) enTransaccion(() => OPS.parte({ uid: it.uid, parte: p.id, vista: true }))
    }
    ponerAjuste('revisado', Date.now())
    recosAl = 0
  })().catch((e) => console.error('revisar', e.message)).finally(() => { revisando = null }))
}
async function actualizarCatalogo() {
  const votos = new Map()
  for (const { ref } of sql('SELECT ref FROM items WHERE ref IS NOT NULL').all()) for (const [r, n] of fichas.get(ref)?.recos ?? []) votos.set(r, (votos.get(r) ?? 0) + Math.log1p(n))
  const mejores = [...votos].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([r]) => r)
  const [an, ci] = await Promise.all([F.animes(mejores), F.catalogoCine()])
  // La animación japonesa ya viene de AniList: aquí saldría repetida.
  const lista = [...an, ...ci.filter((f) => !(f.pais?.includes('Japan') && f.generos.includes('Animación')))]
  if (!lista.length) return
  enTransaccion(() => {
    db.exec('DELETE FROM catalogo')
    for (const f of lista) sql('INSERT OR REPLACE INTO catalogo VALUES (?,?)').run(f.ref, JSON.stringify(f))
  })
  fondoCache = null
  ponerAjuste('catalogado', Date.now())
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }
const PUBLICO = path.join(AQUI, 'public')
function responder(req, res, codigo, cuerpo, tipo = 'application/json; charset=utf-8', extra = {}) {
  let b = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo))
  const cab = { 'content-type': tipo, 'cache-control': 'no-cache', ...extra }
  if (b.length > 1400 && /text|json|javascript|svg/.test(tipo) && /gzip/.test(req.headers['accept-encoding'] ?? '')) { b = zlib.gzipSync(b); cab['content-encoding'] = 'gzip' }
  res.writeHead(codigo, { ...cab, 'content-length': b.length }).end(b)
}
const cuerpoDe = async (req) => {
  // Exigir JSON impide que otra página abierta en el navegador mande cambios con un formulario.
  if (!/^application\/json/.test(req.headers['content-type'] ?? '')) throw Object.assign(new Error('Se espera JSON'), { codigo: 415 })
  let s = ''
  for await (const t of req) { s += t; if (s.length > 2e6) throw Object.assign(new Error('Demasiado grande'), { codigo: 413 }) }
  return JSON.parse(s)
}
export const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  res.setHeader('x-que-ver', ID)
  try {
    if (req.headers['x-que-ver'] && req.headers['x-que-ver'] !== ID) return responder(req, res, 421, { error: 'Este no es tu servidor' })
    if (url.pathname === '/api/hola') return responder(req, res, 200, { nombre: os.hostname() })
    if (req.method === 'POST' && url.pathname === '/api/sync') {
      const { cambios } = await cuerpoDe(req)
      const errores = await aplicar(cambios)
      // Con pocas notas nuevas da tiempo a responder ya identificadas; si tarda, la pantalla vuelve a preguntar.
      await Promise.race([identificarPendientes(), new Promise((r) => setTimeout(r, 8000))])
      return responder(req, res, 200, { errores, fusiones: Object.fromEntries(fusiones), ...estadoCompleto() })
    }
    if (req.method === 'POST' && url.pathname === '/api/revisar') { await cuerpoDe(req); revisar({ fuerza: true }); return responder(req, res, 202, { ok: true }) }
    if (req.method !== 'GET') return responder(req, res, 405, { error: 'Método no permitido' })
    if (url.pathname === '/api/estado') return responder(req, res, 200, estadoCompleto())
    if (url.pathname === '/api/parati') return responder(req, res, 200, paraTi(filtroLimpio(JSON.parse(url.searchParams.get('f') ?? '{}'))))
    if (url.pathname === '/api/estudio') return responder(req, res, 200, await deEstudio(texto(url.searchParams.get('n'), 120)))
    // Lo que la app avisa con una notificación. La clave cambia con cada capítulo: así no repite avisos.
    if (url.pathname === '/api/novedades') {
      return responder(req, res, 200, estadoCompleto().items.filter((i) => i.nueva).map((i) => {
        const p = i.partes.find((x) => x.id === i.sigue)
        return { clave: `${i.uid}:${p.id}:${i.caps ? p.emitidos : ''}`, titulo: i.ficha.titulo, texto: i.caps ? `${i.caps === 1 ? 'Salió 1 capítulo nuevo' : `Salieron ${i.caps} capítulos nuevos`}` : `Ya puedes ver: ${p.nombre}` }
      }))
    }
    if (url.pathname === '/api/donde') {
      const f = fichas.get(url.searchParams.get('ref')) ?? catalogo().find((x) => x.ref === url.searchParams.get('ref')) ?? [...estudios.values()].flatMap((e) => e.obras).find((x) => x.ref === url.searchParams.get('ref'))
      if (!f) return responder(req, res, 404, { error: 'No conozco ese título' })
      if (!donde.has(f.ref)) await mirarDonde(f)
      return responder(req, res, 200, enEspanol(f, donde.get(f.ref)) ?? { sinDonde: true })
    }
    if (url.pathname === '/api/buscar') {
      const t = texto(url.searchParams.get('q')), tipo = url.searchParams.get('tipo')
      const { lista } = await buscar(t, TIPOS.has(tipo) ? tipo : null)
      return responder(req, res, 200, lista.filter((c) => c.p > 0.25 || c.primero).slice(0, 12).map(({ nombres, primero, votos, ...c }) => ({ ...c, tengo: fichas.has(c.ref) ? duenioDe(c.ref)?.uid ?? null : null })))
    }
    const archivo = path.join(PUBLICO, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname))
    if (!archivo.startsWith(PUBLICO + path.sep) || !fs.existsSync(archivo) || !fs.statSync(archivo).isFile()) return responder(req, res, 404, 'No existe', 'text/plain; charset=utf-8')
    responder(req, res, 200, fs.readFileSync(archivo), MIME[path.extname(archivo)] ?? 'application/octet-stream')
  } catch (e) {
    console.error(req.method, url.pathname, e.message)
    if (!res.headersSent) responder(req, res, e.codigo ?? (e instanceof SyntaxError || /no válid/.test(e.message) ? 400 : 502), { error: e.message })
  }
})
export { db, pistasDe, revisar, identificarPendientes, estadoCompleto, buscar, asignar }

if (process.argv[1] === import.meta.filename || process.env.pm_id !== undefined) {
  servidor.listen(PUERTO, () => console.log(`Qué ver en http://localhost:${PUERTO}`))
  revisar()
  setInterval(revisar, 36e5)
}
