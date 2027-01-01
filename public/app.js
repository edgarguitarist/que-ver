import { acomodar, anteriores, coincide, cumple, enPausa, enQueVas, filtroLimpio, marcarParte, marcasHasta, motivosDe, normal, reabrir, segunEp, temporada, vistoHasta } from './nucleo.js'

// ---------- Conexión: fetch en la web; en la app de Android, el puente nativo (sin límites de red local) ----------
const nativo = window.Nativo
const esperando = new Map()
window.alResponder = (id, codigo, texto) => { const p = esperando.get(id); esperando.delete(id); codigo >= 200 && codigo < 300 ? p?.ok(texto) : p?.mal(new Error(codigo ? `El servidor respondió ${codigo}` : 'Sin conexión')) }
async function pedir(ruta, cuerpo) {
  if (nativo) {
    const id = crypto.randomUUID()
    return JSON.parse(await new Promise((ok, mal) => { esperando.set(id, { ok, mal }); nativo.pedir(id, cuerpo ? 'POST' : 'GET', ruta, cuerpo ? JSON.stringify(cuerpo) : '') }))
  }
  const r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}`)
  return r.json()
}

// ---------- Estado: copia local para abrir sin red, y cola de cambios por mandar ----------
const leer = (k, x) => { try { return JSON.parse(localStorage.getItem(k)) ?? x } catch { return x } }
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { console.warn('sin espacio local', e) } }
let datos = leer('datos', { items: [], revisado: null })
let cola = leer('cola', [])
let recos = leer('recos', null), recosDeAntes = true   // las guardadas de la última vez: valen hasta hablar con la PC
let enLinea = null, mandando = false, cargado = datos.items.length > 0
const id = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`   // en http de red local no hay randomUUID

const recalcular = (i) => Object.assign(i, enQueVas(i.base, i.partes, i.vistas))
// Lo mismo que hace el servidor, para que la pantalla responda al instante; su respuesta lo reemplaza.
const LOCAL = {
  agregar: (c) => datos.items.some((i) => i.uid === c.uid) || datos.items.unshift(recalcular({ uid: c.uid, nota: c.nota, tipo: c.tipo, estrellas: null, opinion: null, creado: Date.now(), base: { estado: c.estado ?? 'pendiente', ep: 0 }, partes: [], vistas: [], ficha: c.ficha, porque: [] })),
  estado: (c, i) => {
    i.base.estado = c.estado
    if (c.estado === 'pendiente') { i.vistas = []; i.base.ep = 0; i.base.en = null }
    if (c.estado === 'viendo' || c.estado === 'pausa') { const r = reabrir(i.partes, i.vistas, i.base.ep, i.base.en); i.vistas = r.vistas; i.base.ep = r.ep; i.base.en = r.en }
    if (c.estado === 'visto') { i.vistas = i.partes.filter((p) => p.estado === 'emitida').map((p) => p.id); i.base.ep = i.partes.find((p) => p.estado === 'en_emision')?.emitidos ?? 0 }
  },
  parte: (c, i) => { const { vistas, ...base } = marcarParte(i.base, i.partes, i.vistas, c.parte, c.vista); i.vistas = vistas; i.base = base },
  ep: (c, i) => { i.base = { estado: enPausa(i.base.estado, c.n ? segunEp(i.partes, i.vistas, c.n, c.parte) : 'viendo'), ep: c.n, en: c.parte } },
  calificar: (c, i) => { i.estrellas = c.estrellas; i.opinion = c.opinion || null; i.motivos = c.motivos ?? [] },
  borrar: (c) => { datos.items = datos.items.filter((i) => i.uid !== c.uid) },
  identificar: (c, i) => { i.candidatos = null; i.buscado = false },
  renombrar: (c, i) => { i.nota = c.nota; i.candidatos = null; i.buscado = false },
  descartar: () => {},
  carpeta: (c) => { datos.sueltos = (datos.sueltos ?? []).filter((s) => s.titulo !== c.nombre) },
  plataformas: (c) => { datos.mias = c.lista },
}
function aplicarLocal(c) {
  const i = datos.items.find((x) => x.uid === c.uid)
  if (!i && !['agregar', 'descartar', 'carpeta', 'plataformas'].includes(c.op)) return
  LOCAL[c.op](c, i)
  if (i) { i.cambiado = Date.now(); recalcular(i) }
}
function cambiar(op, x = {}) {
  const c = { op, id: id(), al: Date.now(), ...x }   // `al`: entre la PC y el celular gana lo que se hizo más tarde
  aplicarLocal(c)
  delete c.ficha
  cola.push(c); guardarCola(); guardar('datos', datos)
  pintar(); sincronizar()
}
function guardarCola() { guardar('cola', cola); nativo?.guardarCola(JSON.stringify(cola)) }

async function sincronizar() {
  if (mandando) return
  mandando = true
  let van = []
  try {
    van = [...cola]
    const r = van.length ? await pedir('/api/sync', { cambios: van, ahora: Date.now() }) : await pedir('/api/estado')
    // Un «identificar» que falló por red se guarda; los demás errores no se arreglan repitiendo.
    const repetir = new Set((r.errores ?? []).filter((e) => e.reintentar).map((e) => e.id))
    for (const e of r.errores ?? []) avisar(e.error)
    const mandadas = new Set(van.map((c) => c.id))
    cola = cola.filter((c) => !mandadas.has(c.id) || repetir.has(c.id))
    datos = { items: r.items, sueltos: r.sueltos, revisado: r.revisado, mias: r.mias, pais: r.pais, ahora: Date.now() }
    for (const [de, a] of Object.entries(r.fusiones ?? {})) seguirEn(de, a)
    cola.filter((c) => !mandadas.has(c.id)).forEach(aplicarLocal)
    // Estando en «Para ti» se deja lo que hay hasta tener lo nuevo: vaciarla te devolvía al principio en cada toque.
    if (van.length || recosDeAntes) { if (recosDeAntes && recos) recos.filtro = null; recosDeAntes = false; if (vista().v === 'parati') cargarRecos(); else recos = null }
    enLinea = true; cargado = true
    guardarCola(); guardar('datos', datos)
  } catch (e) { enLinea = false; if (!cargado) console.warn(e) } finally { mandando = false }
  pintar()
  if (enLinea && (cola.length || datos.items.some((i) => !i.ref && !i.buscado))) setTimeout(sincronizar, cola.some((c) => !van.includes(c)) ? 0 : vista().x?.startsWith('vas:') ? 1500 : 5000)   // lo hecho mientras tanto sale ya; lo que falló, más tarde
}
/** Lo recién anotado resultó ser algo que ya tenías: lo que esté abierto sigue con el de antes. */
function seguirEn(de, a) {
  for (const c of cola) if (c.uid === de) c.uid = a
  for (const c of resultados ?? []) if (c.tengo === de) c.tengo = a
  if (voto.uid === de) voto.uid = a
  if (vas.uid === de) vas.uid = a
  if (location.hash.includes(de)) history.replaceState(null, '', location.hash.replace(de, a))
}
async function cargarRecos() {
  const pedido = JSON.stringify(f.parati)
  try {
    const r = await pedir(`/api/parati?f=${encodeURIComponent(pedido)}`)
    // Con el mismo filtro, lo nuevo entra donde estaba lo que se fue: así se ve ahí mismo, y no al final de la lista.
    if (recos?.filtro === pedido) for (const t of Object.keys(TIPOS)) r[t] = acomodar(recos[t] ?? [], r[t], Date.now())
    recos = { ...r, filtro: pedido }; guardar('recos', recos)
  } catch { if (!recos) recos = { error: true } }
  pintar()
}

// ---------- Textos ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const ESTADOS = { pendiente: 'Por ver', viendo: 'Viendo', pausa: 'A medias', espera: 'Al día', visto: 'Terminados', abandonado: 'Dropeados' }
const TIPOS = { anime: 'Anime', pelicula: 'Películas', serie: 'Series' }
// Paradas de la barra de tiempo, en minutos; la última es «sin límite».
const TIEMPOS = [30, 60, 90, 120, 150, 180, 240, 330, 420, 600, 900, 1200, 1800, 3000, null]
const APODO = { 120: 'una peli', 330: 'una tarde', 900: 'un fin de semana' }
const ANIO = [1960, new Date().getFullYear() + 1]
const duracion = (m) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` }
const titulo = (i) => i.ficha?.titulo ?? i.nota
const parte = (i, pid) => i.partes.find((p) => p.id === pid)
const cuantas = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
const temporadas = (i) => i.partes.filter((p) => temporada(p) && p.estado !== 'por_estrenar').length
/** Naruto, Shippuden y Boruto no son «temporadas»: si alguna va por su nombre, se habla de partes. */
const unidad = (i) => (i.partes.every((p) => !temporada(p) || p.nombre.startsWith('Temporada')) ? 'temporada' : 'parte')
const COMUN = /^(Temporada \d+|Película|Especial|OVA)$/
const enFrase = (p) => (COMUN.test(p.nombre) ? p.nombre.toLowerCase() : p.nombre)
/** «12 caps × 24 min», de lo que toca ver. */
function medida(i) {
  if (i.tipo === 'pelicula') return i.ficha?.min ? duracion(i.ficha.min) : 'Película'
  const p = parte(i, i.sigue) ?? i.partes.find((x) => x.estado !== 'por_estrenar') ?? i.partes[0]
  if (!p) return i.ficha ? 'Sin estrenar' : ''
  const t = temporadas(i), eps = p.eps ?? p.emitidos
  return [eps && (p.formato === 'MOVIE' ? 'Película' : cuantas(eps, 'cap', 'caps')) + (p.min ? ` × ${p.min} min` : ''), t > 1 && `${t} ${unidad(i)}s`].filter(Boolean).join(' · ') || p.estreno.texto
}
const dias = (e) => { const s = String(e.orden), d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)); return Math.ceil((d - Date.now()) / 864e5) }
/** Cuándo sale, con la precisión que haya: día, mes, estación con sus meses o solo el año. */
function etiqueta(p) {
  const e = p.estreno, n = e.precision === 'dia' ? dias(e) : 0
  const t = e.precision === 'dia' ? `${n > 300 ? e.texto : e.texto.replace(/ \d{4}$/, '')}${n > 1 && n < 60 ? `, en ${n} días` : n === 1 ? ', mañana' : n === 0 ? ', hoy' : ''}`
    : e.precision === 'nada' ? 'Anunciada, sin fecha' : e.texto
  return `<span class="fecha">${esc(t)}</span>`
}
const ICONO = {
  flecha: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 4.500 7.500 7.500L9 19.500l-1.600-1.600 5.900-5.900-5.900-5.900z"/></svg>',
  estrella: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.500 2.900 6.100 6.700.9-4.900 4.600 1.200 6.700-5.900-3.300-5.900 3.300 1.200-6.700L2.400 9.500l6.700-.9z"/></svg>',
  tilde: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.500 18-6-6 2.100-2.100 3.900 3.900 9-9 2.100 2.100z"/></svg>',
  cerrar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 10.600 5.300-5.300 1.400 1.400-5.300 5.300 5.300 5.300-1.400 1.400-5.300-5.300-5.300 5.300-1.400-1.400 5.300-5.300-5.300-5.300 1.400-1.400z"/></svg>',
}
const CERRAR = `<button class="cerrar" data-a="cerrar" aria-label="Cerrar">${ICONO.cerrar}</button>`
// Las fuentes puntúan de 0 a 100; aquí se ve sobre 5, la misma escala de tus estrellas.
const decimal = (n) => (Math.round(n / 2) / 10).toFixed(1).replace('.', ',')
/** Nota del público (AniList o IMDb): una estrella y su número. Las cinco estrellas que se tocan son las tuyas. */
const nota = (x) => (x?.nota ? `<span class="nota" aria-label="Nota del público ${decimal(x.nota)} de 5">${ICONO.estrella}${decimal(x.nota)}</span>` : '')
// Si una imagen ya no existe, prueba la de respaldo y, si no, deja ver el nombre que hay debajo.
const imagen = (url, respaldo, clase = '') => (url ? `<img src="${esc(url)}" alt="" class="${clase}${/i\.ytimg/.test(url) ? ' yt' : ''}" loading="lazy" decoding="async" referrerpolicy="no-referrer"${respaldo && respaldo !== url ? ` data-r="${esc(respaldo)}"` : ''} onerror="if(this.dataset.r){this.src=this.dataset.r;this.removeAttribute('data-r')}else this.remove()">` : '')
const grande = (u) => u?.replace('metahub.space/poster/small/', 'metahub.space/poster/large/')
const enGrande = (u) => grande(u)?.replace(/(images\.justwatch\.com\/backdrop\/\d+\/)s\d+/, '$1s1920')
const apaisada = (x) => x?.capturas?.find((c) => !/i\.ytimg|justwatch/.test(c)) ?? x?.fondo ?? x?.capturas?.[1] ?? x?.capturas?.[0] ?? x?.portada
/** Todas las imágenes de una ficha, para verlas en grande y pasar de una a otra. La primera es la de arriba. */
const fotosDe = (x) => [...new Set([apaisada(x), ...(x.capturas ?? []), x.portada].filter(Boolean))]
const fecha = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' })
const enlace = (i) => `#${vista().v}/${encodeURIComponent(i.uid)}`
function abajo(i) {
  const s = parte(i, i.sigue)
  if (i.nueva && s) return `<span class="abajo nueva">${i.caps ? `+${cuantas(i.caps, 'cap', 'caps')}` : esc(s.nombre)}</span>`
  if (i.estado === 'espera' && s?.proximo) return `<span class="abajo">Cap. ${s.proximo.n}, ${fecha(s.proximo.en)}</span>`
  return i.ep && ['viendo', 'pausa'].includes(i.estado) ? `<span class="abajo">${i.estado === 'pausa' ? 'Quedaste en el' : 'Vas por el'} ${i.ep}</span>` : ''
}
const card = (i, pie = medida(i)) => `<a class="card" href="${enlace(i)}"><span class="port"><span class="sin">${esc(titulo(i))}</span>${imagen(i.ficha?.portada)}${i.estrellas ? `<span class="punt mia" aria-label="Le pusiste ${i.estrellas} de 5">Tú ${ICONO.estrella}${i.estrellas}</span>` : ''}${i.ficha?.nota ? `<span class="punt" aria-label="Nota del público ${decimal(i.ficha.nota)} de 5">${ICONO.estrella}${decimal(i.ficha.nota)}</span>` : ''}${abajo(i)}</span><b>${esc(titulo(i))}</b><small>${esc(pie)}</small></a>`
/** Lo buscado está dentro de otra ficha: sale con su nombre y su portada, y dice dónde está. Las notas son de la ficha entera, no suyas. */
const cardParte = (i, p) => card({ ...i, estrellas: null, ...(p.id !== i.sigue && { ep: 0, nueva: false, estado: '' }), ficha: { ...i.ficha, titulo: p.titulo, portada: p.portada, nota: null } }, `Dentro de ${titulo(i)}`)
const tira = (i, pie, chapa = '', foto = null) => `<a class="tira" href="${enlace(i)}"><span class="ancha"><span class="sin">${esc(titulo(i))}</span>${imagen(foto ?? apaisada(i.ficha), i.ficha?.portada)}${chapa}</span><b>${esc(titulo(i))}</b><small>${esc(pie)}</small></a>`
// type="button": dentro del formulario de Anotar, sin él, tocar una opción guardaba el título.
const chip = (a, v, txt, on, n) => `<button type="button" class="chip" data-a="${a}" data-x="${esc(v)}" aria-pressed="${on}">${esc(txt)}${n != null ? `<small>${n}</small>` : ''}</button>`

/** Opciones que se excluyen entre sí, en una sola pieza. */
const segmento = (a, nombre, ops, on) => `<div class="tipos" role="group" aria-label="${nombre}">${Object.entries(ops).map(([v, x]) => chip(a, v, x, on === v)).join('')}</div>`

// ---------- Vistas ----------
const f = { estado: 'pendiente', orden: 'afin', q: '', tipoR: 'anime', ...leer('filtros', {}) }
// Cada pantalla recuerda su propio filtro.
for (const v of ['hoy', 'lista', 'parati']) f[v] = filtroLimpio(f[v] ?? (v === 'hoy' ? { tmax: 330 } : {}))
let buscaEq = '', todosGen = false, estudio = null
let salto = 0, resultados = null, buscando = 0, limite = 90
const vista = () => { const [v, x] = location.hash.slice(1).split('/'); return { v: ['hoy', 'lista', 'parati'].includes(v) ? v : 'hoy', x: x ? decodeURIComponent(x) : null } }
// Lo recién anotado aún no tiene ficha: va primero, para que se vea que entró.
const lugar = (i) => (i.ficha || i.buscado ? i.afin ?? -9 : 99), porAfin = (a, b) => lugar(b) - lugar(a)

const VISTAS = {
  hoy() {
    const it = datos.items
    if (!it.length) return `<section><h1>${cargado || enLinea ? 'Todavía no hay nada anotado' : enLinea === false ? 'No encuentro tu PC' : nativo ? 'Buscando tu PC en el wifi…' : 'Cargando tu lista…'}</h1><p class="vacio">${enLinea === false ? 'Tu lista vive en tu PC. Enciéndela con Qué ver funcionando y conecta el teléfono al mismo wifi. Mientras tanto puedes anotar: se manda sola después.' : enLinea ? 'Toca «Anotar» para empezar.' : ''}</p>${nativo && enLinea === false ? '<button class="boton si" data-a="servidor">Buscar mi PC</button>' : ''}</section>`
    // Solo lo no empezado: lo que ya se está viendo tiene su propia fila, con el capítulo.
    const cabe = it.filter((i) => i.estado === 'pendiente' && i.minutos > 0 && cumple(comoFiltro(i), f.hoy, datos.mias)).sort(porAfin)
    const e = cabe[salto % (cabe.length || 1)]
    const dudas = it.filter((i) => !i.ref && i.buscado), nuevas = it.filter((i) => i.nueva)
    // Solo lo que ve ahora: lo que dejó para después está en «A medias», en Mi lista.
    const ahora = it.filter((i) => i.estado === 'viendo' && !nuevas.includes(i)).sort((a, b) => b.cambiado - a.cambiado)
    const orden = (a, b) => parte(a, a.anunciada).estreno.orden - parte(b, b.anunciada).estreno.orden
    const esperas = it.filter((i) => i.estado === 'espera').sort((a, b) => (a.anunciada && b.anunciada ? orden(a, b) : a.anunciada ? 1 : -1))
    const anuncios = it.filter((i) => i.anunciada && i.estado !== 'espera' && i.estado !== 'abandonado' && parte(i, i.anunciada).estreno.precision !== 'nada').sort(orden)
    const fila = (t, l, hacer) => (l.length ? `<section><h2>${t}</h2><div class="desliza">${l.slice(0, 30).map(hacer).join('')}</div></section>` : '')
    const conFecha = (i) => { const a = parte(i, i.anunciada), s = parte(i, i.sigue); return a ? tira(i, a.nombre, etiqueta(a), a.anuncio?.trailer && `https://i.ytimg.com/vi/${a.anuncio.trailer}/hqdefault.jpg`) : tira(i, 'Al día, en emisión', s?.proximo ? `<span class="fecha">Cap. ${s.proximo.n}, ${fecha(s.proximo.en)}</span>` : '') }
    const q = f.hoy, mas = activos(q).filter(([k]) => !['tmax', 'tipo'].includes(k)).length
    const filtro = `${q.tmax == null ? 'Sin apuro' : APODO[q.tmax] ? APODO[q.tmax][0].toUpperCase() + APODO[q.tmax].slice(1) : `Hasta ${duracion(q.tmax)}`}, ${q.tipo ? TIPOS[q.tipo].toLowerCase() : 'de todo'}${mas ? ` y ${cuantas(mas, 'filtro', 'filtros')}` : ''}`
    const x = e?.ficha, sitiosDe = [...incluidas(x)].sort((a, b) => esMia(b) - esMia(a)).slice(0, 2).map((d) => d.n).join(', ')
    return `<div class="hoy"><div class="cartel">${e ? `<picture><source media="(min-width: 820px)" srcset="${esc(x.fondo ?? apaisada(x) ?? '')}">${imagen(grande(x.portada), x.portada).replace('loading="lazy" ', '')}</picture>` : ''}
      <div class="arriba"><span>Qué ver</span><a class="chip" href="#hoy/filtros">${esc(filtro)}</a></div>
      <div class="dentro">${e ? `<h1>${esc(titulo(e))}</h1><p>${esc(medida(e))}${e.tipo === 'pelicula' ? '' : `, ${duracion(e.minutos)} en total`}<br>${[esc(x.generos.slice(0, 2).join(', ')), esc(sitiosDe), nota(x)].filter(Boolean).join(' · ')}</p>
        ${x.sinopsis ? `<p class="resumen" lang="${x.es ? 'es' : 'en'}">${esc(x.sinopsis)}</p>` : ''}
        <div class="tres"><button class="boton si" data-a="empezar" data-u="${esc(e.uid)}">${e.tipo === 'pelicula' ? 'Ver ficha' : 'Empezar'}</button>${e.tipo === 'pelicula' ? '' : `<a class="boton" href="${enlace(e)}">De qué trata</a>`}${cabe.length > 1 ? '<button class="boton" data-a="otra">Sugerir otra</button>' : ''}</div>`
        : `<h1>No tienes nada así</h1><p>Ningún título de tu lista cumple todo lo que pediste.</p><div class="tres"><a class="boton si" href="#hoy/filtros">Cambiar filtros</a></div>`}</div></div>
      ${fila('Salió algo nuevo de lo que terminaste', nuevas, (i) => tira(i, novedad(i), '<span class="fecha">Nuevo</span>'))}
      ${fila('Sigue viendo', ahora, (i) => { const p = parte(i, i.sigue); return tira(i, p ? `${p.nombre}${i.ep ? `, cap. ${i.ep + 1}` : ''}${i.minutos ? `, faltan ${duracion(i.minutos)}` : ''}` : '') })}
      ${bajados(it)}
      ${fila('Estás esperando', esperas, conFecha)}
      ${fila('Próximos estrenos de tu lista', anuncios, conFecha)}
      ${dudas.length ? `<section><h2>¿Cuál de estos es?${dudas.length > 1 ? ` <span class="suave" style="font-weight:500">${dudas.length} sin identificar</span>` : ''}</h2>${duda(dudas[0])}</section>` : ''}</div>`
  },
  lista() {
    const t = normal(f.q)
    const act = activos(f.lista), base = act.length ? datos.items.filter((i) => cumple(comoFiltro(i), f.lista, datos.mias)) : datos.items
    // Se busca por cualquiera de sus nombres (japonés, inglés, sinónimos) y por lo que anotaste.
    const dentro = new Map(t ? base.map((i) => [i, coincide(i, t)]) : []), hallados = t ? base.filter((i) => dentro.get(i)) : null
    const lista = (hallados ?? base.filter((i) => i.estado === f.estado)).sort({
      afin: porAfin, nuevo: (a, b) => b.creado - a.creado, corto: (a, b) => (a.minutos || 1e9) - (b.minutos || 1e9),
      nota: (a, b) => (b.ficha?.nota ?? 0) - (a.ficha?.nota ?? 0), mia: (a, b) => (b.estrellas ?? 0) - (a.estrellas ?? 0), az: (a, b) => titulo(a).localeCompare(titulo(b), 'es'),
    }[f.orden])
    // Con forma de botón: el ancho sigue al texto elegido, no a la opción más larga.
    const sel = (k, nombre, ops) => { const l = ops.find(([v]) => v === f[k])?.[1] ?? nombre; return `<select id="s-${k}" class="chip${f[k] && k !== 'orden' ? ' on' : ''}" data-f="${k}" aria-label="${nombre}" style="width:${Math.min(22, l.length * 0.62 + 4.2)}em">${ops.map(([v, x]) => `<option value="${esc(v)}"${f[k] === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>` }
    return `<section><h1>Mi lista</h1></section><section class="busca"><input id="q" class="campo" type="search" data-f="q" placeholder="Buscar por cualquier nombre" aria-label="Buscar en tu lista" value="${esc(f.q)}" autocomplete="off"></section>
      <section style="padding-top:10px">${segmento('f-tipo', 'Tipo', { '': 'Todos', ...TIPOS }, f.lista.tipo)}
      <div class="desliza" style="margin-top:9px">${Object.entries(ESTADOS).map(([v, x]) => chip('estado-l', v, x, !t && f.estado === v, base.filter((i) => i.estado === v).length)).join('')}</div>
      <div class="desliza" style="margin-top:9px">${botonFiltros('lista')}${sel('orden', 'Orden', [['afin', 'Más para ti'], ['corto', 'Más cortos'], ['nota', 'Mejor nota'], ['mia', 'Tus estrellas'], ['nuevo', 'Recién anotados'], ['az', 'A–Z']])}${quitables(act.filter(([k]) => k !== 'tipo'))}</div>
      ${t ? `<p class="suave" style="margin-top:14px">${cuantas(lista.length, 'título', 'títulos')} en toda tu lista</p>` : ''}
      <div class="rejilla" style="margin-top:16px">${lista.slice(0, limite).map((i) => (dentro.get(i)?.id ? cardParte(i, dentro.get(i)) : card(i))).join('')}</div>
      ${lista.length > limite ? `<div class="botones"><button class="boton lleno" data-a="mas-lista">Ver ${lista.length - limite} más</button></div>` : ''}
      ${lista.length ? '' : `<p class="vacio">Nada por aquí${t || act.length ? ' con esos filtros' : ' todavía'}.${t ? ' Si no lo tienes, toca «Anotar».' : base.length ? ' Pero sí tienes en:' : ''}</p>${t ? '' : `<div class="chips" style="margin-top:-10px">${Object.entries(ESTADOS).map(([v, x]) => [v, x, base.filter((i) => i.estado === v).length]).filter(([, , n]) => n).map(([v, x, n]) => chip('estado-l', v, x, false, n)).join('')}</div>`}`}</section>`
  },
  parati() {
    if (!recos) { cargarRecos(); return '<section><h1>Para ti</h1><p class="vacio">Buscando lo que te puede gustar…</p></section>' }
    if (recos.error) return '<section><h1>Para ti</h1><p class="vacio">Hace falta conexión con tu PC para calcular las recomendaciones.</p></section>'
    const l = (recos[f.tipoR] ?? []).filter((r) => !r.fuera || enLinea), g = recos.gustos[f.tipoR === 'anime' ? 'anime' : 'cine'].slice(0, 6)
    return `<section><h1>Para ti</h1><div class="chips">${Object.entries(TIPOS).map(([v, t]) => chip('tipoR', v, t, f.tipoR === v)).join('')}</div>
      <div class="desliza" style="margin-top:9px">${botonFiltros('parati')}${quitables(activos(f.parati))}</div>
      ${g.length ? `<p class="suave" style="margin-top:14px;max-width:62ch">Por lo que guardas y calificas, vas por: ${esc(g.join(', '))}.</p>` : ''}</section>
      <section>${l.length ? '' : '<p class="vacio">Nada nuevo cumple todo lo que pediste. Prueba con menos filtros.</p>'}<div class="recos">${l.map(filaReco).join('')}</div></section>`
  },
}
// ---------- Lo que está en la PC ----------
/** El capítulo que toca, si está bajado. */
const siguienteVideo = (i) => i.videos?.find((x) => x.listo && x.parte === i.sigue && x.n === i.ep + 1)
function bajados(it) {
  const l = it.filter((i) => i.videos?.length).sort((a, b) => (b.estado === 'viendo') - (a.estado === 'viendo') || Math.max(...b.videos.map((x) => x.al)) - Math.max(...a.videos.map((x) => x.al)))
  const pie = (i) => { const s = siguienteVideo(i), n = i.videos.filter((x) => x.listo).length; return s ? (i.tipo === 'pelicula' ? 'Lista para ver' : `Sigue el capítulo ${s.n}`) : n ? cuantas(n, 'capítulo', 'capítulos') : 'Bajando' }
  const sueltos = (datos.sueltos ?? []).map((s) => `<button class="tira" data-a="suelto" data-x="${esc(s.titulo)}"><span class="ancha"><span class="sin">${esc(s.titulo)}</span><span class="fecha">¿Cuál es?</span></span><b>${esc(s.titulo)}</b><small>${cuantas(s.caps, 'archivo', 'archivos')}, toca para decir cuál es</small></button>`)
  return l.length || sueltos.length ? `<section><h2>En tu PC</h2><div class="desliza">${[...sueltos, ...l.map((i) => tira(i, pie(i)))].join('')}</div></section>` : ''
}
const SUBTITULOS = { auto: 'Subtítulos en español traducidos del inglés en tu PC: pueden tener errores.', en: 'Subtítulos solo en inglés.', no: 'No trae subtítulos en español.' }
/** Los capítulos bajados de un título, para tocarlos y verlos. */
function enTuPc(i) {
  if (!i.videos?.length) return ''
  const grupos = [...new Set(i.videos.map((x) => x.parte))].map((id) => [id, i.videos.filter((x) => x.parte === id)]).sort(([a], [b]) => i.partes.findIndex((p) => p.id === a) - i.partes.findIndex((p) => p.id === b))
  const falta = i.videos.some((x) => !x.listo), subs = [...new Set(i.videos.filter((x) => x.listo).map((x) => (x.sub == null ? 'Preparando los subtítulos…' : SUBTITULOS[x.sub])))].filter(Boolean)
  return `<section><h2>En tu PC</h2>${grupos.map(([id, l]) => { const p = parte(i, id); return `${grupos.length > 1 ? `<p class="suave" style="margin-top:12px">${esc(p?.nombre ?? 'Extras')}</p>` : ''}<div class="nums caps-pc">${l.map((x) => { const ya = p && (i.vistas.includes(id) || (id === i.sigue && x.n <= i.ep)); return `<button data-a="ver-cap" data-x="${x.v}" class="${ya ? 'ya' : ''}"${x.listo ? '' : ' disabled'} aria-label="${p?.formato === 'MOVIE' ? 'Ver la película' : `Ver el capítulo ${x.n}`}${ya ? ', visto' : x.listo ? '' : ', bajando'}">${p?.formato === 'MOVIE' ? 'Ver' : x.n ?? 'Ver'}</button>` }).join('')}</div>` }).join('')}
    ${falta ? '<p class="suave">Los apagados todavía se están bajando.</p>' : ''}${subs.map((t) => `<p class="suave">${t}</p>`).join('')}</section>`
}
// El reproductor se pinta una vez y después se cambia por dentro: volver a pintarlo cortaría el video y la pantalla completa.
let cine = null
const REPRODUCTOR = `<div class="cine"><video id="video" controls autoplay playsinline></video><div class="mando"><div><b id="cine-t"></b><small id="cine-s" role="status"></small></div><select id="cine-a" class="chip" aria-label="Audio" hidden></select><a class="boton" id="cine-x" hidden>Abrir en otro reproductor</a><button class="boton" id="cine-n" data-a="otro-cap" hidden>Siguiente</button><button class="cerrar" data-a="volver" aria-label="Cerrar el video">${ICONO.cerrar}</button></div></div>`
const IDIOMAS = { spa: 'Español', es: 'Español', jpn: 'Japonés', ja: 'Japonés', eng: 'Inglés', en: 'Inglés', por: 'Portugués', kor: 'Coreano', chi: 'Chino', zho: 'Chino' }
const idioma = (a) => IDIOMAS[a.idioma.split('-')[0]] ?? a.idioma
const posiciones = leer('posiciones', {})
const fuente = (v, audio) => `/api/video?v=${v}${audio == null ? '' : `&audio=${audio}`}`
function duenioDelVideo(v) { for (const i of datos.items) { const x = i.videos?.find((z) => z.v === v); if (x) return { i, x } } return {} }
/** El que sigue en la carpeta: dentro de la misma temporada, o el primero de la próxima. */
function despuesDe({ i, x }) {
  const k = i.partes.findIndex((p) => p.id === x.parte), ps = i.partes.slice(k + 1).map((p) => p.id)
  return i.videos.find((z) => z.listo && z.parte === x.parte && z.n === x.n + 1) ?? (i.videos.some((z) => z.parte === x.parte && z.n > x.n) ? null : i.videos.find((z) => z.listo && z.n === 1 && z.parte === ps[0])) ?? null
}
async function ponerVideo(v) {
  const { i, x } = duenioDelVideo(v), yo = (cine = { v, i: i?.uid, parte: x?.parte, n: x?.n, sigue: i && despuesDe({ i, x })?.v })
  const $ = (k) => document.getElementById(k), video = $('video')
  if (!i) { $('cine-s').textContent = 'Ese video ya no está en la carpeta.'; return }
  const p = parte(i, x.parte)
  $('cine-t').textContent = titulo(i)
  const donde = p?.formato === 'MOVIE' || i.tipo === 'pelicula' ? 'Película' : [p ? temporadas(i) > 1 && p.nombre : 'Extra', x.n && `Capítulo ${x.n}`].filter(Boolean).join(', ')
  $('cine-s').textContent = donde
  $('cine-n').hidden = !yo.sigue; $('cine-a').hidden = $('cine-x').hidden = true
  const r = await pedir(`/api/reproducir?v=${v}`).catch(() => null)
  if (cine !== yo) return
  if (!r) { $('cine-s').textContent = 'Hace falta conexión con tu PC para verlo.'; return }
  // Se recuerda el idioma, no el número de pista: en otra serie puede ser otra.
  const fav = r.audios.findIndex((a) => a.idioma === leer('audio', null)), audio = fav >= 0 ? fav : r.audio
  $('cine-a').innerHTML = r.audios.map((a, k) => `<option value="${k}"${k === audio ? ' selected' : ''}>${esc(idioma(a))}${a.nombre && !/^[a-z]{3}$/i.test(a.nombre) ? ` · ${esc(a.nombre)}` : ''}</option>`).join('')
  $('cine-a').hidden = r.audios.length < 2
  yo.audios = r.audios
  $('cine-s').textContent = [donde, r.audios[audio]?.suena === false ? 'El navegador no reproduce este formato de audio' : r.sub === null && !r.vtt ? 'Los subtítulos se están preparando' : r.sub === 'no' ? 'Sin subtítulos' : r.sub === 'en' ? 'Subtítulos en inglés' : r.sub === 'auto' ? 'Subtítulos traducidos' : ''].filter(Boolean).join(' · ')
  video.querySelector('track')?.remove()
  if (yo.url) URL.revokeObjectURL(yo.url)
  if (r.vtt) { const t = Object.assign(document.createElement('track'), { kind: 'subtitles', label: r.sub === 'en' ? 'Inglés' : 'Español', srclang: r.sub === 'en' ? 'en' : 'es', default: true, src: URL.createObjectURL(new Blob([r.vtt], { type: 'text/vtt' })) }); video.append(t); t.track.mode = 'showing' }
  video.src = fuente(v, r.audios.length > 1 ? audio : null)
  video.currentTime = posiciones[v] ?? 0
  video.play().catch(() => {})
}
/** Vio el capítulo: lo mismo que decirlo en la ficha. Volver a ver uno de antes no cambia nada. */
function vioVideo({ i: uid, parte: pid, n }) {
  const i = datos.items.find((z) => z.uid === uid), p = i && parte(i, pid)
  if (!p || i.vistas.includes(pid) || (pid === i.sigue && n <= i.ep)) return
  if (i.estado === 'pausa') cambiar('estado', { uid, estado: 'viendo' })
  if (p.formato === 'MOVIE' || (p.estado === 'emitida' && p.eps && n >= p.eps)) { cine.fin = !i.estrellas; cambiar('parte', { uid, parte: pid, vista: true }) } else cambiar('ep', { uid, n, parte: pid })
}
/** HEVC depende de cada aparato: si no puede, suena sin imagen o no abre. En el teléfono se ofrece pasarlo a otra app (Cine.kt). */
function siNoSeVe(e) {
  const v = e.target
  if (v.id !== 'video' || !v.getAttribute('src') || (e.type !== 'error' && v.videoWidth)) return
  document.getElementById('cine-s').textContent = e.type === 'error' ? 'No se pudo reproducir aquí.' : 'Se oye pero no se ve: este aparato no abre este formato de video.'
  const x = document.getElementById('cine-x')
  x.href = v.src; x.hidden = !/; wv\)/.test(navigator.userAgent)
}
const guardarPosicion = (v, t) => { if (t) posiciones[v] = Math.round(t); else delete posiciones[v]; guardar('posiciones', posiciones) }
function otroCap() {
  if (!cine?.sigue) return
  history.replaceState(null, '', `#${vista().v}/play:${cine.sigue}`); ponerVideo(cine.sigue)
}
function alAvanzar(e) {
  const t = e.target
  if (t.id !== 'video' || !cine || !t.duration) return
  // Los últimos minutos son el final y los créditos: ya cuenta como visto.
  if (!cine.visto && t.currentTime > t.duration * 0.9) { cine.visto = true; guardarPosicion(cine.v); vioVideo(cine) }
  else if (!cine.visto && Math.abs(t.currentTime - (cine.al ?? 0)) > 5 && t.currentTime > 5) { cine.al = t.currentTime; guardarPosicion(cine.v, t.currentTime) }
}
function alTerminar() {
  if (cine?.sigue) return otroCap()
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  // Era lo último: en el lugar del video queda la pregunta.
  if (cine?.fin) { const u = cine.i; voto.uid = null; history.replaceState(null, '', `#${vista().v}/votar:${encodeURIComponent(u)}`); pintar() } else volver()
}

const duda = (i) => `<div class="duda"><p>Anotaste <b>«${esc(i.nota)}»</b>${i.candidatos?.length ? '. Toca el correcto, si está:' : ' y no encontré ninguna ficha con ese nombre.'}</p>
  ${i.candidatos?.length ? `<div class="ops">${i.candidatos.map((c) => `<button class="op" data-a="es-este" data-u="${esc(i.uid)}" data-x="${esc(c.ref)}" data-t="${esc(c.tipo)}"><span class="port"><span class="sin">${esc(c.titulo)}</span>${imagen(c.portada)}</span><b>${esc(c.titulo)}</b>${esc([c.anio, TIPOS[c.tipo]].filter(Boolean).join(' · '))}</button>`).join('')}</div>` : ''}
  <div class="botones" style="margin:0"><button class="boton" data-a="corregir" data-u="${esc(i.uid)}">Buscarlo con otro nombre</button><button class="boton borrar" data-a="borrar" data-u="${esc(i.uid)}">Quitar</button></div></div>`

/** Los nombres por los que se conoce: español, inglés y japonés. Si son el mismo, no se repite. */
function nombresDe(x) {
  const m = new Map()
  for (const [k, n] of x.tipo === 'anime' ? [['Español', x.espanol], ['Inglés', x.titulo !== x.original && x.titulo], ['Japonés', x.original]] : [['Español', x.titulo], ['Original', x.original]]) if (n) { const c = normal(n); m.set(c, [[...(m.get(c)?.[0] ?? []), k], m.get(c)?.[1] ?? n]) }
  return m.size < 2 ? '' : `<p class="nombres">${[...m.values()].filter(([, n]) => n !== x.titulo || x.tipo === 'anime').map(([k, n]) => `<span><small>${k.map((n, j) => (j ? n.toLowerCase() : n)).join(', ').replace(/, (?=[^,]*$)/, k[k.length - 1] === 'Inglés' ? ' e ' : ' y ')}</small> ${esc(n)}</span>`).join('')}</p>`
}
const cartel = (x, dentro) => `${CERRAR}<div class="cartel">${imagen(enGrande(apaisada(x)), x.portada)}<button class="ampliar" data-a="foto" data-x="0" aria-label="Ver la imagen en grande"></button><div class="dentro"><h1>${esc(x.titulo)}</h1>${dentro}</div></div>`
/** Qué se anunció y dónde: el tráiler si hay, las cuentas oficiales y las noticias. Una tarjeta por cada entrega que falta. */
function anuncios(i) {
  return i.partes.filter((p) => p.estado === 'por_estrenar' && p.anuncio).map((p) => {
    const { trailer: t, oficial, noticias } = p.anuncio, nombre = p.titulo && p.titulo !== titulo(i) ? p.titulo : titulo(i)
    const subt = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${nombre} tráiler subtitulado español`)}`
    return `<section class="anuncio"><h2>Qué se anunció: ${esc(enFrase(p))}</h2>
      ${t ? `<a class="ancha trailer" data-t="${esc(t)}" href="https://www.youtube.com/watch?v=${esc(t)}" target="_blank" rel="noopener" aria-label="Ver el tráiler de ${esc(nombre)}">${imagen(`https://i.ytimg.com/vi/${t}/hqdefault.jpg`, p.portada)}${etiqueta(p)}<span class="ver">Ver el tráiler</span></a>` : ''}
      <p class="que">${esc(nombre)}</p>${t ? '' : `<p style="margin-top:8px">${etiqueta(p)}</p>`}
      ${noticias?.length ? `<ul class="partes">${noticias.map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer"><b>${esc(n.titulo)}</b><small>${n.anuncio ? 'El anuncio · ' : ''}${esc(n.medio)} · ${esc(new Date(n.en).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }))}</small></a></li>`).join('')}</ul>` : `<p class="suave" style="margin:10px 0">${noticias ? 'No encontré una noticia en español que hable de esto.' : 'Todavía no busqué la noticia; lo hago solo, en segundo plano.'}${oficial.length ? ' Mira lo que publicaron ellos:' : ''}</p>`}
      <div class="chips" style="margin-top:6px">${oficial.map(([n, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`).join('')}${t ? `<a class="chip" href="${esc(subt)}" target="_blank" rel="noopener noreferrer">Buscarlo con subtítulos</a>` : ''}</div></section>`
  }).join('')
}
const estrellasDe = (n, u, accion) => `<div class="estrellas" role="group" aria-label="Tu calificación, de 1 a 5">${[1, 2, 3, 4, 5].map((k) => `<button type="button" class="${k <= (n ?? 0) ? 'on' : ''}" data-a="${accion}" data-u="${esc(u)}" data-x="${k}" aria-label="${k} de 5, ${PALABRA[k]}" aria-pressed="${k === n}">${ICONO.estrella}</button>`).join('')}</div>`
const PALABRA = ['', 'Muy malo', 'Flojo', 'Está bien', 'Muy bueno', 'Me encantó']
const trailer = (x) => (x.trailer ? `<a class="boton trailer" data-t="${esc(x.trailer)}" href="https://www.youtube.com/watch?v=${esc(x.trailer)}" target="_blank" rel="noopener">Tráiler</a>` : '')
function ficha(i) {
  const u = `data-u="${esc(i.uid)}"`, quitar = `<button class="boton lleno nada borrar" data-a="borrar" ${u}>Quitar de mi lista</button>`
  if (!i.ficha) return `<div class="ficha">${CERRAR}<section style="padding-top:70px"><h1>${esc(i.nota)}</h1><p class="vacio">${i.buscado ? 'Falta decir cuál es.' : enLinea ? 'Buscando su ficha…' : 'Anotado. Buscaré su ficha cuando vuelva la conexión con tu PC.'}</p>${i.buscado ? duda(i) : quitar}</section></div>`
  const x = i.ficha, peli = i.tipo === 'pelicula', salidas = i.partes.filter((p) => p.estado !== 'por_estrenar')
  const total = salidas.reduce((s, p) => s + (p.eps ?? p.emitidos ?? 0) * (p.min ?? 0), 0), caps = salidas.filter((p) => p.formato !== 'MOVIE').reduce((s, p) => s + (p.eps ?? p.emitidos ?? 0), 0)
  const hecho = ['visto', 'espera'].includes(i.estado)
  // Si ya no te queda nada por ver, lo que interesa es lo que viene: va arriba.
  const alDia = hecho || !salidas.length
  const est = (v, t) => `<button data-a="estado" ${u} data-x="${v}" aria-pressed="${v === 'visto' ? hecho : i.estado === v}">${t}</button>`
  const principal = hecho || i.estado === 'abandonado' || !salidas.length ? '' : i.estado === 'pendiente' && !peli ? `<button class="boton si" data-a="estado" ${u} data-x="viendo">Empezar</button>` : i.estado === 'pausa' ? `<button class="boton si" data-a="estado" ${u} data-x="viendo">Retomar</button>` : `<button class="boton si" data-a="estado" ${u} data-x="visto">${peli ? 'Ya la vi' : 'Terminado'}</button>`
  const s = siguienteVideo(i), ver = s ? `<button class="boton si" data-a="ver-cap" data-x="${s.v}">${peli || parte(i, s.parte).formato === 'MOVIE' ? 'Ver la película' : `Ver capítulo ${s.n}`}</button>` : ''
  return `<div class="ficha">${cartel(x, nombresDe(x))}
    <section style="padding-top:8px"><p style="margin-bottom:12px;color:var(--texto)">${esc([x.anio, medida(i), incluidas(x).slice(0, 2).map((d) => d.n).join(', ')].filter(Boolean).join(' · '))}</p>
      ${principal || ver || x.trailer ? `<div class="dos">${ver}${ver ? principal.replace('boton si', 'boton') : principal}${trailer(x)}</div>` : ''}
      <div class="estados">${est('pendiente', 'Por ver')}${peli ? '' : est('viendo', 'Viendo') + est('pausa', 'A medias')}${est('visto', peli ? 'Vista' : 'Terminado')}${est('abandonado', 'Dropeado')}</div>
      ${situacion(i) ? `<p style="margin-top:12px">${esc(situacion(i))}</p>` : ''}
      ${['viendo', 'pausa'].includes(i.estado) && i.partes.some(porCapitulos) ? `<button class="boton lleno" style="margin-top:12px" data-a="abrir-vas" ${u}>Decir en qué me quedé</button>` : ''}
      <div class="voto"><div><small>Tu calificación</small>${estrellasDe(i.estrellas, i.uid, 'votar')}</div>${x.nota ? `<div class="publico"><small>${i.tipo === 'anime' ? 'AniList' : 'IMDb'}</small><b aria-label="${decimal(x.nota)} de 5">${decimal(x.nota)}</b><span class="medias" aria-hidden="true">${ICONO.estrella.repeat(5)}<span style="width:${Math.round(x.nota / 10) * 10}%">${ICONO.estrella.repeat(5)}</span></span></div>` : ''}</div>
      ${i.opinion ? `<p class="opinion">«${esc(i.opinion)}»</p>` : ''}${i.motivos?.length ? `<p class="suave" style="margin-top:10px">No te gustó: ${esc(motivosDe(x).filter(([m]) => i.motivos.includes(m)).map(([m, t]) => (/^(trama|d:)/.test(m) ? t.toLowerCase() : t)).join(', '))}.</p>` : ''}</section>
    ${enTuPc(i)}${alDia ? anuncios(i) : ''}${trata(x)}
    ${peli ? '' : `<section><div class="datos">${[[temporadas(i), unidad(i) + (temporadas(i) === 1 ? '' : 's')], [caps, caps === 1 ? 'capítulo' : 'capítulos'], [x.min && `${x.min} min`, 'por capítulo'], [total && duracion(total), 'en total'], [i.minutos && i.minutos !== total && duracion(i.minutos), 'te falta']].filter(([v]) => v).map(([v, t]) => `<div><b>${esc(v)}</b>${t}</div>`).join('')}</div></section>`}
    ${dondeVerlo(x)}
    ${alDia ? '' : anuncios(i)}${i.partes.length && (!peli || i.anunciada) ? `<section><h2>${unidad(i) === 'parte' ? 'Partes' : 'Temporadas'}</h2><ul class="partes">${i.partes.map((p) => {
      const fut = p.estado === 'por_estrenar', max = p.eps ?? p.emitidos ?? 999
      return `<li><div><b>${esc(p.nombre)}</b><small>${esc([p.titulo && p.titulo !== x.titulo && p.titulo !== p.nombre && p.titulo, p.eps && p.eps > 1 && `${p.eps} caps`, p.min && `${p.min} min`, !fut && p.estreno.texto, p.estado === 'en_emision' && `en emisión${p.proximo ? `, cap. ${p.proximo.n} el ${fecha(p.proximo.en)}` : ''}`].filter(Boolean).join(' · '))}</small>
        ${p.id === i.sigue && !peli && p.formato !== 'MOVIE' ? `<div class="caps"><button data-a="ep" ${u} data-x="${Math.max(0, i.ep - 1)}" aria-label="Un capítulo menos">−</button><label><input id="cap" onfocus="this.select()" type="number" inputmode="numeric" enterkeyhint="done" min="0" max="${max}" ${u} value="${i.ep}" aria-label="Capítulos que llevas vistos"> de ${max === 999 ? '?' : max}</label><button data-a="ep" ${u} data-x="${Math.min(max, i.ep + 1)}" aria-label="Vi un capítulo más">+</button></div>` : !fut && !peli && p.formato !== 'MOVIE' && p.eps !== 1 && !i.vistas.includes(p.id) ? `<button class="enlace" data-a="voy" ${u} data-x="${esc(p.id)}">Voy por esta</button>` : ''}</div>
        ${fut ? etiqueta(p) : `<button class="marca-v" data-a="parte" ${u} data-x="${esc(p.id)}" aria-pressed="${i.vistas.includes(p.id)}" aria-label="${esc(p.nombre)} vista">${ICONO.tilde}</button>`}</li>`
    }).join('')}</ul></section>` : ''}
    ${equipoDe(x)}
    <section style="padding-bottom:30px">${normal(i.nota) !== normal(x.titulo) && normal(i.nota) !== normal(x.original) ? `<p class="suave">Lo anotaste como «${esc(i.nota)}»</p>` : ''}<div style="margin-top:16px">${quitar}</div></section></div>`
}
const aMedias = (r) => (r.tipo === 'pelicula' ? '' : `<button class="boton" data-a="reco-medias" data-x="${r.ref}">A medias</button>`)
const fichaReco = (r) => `<div class="ficha">${cartel(r, `${nombresDe(r)}<p>${[r.anio, esc(r.eps > 1 ? `${r.eps} caps × ${r.min ?? '?'} min` : r.min ? duracion(r.min) : ''), nota(r)].filter(Boolean).join(' · ')}</p>`)}
  <section style="padding-top:12px"><div class="dos"><button class="boton si" data-a="reco-si" data-x="${r.ref}">Anotar</button>${trailer(r)}<button class="boton" data-a="reco-visto" data-x="${r.ref}">Ya lo vi</button>${aMedias(r)}<button class="boton" data-a="reco-no" data-x="${r.ref}">Paso</button></div></section>
  ${trata(r)}${dondeVerlo(r)}${equipoDe(r)}<div style="height:30px"></div></div>`

// Calificar: sale al terminar o dropear algo, y también al tocar las estrellas de la ficha.
let voto = { uid: null, n: null, texto: '', motivos: [] }
const conPegas = (i) => (voto.n ? voto.n <= 3 : i.estado === 'abandonado')
/** Con nota baja, qué fue. Es opcional: afina «Para ti» sin castigar todo lo que se le parezca. */
const queNo = (i) => (!i.ficha || !conPegas(i) ? '' : `<div class="pegas" role="group" aria-label="Qué no te gustó"><b>¿Qué no te gustó? <small>Opcional</small></b><div>${motivosDe(i.ficha).map(([m, t]) => `<button type="button" class="opc" data-a="motivo" data-x="${esc(m)}" aria-pressed="${voto.motivos.includes(m)}"><i aria-hidden="true">${voto.motivos.includes(m) ? ICONO.tilde : ''}</i><span>${esc(t)}</span></button>`).join('')}</div></div>`)
// Encima de una ficha no lleva foto: se ve la de atrás.
const encima = (i, dentro) => `<div class="velo${debajo ? '' : ' con-foto'}">${debajo ? '' : imagen(grande(i.ficha?.portada), i.ficha?.portada)}<div class="sube calificar">${dentro}</div></div>`
const numeros = (accion, ps, on) => `<div class="nums" role="group" aria-label="Cuál">${ps.map((p) => `<button type="button" data-a="${accion}" data-x="${esc(p.id)}" aria-pressed="${p.id === on}" aria-label="${esc(p.nombre)}">${esc(p.n ?? p.nombre.replace(/^Temporada /, ''))}</button>`).join('')}</div>`
const calificar = (i) => encima(i, `<h1>¿Qué te pareció?</h1><p class="suave" style="margin-top:6px">${esc(titulo(i))}${i.estado === 'abandonado' ? ', lo dropeaste' : ''}</p>
  ${estrellasDe(voto.n, i.uid, 'estrella')}<p class="palabra" aria-live="polite">${PALABRA[voto.n ?? 0]}</p>
  ${queNo(i)}${voto.pregunta ? hastaCual(i) : ''}
  <label>Una nota para acordarte (opcional)<textarea id="opinion" maxlength="1000" placeholder="Qué te gustó, qué te aburrió…">${esc(voto.texto)}</textarea></label>
  <button class="boton si lleno" data-a="guardar-voto"${voto.n || i.estrellas || voto.hasta || voto.motivos.length ? '' : ' disabled'}>Guardar</button><button class="boton nada lleno" data-a="volver">Ahora no</button>`)
/** Al decir «ya lo vi» de algo con varias temporadas: hasta cuál. Viene puesta la última que quedó marcada. */
function hastaCual(i) {
  if (!i.partes.length) return i.tipo === 'pelicula' || enLinea === false ? '' : '<p class="suave" style="margin-bottom:14px" role="status">Trayendo sus temporadas…</p>'
  const ps = i.partes.filter((p) => p.estado === 'emitida' && temporada(p)), on = voto.hasta ?? ps.filter((p) => i.vistas.includes(p.id)).pop()?.id
  return ps.length < 2 ? '' : `<div class="hasta"><b>¿Hasta qué ${unidad(i)} viste?</b>${numeros('voto-hasta', ps, on)}<small>${esc(parte(i, on)?.titulo ?? '')}</small></div>`
}
function abrirVoto(uid, n, pregunta = false) {
  const i = datos.items.find((z) => z.uid === uid)
  voto = { uid, n: n ?? i.estrellas, texto: i.opinion ?? '', motivos: i.motivos ?? [], pregunta, hasta: null }
  location.hash = `${vista().v}/votar:${encodeURIComponent(uid)}`
}
/** Tras un cambio de estado: si quedó terminado o dropeado y sin nota, la pregunta. */
function preguntarVoto(uid) {
  const i = datos.items.find((z) => z.uid === uid)
  if (i && !i.estrellas && ['visto', 'espera', 'abandonado'].includes(i.estado)) abrirVoto(uid)
}

// En qué te quedaste: sale con «A medias» y desde la ficha de lo que estás viendo.
let vas = { uid: null, parte: null, n: '' }
const porCapitulos = (p) => p.estado !== 'por_estrenar' && p.formato !== 'MOVIE' && p.eps !== 1
const parteVas = (i) => { const ps = i.partes.filter(porCapitulos); return ps.find((p) => p.id === vas.parte) ?? ps.find((p) => p.id === i.sigue) ?? ps[0] }
function enQueQuede(i) {
  const ps = i.partes.filter(porCapitulos), p = parteVas(i), max = p?.eps ?? p?.emitidos, antes = p ? anteriores(i.partes, i.vistas, p.id).length : 0
  const llegan = !p && i.tipo !== 'pelicula' && enLinea !== false
  return encima(i, `<h1>¿En qué te quedaste?</h1><p class="suave" style="margin-top:6px">${esc(p?.titulo ?? titulo(i))}</p>
  ${p || llegan ? `${ps.length > 1 ? `<div class="hasta"><b>${unidad(i) === 'parte' ? 'Parte' : 'Temporada'}</b>${numeros('vas-parte', ps, p.id)}</div>` : llegan ? '<p class="suave" style="margin-top:10px" role="status">Trayendo sus temporadas…</p>' : ''}
  <label>Último capítulo que viste${max ? `, de ${max}` : ''}<input id="vas-n" class="campo" style="margin-top:6px" type="number" inputmode="numeric" enterkeyhint="done" min="0" max="${max ?? 5000}" placeholder="Si no te acuerdas, déjalo vacío" value="${esc(vas.n)}"></label>
  ${antes ? `<p class="suave" style="margin-bottom:14px">${antes === 1 ? `La ${unidad(i)} anterior queda como vista` : `Las ${antes} ${unidad(i)}s anteriores quedan como vistas`}.</p>` : ''}
  <button class="boton si lleno" data-a="guardar-vas">Guardar</button>` : `<p class="vacio">Ya quedó en «${ESTADOS[i.estado] ?? 'Viendo'}».${enLinea === false ? ' Podrás decir el capítulo cuando vuelva la conexión con tu PC.' : ''}</p>`}
  <button class="boton nada lleno" data-a="volver">Ahora no</button>`)
}
function abrirVas(uid, cual = null) { vas = { uid, parte: cual, n: datos.items.find((z) => z.uid === uid).ep || '' }; location.hash = `${vista().v}/vas:${encodeURIComponent(uid)}` }

// Imágenes en grande: con las flechas, el teclado o deslizando se pasa de una a otra.
const fichaDe = (x) => (x === '+' ? mira?.ficha : x?.startsWith('reco:') ? recoDe(x.slice(5)) : datos.items.find((z) => z.uid === x)?.ficha)
function verFoto(n) {
  const l = fotosDe(fichaDe(debajo) ?? {}), u = l[n]
  return !u ? '' : `<div class="foto">${imagen(enGrande(u), u)}${l.length > 1 ? `<button class="paso" data-a="pasar" data-x="-1" aria-label="Anterior">${ICONO.flecha}</button><button class="paso" data-a="pasar" data-x="1" aria-label="Siguiente">${ICONO.flecha}</button><span class="cuenta">${n + 1} de ${l.length}</span>` : ''}<button class="cerrar" data-a="volver" aria-label="Cerrar la imagen">${ICONO.cerrar}</button></div>`
}
function pasar(d) {
  const { v, x } = vista(), n = fotosDe(fichaDe(debajo)).length
  history.replaceState(null, '', `#${v}/foto:${(+x.slice(5) + d + n) % n}`); pintar()
}
const filaReco = (r) => (r.fuera ? '<div class="rec ida"><span class="port"></span><p class="suave">Buscando otra para ti…</p></div>' : `<div class="rec${Date.now() - r.llego < 2000 ? ' llega' : ''}"><button data-a="ver-reco" data-x="${r.ref}" aria-label="Ver ${esc(r.titulo)}"><span class="port"><span class="sin">${esc(r.titulo)}</span>${imagen(r.portada)}</span></button><div><h2>${esc(r.titulo)}</h2><p>${[esc(r.eps > 1 ? `${r.eps} caps × ${r.min ?? '?'} min` : r.min ? duracion(r.min) : r.anio ?? ''), nota(r)].filter(Boolean).join(' · ')}</p><p>${Date.now() - r.llego < 6e4 ? '<b class="nueva">Nueva</b> ' : ''}${esc(r.ultimo ? `Por ${r.ultimo}, que marcaste hace poco` : r.por ? `Porque tienes ${r.por}` : r.porque.join(', ') || r.generos.slice(0, 3).join(', '))}</p>
        <div class="botones${r.tipo === 'pelicula' ? '' : ' cuatro'}"><button class="boton si" data-a="reco-si" data-x="${r.ref}">Anotar</button><button class="boton" data-a="reco-visto" data-x="${r.ref}">Ya lo vi</button>${aMedias(r)}<button class="boton" data-a="reco-no" data-x="${r.ref}">Paso</button></div></div></div>`)

// ---------- Filtro ----------
const total = (i) => i.partes.filter((p) => p.estado !== 'por_estrenar').reduce((s, p) => s + (p.eps ?? p.emitidos ?? 0) * (p.min ?? 0), 0)
/** Lo pendiente se mide por lo que te falta; lo demás, por lo que dura entero. */
const comoFiltro = (i) => ({ ...i.ficha, ...(i.videos?.length && { donde: [...(i.ficha?.donde ?? []), { n: 'Mi PC', modo: 'gratis' }] }), tipo: i.tipo, minutos: ['pendiente', 'viendo', 'pausa'].includes(i.estado) ? i.minutos : total(i) })
/** Filtros puestos: [clave, texto]. */
function activos(q) {
  return [
    q.tmax != null && ['tmax', `Hasta ${duracion(q.tmax)}`], q.tipo && ['tipo', TIPOS[q.tipo]],
    q.desde != null && q.hasta != null ? ['anios', `${q.desde} a ${q.hasta}`] : q.desde != null ? ['anios', `Desde ${q.desde}`] : q.hasta != null && ['anios', `Hasta ${q.hasta}`],
    ...Object.entries(q.gen).map(([g, v]) => [`gen:${g}`, v === 1 ? g : `Sin ${g}`]), ...q.eq.map((e) => [`eq:${e}`, e]),
    q.sitio && ['sitio', q.sitio === '*' ? 'En las mías' : q.sitio],
  ].filter(Boolean)
}
const quitables = (act) => act.map(([k, t]) => `<button class="chip activo" data-a="quitar" data-x="${esc(k)}" aria-label="Quitar filtro ${esc(t)}">${esc(t)}${ICONO.cerrar}</button>`).join('')
const botonFiltros = (v) => `<a class="chip" href="#${v}/filtros"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v2H3zm3 5h12v2H6zm3 5h6v2H9z"/></svg>Filtros</a>`
/** Géneros y nombres que se pueden elegir aquí, con cuántos títulos hay de cada uno. */
function opciones(v) {
  if (v === 'parati') return recos?.facetas ?? { gen: [], eq: [] }
  const l = datos.items.filter((i) => i.ficha && (v === 'lista' || i.estado === 'pendiente'))
  const cuenta = (de) => { const m = new Map(); for (const i of l) for (const x of de(i.ficha)) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]) }
  return { gen: cuenta((x) => [...x.generos, ...x.temas]), eq: cuenta((x) => x.equipo) }
}
function cuantos(v) {
  if (v === 'parati') return null
  return datos.items.filter((i) => (v === 'hoy' ? i.estado === 'pendiente' && i.minutos > 0 : i.estado === f.estado) && cumple(comoFiltro(i), f[v], datos.mias)).length
}
const textoTiempo = (m) => (m == null ? 'Sin límite' : `Hasta ${duracion(m)}${APODO[m] ? `, ${APODO[m]}` : ''}`)
const textoAnios = (q) => (q.desde == null && q.hasta == null ? 'Cualquier año' : q.desde == null ? `Hasta ${q.hasta}` : q.hasta == null ? `Desde ${q.desde}` : q.desde === q.hasta ? `Solo ${q.desde}` : `De ${q.desde} a ${q.hasta}`)
const textoVer = (v) => { const n = cuantos(v); return n == null ? 'Ver resultados' : n ? `Ver ${cuantas(n, 'título', 'títulos')}` : 'Ninguno cumple todo' }
function filtros() {
  const { v } = vista(), q = f[v], o = opciones(v), t = normal(buscaEq)
  const parada = q.tmax == null ? TIEMPOS.length - 1 : Math.max(0, TIEMPOS.findIndex((m) => m == null || m >= q.tmax))
  // Lo elegido se queda a la vista aunque no esté entre los más comunes, y nada cambia de lugar al tocarlo.
  const gen = o.gen.filter(([g], k) => todosGen || k < 15 || q.gen[g])
  const eq = [...q.eq.filter((e) => !o.eq.some(([x]) => x === e)).map((e) => [e, null]), ...(t ? o.eq.filter(([e]) => normal(e).includes(t)).slice(0, 20) : o.eq.filter(([e], k) => k < 12 || q.eq.includes(e)))]
  const barra = (k, min, max, val, txt) => `<input type="range" id="r-${k}" data-r="${k}" min="${min}" max="${max}" value="${val}" aria-label="${txt}" style="--p:${((val - min) / (max - min)) * 100}%">`
  const pct = (a) => ((a - ANIO[0]) / (ANIO[1] - ANIO[0])) * 100
  // Una fila por opción, con su casilla: vacía, pedida o excluida.
  const opc = (a, x, txt, on, n, no = false) => `<button type="button" class="opc${no ? ' no' : ''}" data-a="${a}" data-x="${esc(x)}" aria-pressed="${on}"${no ? ` aria-label="${esc(txt)}, excluido"` : ''}><i aria-hidden="true">${on ? ICONO.tilde : no ? ICONO.cerrar : ''}</i><span>${esc(txt)}</span>${n != null ? `<small>${n}</small>` : ''}</button>`
  return `<div class="velo"><div class="sube filtro"><div class="cab"><h1>Filtros</h1>${activos(q).length ? '<button class="enlace" data-a="limpiar">Quitar todos</button>' : ''}</div>
    <div class="par"><section><h2>Tiempo <span id="t-tmax">${textoTiempo(q.tmax)}</span></h2>${barra('tmax', 0, TIEMPOS.length - 1, parada, 'Tiempo máximo')}</section>
    <section><h2>Año <span id="t-anios">${textoAnios(q)}</span></h2><div class="doble" style="--a:${pct(q.desde ?? ANIO[0])}%;--b:${pct(q.hasta ?? ANIO[1])}%">${barra('desde', ...ANIO, q.desde ?? ANIO[0], 'Desde el año')}${barra('hasta', ...ANIO, q.hasta ?? ANIO[1], 'Hasta el año')}</div></section></div>
    ${v === 'hoy' ? `<section><h2>Tipo</h2>${segmento('f-tipo', 'Tipo', { '': 'De todo', ...TIPOS }, q.tipo)}</section>` : ''}
    <section><h2>Géneros <span>un toque lo pide, otro lo excluye</span></h2><div class="opcs">${gen.map(([g, n]) => opc('f-gen', g, g, q.gen[g] === 1, n, q.gen[g] === -1)).join('')}</div>${o.gen.length > 15 ? `<button class="enlace" data-a="todos-gen">${todosGen ? 'Ver menos' : `Ver los ${o.gen.length} géneros`}</button>` : ''}</section>
    <section><h2>Estudio, director o actor</h2><input id="busca-eq" class="campo" type="search" placeholder="MAPPA, Scorsese…" aria-label="Buscar estudio, director o actor" value="${esc(buscaEq)}" autocomplete="off"><div class="opcs">${eq.map(([e, n]) => opc('f-eq', e, e, q.eq.includes(e), n)).join('')}</div>${t && !eq.length ? '<p class="suave">Nadie con ese nombre en esta lista.</p>' : ''}</section>
    ${v === 'parati' ? '' : `<section><h2>Plataforma</h2><div class="opcs">${opc('f-sitio', '', 'Cualquiera', !q.sitio)}${opc('f-sitio', '*', 'En las mías', q.sitio === '*')}${datos.items.some((i) => i.videos?.length) ? opc('f-sitio', 'Mi PC', 'Mi PC', q.sitio === 'Mi PC', datos.items.filter((i) => i.videos?.length).length) : ''}${sitios().slice(0, 8).map(([s, n]) => opc('f-sitio', s, s, q.sitio === s, n)).join('')}</div><a class="enlace" href="#${v}/plataformas">Elegir cuáles tengo</a></section>`}
    <div class="pegado"><button class="boton si lleno" id="ver-n" data-a="cerrar">${textoVer(v)}</button></div></div></div>`
}

// ---------- Estudio: lo tuyo y qué más ha hecho ----------
const rutaEstudio = (e) => `#${vista().v}/estudio:${encodeURIComponent(e)}`
const equipoDe = (x) => (x.equipo?.length ? `<section><h2>${x.tipo === 'anime' ? 'Estudio' : 'Dirección y reparto'}</h2><div class="chips" style="margin:0">${x.equipo.map((e) => `<a class="chip" href="${rutaEstudio(e)}">${esc(e)}</a>`).join('')}</div></section>` : '')
function verEstudio(n) {
  if (estudio?.n !== n) {
    const e = (estudio = { n, lista: null })
    pedir(`/api/estudio?n=${encodeURIComponent(n)}`).then((l) => { e.lista = l }, () => { e.lista = []; e.error = true }).then(pintar)
  }
  const mios = datos.items.filter((i) => i.ficha?.equipo?.includes(n)).sort((a, b) => (b.estrellas ?? 0) - (a.estrellas ?? 0) || porAfin(a, b)), nuevos = (estudio.lista ?? []).filter((r) => !r.fuera)
  return `<div class="ficha">${CERRAR}<section><h1 style="margin-right:56px">${esc(n)}</h1></section>
    ${mios.length ? `<section><h2>En tu lista</h2><div class="rejilla">${mios.map((i) => card(i)).join('')}</div></section>` : ''}
    <section style="padding-bottom:30px"><h2>${mios.length ? 'Qué más ha hecho' : 'Lo que ha hecho'}</h2>${!estudio.lista ? '<p class="suave">Buscando…</p>' : nuevos.length ? `<div class="recos">${nuevos.map(filaReco).join('')}</div>` : `<p class="suave">${estudio.error ? 'Hace falta conexión con tu PC para buscarlo.' : 'No encontré nada más que no tengas ya.'}</p>`}</section></div>`
}

const novedad = (i) => (i.caps ? `${i.caps === 1 ? 'Salió 1 capítulo nuevo' : `Salieron ${i.caps} capítulos nuevos`}` : `Ya puedes ver: ${parte(i, i.sigue).nombre}`)
/** En qué vas, dicho en una frase. */
function situacion(i) {
  const s = parte(i, i.sigue), a = parte(i, i.anunciada)
  if (i.nueva) return `${novedad(i)}. Lo habías terminado.`
  if (i.estado === 'espera') return s ? `Terminaste lo que ha salido.${s.proximo ? ` El capítulo ${s.proximo.n} sale el ${fecha(s.proximo.en)}.` : ' Sigue en emisión.'}` : `Terminaste lo que hay. ${a.nombre}: ${a.estreno.precision === 'nada' ? 'anunciada, sin fecha' : `sale en ${a.estreno.texto}`}.`
  if (['viendo', 'pausa'].includes(i.estado) && s) return `${i.estado === 'pausa' ? 'Lo dejaste en' : 'Vas por'} ${COMUN.test(s.nombre) ? 'la ' : ''}${enFrase(s)}${i.ep ? `, capítulo ${i.ep}` : ''}.`
  return ''
}
const trata = (x) => `<section><h2>De qué trata</h2><p class="suave">${esc([...x.generos, ...x.temas].join(', '))}</p>${x.sinopsis ? `<p class="sinopsis" lang="${x.es ? 'es' : 'en'}">${esc(x.sinopsis)}</p>` : ''}</section>
  ${x.capturas?.length ? `<section><h2>Capturas</h2><div class="desliza capturas">${x.capturas.map((c, k) => `<button class="captura ancha" data-a="foto" data-x="${fotosDe(x).indexOf(c)}" aria-label="Ver la captura ${k + 1} en grande">${imagen(c)}</button>`).join('')}</div></section>` : ''}`

const MODOS = { gratis: 'gratis', alquiler: 'alquiler', compra: 'compra' }
/** Con suscripción o gratis primero; alquilar y comprar solo se ofrece si no hay otra. */
const incluidas = (x) => (x?.donde ?? []).filter((d) => ['incluido', 'gratis'].includes(d.modo))
const esMia = (d) => d.modo === 'gratis' || (d.modo === 'incluido' && (datos.mias ?? []).includes(d.n))
const laTengo = (x) => (x?.donde ?? []).some(esMia)
/** Todas las plataformas que aparecen en tu lista, con cuántos títulos trae cada una. */
function sitios() {
  const m = new Map((datos.mias ?? []).map((s) => [s, 0]))
  for (const i of datos.items) for (const d of incluidas(i.ficha)) m.set(d.n, (m.get(d.n) ?? 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])
}
const pais = () => { try { return new Intl.DisplayNames(['es'], { type: 'region' }).of(datos.pais) } catch { return 'tu país' } }
const elegirPlataformas = () => `<div class="ficha">${CERRAR}<section style="padding-top:calc(24px + env(safe-area-inset-top))"><h1 style="margin-right:56px">Mis plataformas</h1><p class="suave" style="margin-top:8px">Marca las que tienes. El número es cuántos títulos de tu lista trae cada una en ${esc(pais())}.</p>
  <div class="chips">${sitios().map(([s, n]) => chip('mia', s, s, (datos.mias ?? []).includes(s), n)).join('')}</div></section></div>`
function dondeVerlo(x) {
  const l = [...(incluidas(x).length ? incluidas(x) : x.donde ?? [])].sort((a, b) => esMia(b) - esMia(a))
  return `<section><h2>Dónde verlo en ${esc(pais())}</h2>${l.length ? `<div class="chips" style="margin:0">${l.map((d) => `<a class="chip${esMia(d) ? ' mia' : ''}" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.n)}${MODOS[d.modo] ? `<small>${MODOS[d.modo]}</small>` : ''}</a>`).join('')}</div>`
    : `<p class="suave">${x.donde === undefined ? (x.sinDonde || !x.buscando ? `Todavía no lo pude consultar para ${esc(pais())}.` : 'Buscando…') : `No aparece en ninguna plataforma de ${esc(pais())}, según JustWatch. Lo vuelvo a mirar cada mes.`}</p>`}${l.length && !laTengo(x) ? '<p class="suave" style="margin-top:8px">En ninguna de las tuyas.</p>' : ''}
    ${!l.length && x.enlaces?.length ? `<p class="suave" style="margin:10px 0 8px">Oficiales en otros países (puede que aquí no abran):</p><div class="chips" style="margin:0">${x.enlaces.map(([n, u]) => `<a class="chip" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}</a>`).join('')}</div>` : ''}</section>`
}

// ---------- Conexión con la PC (solo en la app) ----------
let pcs = null   // null mientras busca
function buscarPc() {
  const id = crypto.randomUUID()
  pcs = null
  new Promise((ok, mal) => { esperando.set(id, { ok, mal }); nativo.buscar(id) }).then((t) => { pcs = JSON.parse(t) }, () => { pcs = [] }).then(pintar)
}
async function usarPc(url, id = '') {
  nativo.ponerServidor(url, id); enLinea = null; pintar()
  // Si había una sincronización a medias, era con la dirección anterior.
  while (mandando) await new Promise((r) => setTimeout(r, 200))
  await sincronizar()
  avisar(enLinea ? 'Conectado con tu PC' : 'Ahí no responde Qué ver')
}
const conexion = () => `<div class="ficha">${CERRAR}<section style="padding-top:calc(24px + env(safe-area-inset-top));padding-bottom:30px"><h1 style="margin-right:56px">Conexión con tu PC</h1>
  <p class="suave" style="margin-top:8px">${enLinea ? `Conectado a ${esc(nativo.servidor())}.` : enLinea === false ? 'Sin conexión ahora mismo.' : 'Conectando…'} Si la dirección cambia, la app la vuelve a encontrar sola.</p>
  <h2 style="margin-top:26px">En este wifi</h2>${!pcs ? '<p class="suave" role="status">Buscando, tarda unos segundos…</p>' : pcs.length ? `<div class="res">${pcs.map((p, k) => `<button class="pc" data-a="esta-pc" data-x="${k}"><span><b>${esc(p.nombre || 'PC')}</b><small>${esc(p.url.replace('http://', ''))}</small></span><small>${enLinea && p.url === nativo.servidor() ? 'Conectada' : 'Usar esta'}</small></button>`).join('')}</div>` : '<p class="suave">No encontré ninguna. Revisa que la PC esté encendida con Qué ver funcionando, que el teléfono esté en el mismo wifi y que el firewall de la PC permita Node.</p>'}
  <button class="boton lleno" style="margin-top:14px" data-a="buscar-pc"${pcs ? '' : ' disabled'}>Buscar de nuevo</button>
  <form data-a="conectar"><h2 style="margin:30px 0 10px">Escribirla a mano</h2><input id="direccion" class="campo" inputmode="url" placeholder="192.168.1.20:4330" aria-label="Dirección de tu PC" autocomplete="off" autocapitalize="off"><button class="boton lleno" style="margin-top:10px">Conectar</button></form></section></div>`

const nuevo = { nota: '', tipo: leer('ultimoTipo', 'anime'), estado: 'pendiente', corrige: null, carpeta: null }
function anotar() {
  return `<div class="ficha">${CERRAR}<section style="padding-top:calc(24px + env(safe-area-inset-top))"><h1 style="margin-right:56px">${nuevo.carpeta ? '¿Cuál es?' : nuevo.corrige ? 'Buscar con otro nombre' : 'Anotar'}</h1>${nuevo.carpeta ? `<p class="suave" style="margin-top:8px">En tu carpeta se llama «${esc(nuevo.carpeta)}». Toca el correcto: queda en tu lista con sus capítulos, y si ya lo tenías no cambia nada más.</p>` : ''}
    <form data-a="anotar" style="margin-top:16px"><input id="nota" class="campo" placeholder="Nombre, como te acuerdes" aria-label="Nombre" maxlength="200" autocomplete="off" enterkeyhint="search" value="${esc(nuevo.nota)}">
    <p class="rotulo">Buscar en</p>${segmento('n-tipo', 'Buscar en', { anime: 'Anime', pelicula: 'Películas', serie: 'Series', '': 'Todo' }, nuevo.tipo)}
    ${nuevo.corrige ? '' : `<div class="fijo"><p class="rotulo">Al tocar un título, guardarlo como</p>${segmento('n-estado', 'Guardarlo como', { pendiente: COMO.pendiente, viendo: COMO.viendo, pausa: COMO.pausa, visto: COMO.visto }, nuevo.estado)}</div>`}
    <p class="suave" style="margin-top:16px" id="pista" role="status"></p><div class="res" id="res"></div>
    <button class="boton lleno" style="margin:18px 0 28px" id="asi">${nuevo.corrige ? 'Buscar de nuevo' : 'No está: anotarlo así'}</button></form></section></div>`
}
// Los mismos nombres en los botones y en la etiqueta de cada resultado.
const COMO = { pendiente: 'Quiero verlo', viendo: 'Lo estoy viendo', pausa: 'A medias', espera: 'Voy al día', visto: 'Ya lo vi', abandonado: 'Dropeado', extra: 'Extra de uno que tienes' }
/** Lo que tienes de un resultado: él mismo u otra temporada suya. */
const mio = (c) => datos.items.find((z) => z.uid === c.tengo) ?? datos.items.find((z) => z.ref === c.ref || z.partes.some((p) => p.id === c.ref))
/** En qué estado está un resultado de la búsqueda, o null si no lo tienes. En una saga, cada temporada por separado. */
function comoLoTengo(c) {
  const i = mio(c)
  if (!i) return null
  if (i.vistas.includes(c.ref)) return 'visto'
  if (i.partes.length < 2 || c.tipo !== 'anime' || i.estado === 'abandonado') return i.estado
  if (!parte(i, c.ref)) return 'extra'
  return i.sigue === c.ref ? i.estado : 'pendiente'
}
const sello = (c) => { const e = comoLoTengo(c), n = e === 'visto' && mio(c).estrellas; return e ? `<span class="sello ${e}">${COMO[e]}${n ? ` ${ICONO.estrella}${n}` : ''}</span>` : '<span class="sello mas" aria-hidden="true">+</span>' }
function pintarResultados() {
  const r = document.getElementById('res'), p = document.getElementById('pista')
  if (!r) return
  p.textContent = enLinea === false ? 'Sin conexión con tu PC: anótalo igual y se busca solo cuando vuelvas a casa.' : buscando ? 'Buscando…' : resultados?.length ? `¿Es alguno de estos? ${nativo || matchMedia('(pointer: coarse)').matches ? 'Mantén presionado uno' : 'Haz clic derecho en uno'} para ver su ficha.` : resultados && nuevo.nota.length > 2 ? 'No encontré nada parecido. Revisa el nombre, o anótalo y queda por identificar.' : ''
  const h = (resultados ?? []).map((c, k) => `<button type="button" data-a="elegir" data-x="${k}"><span class="port">${imagen(c.portada)}</span><span><b>${esc(c.titulo)}</b><small>${esc([c.anio, c.tipo === 'anime' ? 'Anime' : TIPOS[c.tipo]?.replace(/s$/, ''), c.detalle].filter(Boolean).join(' · '))}</small>${c.por ? `<small class="por">${esc(c.por)}</small>` : ''}</span>${nuevo.corrige ? '' : sello(c)}</button>`).join('')
  if (h !== r.previa) r.innerHTML = r.previa = h
}
// La ficha de un resultado, encima de Anotar: para reconocerlo antes de guardarlo. Al cerrarla, la búsqueda sigue como estaba.
let mira = null
function abrirResultado(k) {
  const c = resultados?.[k]
  if (!c || vista().x?.startsWith('ver:')) return
  const m = (mira = { c, k, ficha: null })
  location.hash = `${vista().v}/ver:${c.ref}`
  const q = `ref=${encodeURIComponent(c.ref)}`
  pedir(`/api/ficha?${q}&tipo=${c.tipo}`).then(async (x) => {
    m.ficha = x
    if (x.donde === undefined) { x.buscando = true; pintar(); Object.assign(x, await pedir(`/api/donde?${q}`).catch(() => ({ sinDonde: true })), { buscando: false }) }
  }, () => { m.error = true }).then(pintar)
}
function verResultado() {
  const { c, k, ficha: f, error } = mira, x = f ?? c, ps = f?.partes ?? [], e = comoLoTengo(c), u = unidad({ partes: ps }), n = temporadas({ partes: ps })
  const datosDe = [x.anio, f ? (f.tipo === 'pelicula' ? f.min && duracion(f.min) : f.eps && `${cuantas(f.eps, 'cap', 'caps')}${f.min ? ` × ${f.min} min` : ''}`) : c.detalle, n > 1 && `${n} ${u}s`]
  const boton = (v) => `<button class="boton${(e ?? nuevo.estado) === v ? ' si' : ''}" data-a="guardar-ver" data-x="${v}">${COMO[v]}</button>`
  return `<div class="ficha"><button class="cerrar" data-a="volver" aria-label="Volver a los resultados">${ICONO.cerrar}</button><div class="cartel">${imagen(f ? enGrande(apaisada(f)) : c.portada, c.portada)}<div class="dentro"><h1>${esc(x.titulo)}</h1>${f ? nombresDe(f) : ''}<p>${[esc(datosDe.filter(Boolean).join(' · ')), f && nota(f)].filter(Boolean).join(' · ')}</p></div></div>
    <section style="padding-top:12px">${e ? `<p class="suave" style="margin-bottom:10px">Ya lo tienes: ${COMO[e].toLowerCase()}.</p>` : ''}<div class="dos">${nuevo.corrige ? `<button class="boton si" data-a="elegir" data-x="${k}">Es este</button>` : e === 'extra' ? '' : ['pendiente', 'viendo', 'pausa', 'visto'].map(boton).join('')}${f ? trailer(f) : ''}</div></section>
    ${f ? `${trata(f)}${ps.length > 1 ? `<section><h2>${u === 'parte' ? 'Partes' : 'Temporadas'}</h2><ul class="partes">${ps.map((p) => `<li><div><b>${esc(p.nombre)}</b><small>${esc([p.titulo && p.titulo !== f.titulo && p.titulo !== p.nombre && p.titulo, p.eps > 1 && `${p.eps} caps`, p.min && `${p.min} min`, p.estado !== 'por_estrenar' && p.estreno.texto].filter(Boolean).join(' · '))}</small></div>${p.estado === 'por_estrenar' ? etiqueta(p) : ''}</li>`).join('')}</ul></section>` : ''}${dondeVerlo(f)}
      ${f.equipo?.length ? `<section><h2>${f.tipo === 'anime' ? 'Estudio' : 'Dirección y reparto'}</h2><p class="suave">${esc(f.equipo.join(', '))}</p></section>` : ''}<div style="height:30px"></div>`
      : `<section style="padding-bottom:30px"><p class="suave" role="status">${error ? 'No pude traer su ficha. Prueba otra vez en un momento.' : 'Trayendo su ficha…'}</p></section>`}</div>`
}
let reloj = 0
function buscarNuevo() {
  clearTimeout(reloj)
  const t = nuevo.nota.trim()
  if (t.length < 3) { resultados = null; buscando = 0; return pintarResultados() }
  // AniList permite 30 búsquedas por minuto: se espera a que dejes de escribir.
  reloj = setTimeout(async () => {
    const yo = (buscando = Date.now()); pintarResultados()
    try { const r = await pedir(`/api/buscar?q=${encodeURIComponent(t)}&tipo=${nuevo.tipo}`); if (yo === buscando) { resultados = r; enLinea = true } } catch { if (yo === buscando) { resultados = []; enLinea = nativo ? false : enLinea } }
    if (yo === buscando) { buscando = 0; pintarResultados() }
  }, 700)
}

// ---------- Pintar ----------
const app = document.getElementById('app'), hoja = document.getElementById('hoja'), encimera = document.getElementById('encimera')
const CAPA = /^(votar|vas|foto|ver|play):/
let previa = '', debajo = null
function contenido(x) {
  const de = (k) => datos.items.find((z) => z.uid === x.slice(k)), i = x && datos.items.find((z) => z.uid === x)
  if (!x) return ''
  if (x === 'plataformas') return elegirPlataformas()
  if (x === 'conexion' && nativo) return conexion()
  if (x === 'filtros') return filtros()
  if (x === '+') return hoja.dataset.x === '+' && hoja.previa ? hoja.previa : anotar()
  if (x.startsWith('estudio:')) return verEstudio(x.slice(8))
  if (x.startsWith('reco:')) { const r = recoDe(x.slice(5)); return r ? fichaReco(r) : '' }
  if (x.startsWith('ver:')) return mira?.c.ref === x.slice(4) ? verResultado() : ''
  if (x.startsWith('play:')) return cargado ? REPRODUCTOR : ''
  if (x.startsWith('foto:')) return verFoto(+x.slice(5))
  if (x.startsWith('votar:')) { const z = de(6); if (z && voto.uid !== z.uid) voto = { uid: z.uid, n: z.estrellas, texto: z.opinion ?? '', motivos: z.motivos ?? [] }; return z ? calificar(z) : '' }
  if (x.startsWith('vas:')) { const z = de(4); if (z && vas.uid !== z.uid) vas = { uid: z.uid, parte: null, n: '' }; return z ? enQueQuede(z) : '' }
  return i ? ficha(i) : ''
}
function poner(dlg, d, x, baja) {
  const activo = document.activeElement, foco = activo?.id, cursor = activo?.selectionStart, misma = dlg.dataset.x === (x ?? '')
  // Con un capítulo a medio escribir no se toca la ficha: la respuesta de la PC borraría el número.
  const cap = foco === 'cap' ? activo : null
  if (d !== (dlg.previa ?? '') && !(cap && d && misma && cap.value !== cap.defaultValue)) {
    const y = dlg.scrollTop, z = dlg.querySelector('.sube')?.scrollTop
    dlg.innerHTML = dlg.previa = d; dlg.scrollTop = misma ? y : 0
    if (misma && z) dlg.querySelector('.sube').scrollTop = z
    const e = misma && foco && dlg.querySelector(`#${CSS.escape(foco)}`)
    if (e) { e.focus({ preventScroll: true }); if (cursor != null && e.type !== 'range') e.setSelectionRange?.(cursor, cursor) }
  }
  dlg.dataset.x = x ?? ''
  dlg.classList.toggle('baja', !!d && baja); dlg.classList.toggle('visor', /^(foto|play):/.test(x ?? ''))
  if (d && !dlg.open) dlg.showModal()
  if (!d && dlg.open) dlg.close()
}
function pintar() {
  const { v, x } = vista()
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')))
  const foco = document.activeElement?.id, cursor = document.activeElement?.selectionStart
  const h = VISTAS[v]()
  if (h !== previa) { app.innerHTML = previa = h; if (foco && app.querySelector(`#${CSS.escape(foco)}`)) { const e = document.getElementById(foco); e.focus(); if (cursor != null && e.setSelectionRange) e.setSelectionRange(cursor, cursor) } }
  // Calificar, decir en qué vas y ver una imagen se abren encima: lo de abajo sigue ahí, como estaba.
  const capa = CAPA.test(x), antes = debajo
  if (!capa) debajo = x
  const arriba = capa ? contenido(x) : '', base = contenido(debajo)
  poner(hoja, base, debajo, debajo === 'filtros'); poner(encimera, arriba, capa ? x : null, !x?.startsWith('ver:'))
  if (!x?.startsWith('play:')) cine = null
  else if (arriba && cine?.v !== x.slice(5)) ponerVideo(x.slice(5))
  document.documentElement.classList.toggle('quieta', !!(base || arriba))
  if (x && !(capa ? arriba : base) && cargado) history.replaceState(null, '', `#${v}`)
  if (debajo === '+') pintarResultados()
  // Aquí y no en `hashchange`: el toque en «Anotar» ya la pintó, y sin un toque de por medio el teléfono no saca el teclado.
  if (debajo === '+' && antes !== '+') document.getElementById('nota')?.focus()
  subirAviso()
  const pend = cola.length
  document.getElementById('pie').innerHTML = `<span>${enLinea === false ? 'Sin conexión con tu PC' : enLinea ? 'Al día con tu PC' : 'Conectando'}${pend ? `, ${cuantas(pend, 'cambio por mandar', 'cambios por mandar')}` : ''}.</span>${datos.revisado ? `<span>Estrenos revisados ${esc(new Date(datos.revisado).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}.</span>` : ''}
    <a class="enlace" href="#${v}/plataformas">Mis plataformas</a>
    ${nativo ? '<button class="enlace" data-a="servidor">Conexión con tu PC</button>' : '<a class="enlace" href="https://github.com/edgarguitarist/que-ver/releases/latest">Bajar la app para Android</a>'}
    <span class="creditos">Hecho por <a href="https://github.com/edgarguitarist" target="_blank" rel="noopener">Edgar Laz</a> · <a href="https://github.com/edgarguitarist/que-ver" target="_blank" rel="noopener">Código en GitHub</a></span>`
}
let relojAviso
const aviso = document.getElementById('aviso')
// Un diálogo abierto tapa todo lo demás: el aviso va dentro del que esté encima.
function subirAviso() { const en = encimera.open ? encimera : hoja.open ? hoja : document.body; if (aviso.parentElement !== en) { en.append(aviso); aviso.offsetWidth } }
function avisar(t) { const a = aviso; subirAviso(); a.textContent = t; a.classList.add('ver'); clearTimeout(relojAviso); relojAviso = setTimeout(() => a.classList.remove('ver'), 3200) }
const cerrar = () => { location.hash = vista().v }
/** Cierra lo de encima. Si se entró directo ahí, no hay página anterior a la que volver. */
const volver = () => { if (history.length > 1) history.back(); else cerrar() }

// ---------- Acciones ----------
const recoDe = (ref) => [...['anime', 'pelicula', 'serie'].flatMap((t) => recos?.[t] ?? []), ...(estudio?.lista ?? [])].find((r) => r.ref === ref)
function anotarReco(ref, estado) {
  const r = recoDe(ref), uid = id(), enHoja = vista().x?.startsWith('reco:'); r.fuera = true
  cambiar('agregar', { uid, nota: r.titulo, tipo: r.tipo, estado, ref, ficha: r })
  avisar({ visto: 'Guardado como visto', viendo: 'Guardado en «Viendo»', pausa: 'Guardado en «A medias»' }[estado] ?? 'Anotado')
  // Lo visto se califica enseguida, y de lo que quedó a medias se pregunta por dónde vas. Esa hoja ocupa el lugar de la
  // ficha, para que al cerrarla vuelvas a la lista.
  const luego = { visto: (u) => abrirVoto(u, null, true), viendo: abrirVas, pausa: abrirVas }[estado]
  if (luego) { if (enHoja) history.replaceState(null, '', `#${vista().v}`); luego(uid) } else if (enHoja) history.back()
}
/** Tocar un resultado lo deja en el estado elegido arriba, tantas veces como haga falta y sin cerrar Anotar. */
function ponerEstado(c, e = nuevo.estado) {
  const i = mio(c), hoy = comoLoTengo(c)
  if (nuevo.carpeta) cambiar('carpeta', { nombre: nuevo.carpeta, ref: c.ref, tipo: c.tipo })
  if (hoy === 'extra') return avisar(`Es un extra de «${titulo(i)}», que ya tienes`)
  if (i) c.tengo = i.uid
  if (!i) cambiar('agregar', { uid: (c.tengo = id()), nota: c.titulo, tipo: c.tipo, estado: e, ref: c.ref })
  else if (hoy !== e && !(e === 'visto' && hoy === 'espera')) {
    const uid = i.uid, suya = i.partes.length > 1 && parte(i, c.ref)
    if (e === 'visto' && suya) for (const p of vistoHasta(i.partes, c.ref, i.vistas, i.base).vistas.filter((p) => !i.vistas.includes(p))) cambiar('parte', { uid, parte: p, vista: true })
    // «Quiero verlo» sobre una temporada solo la desmarca a ella: lo que viste de las demás no se pierde.
    else if (e === 'pendiente' && suya && i.vistas.some((p) => p !== c.ref)) cambiar('parte', { uid, parte: c.ref, vista: false })
    else cambiar('estado', { uid, estado: e })
  }
  pintarResultados()
  if (e === 'visto') abrirVoto(c.tengo, null, true)
  else if (e === 'viendo' || e === 'pausa') abrirVas(c.tengo, c.ref)
  else avisar(hoy === e ? `Ya estaba en «${COMO[e]}»` : `${c.titulo}: «${COMO[e]}»`)
}
/** Cambia el filtro de la pantalla actual. «Para ti» lo calcula la PC; el resto, el propio teléfono. */
function filtrar(cambio) {
  const { v } = vista()
  cambio(f[v]); salto = 0; limite = 90
  if (v === 'parati') { clearTimeout(filtrar.reloj); filtrar.reloj = setTimeout(cargarRecos, 350) }
}
const HACER = {
  mia: (b) => { const m = datos.mias ?? [], s = b.dataset.x; cambiar('plataformas', { lista: m.includes(s) ? m.filter((z) => z !== s) : [...m, s] }) },
  'f-tipo': (b) => filtrar((q) => { q.tipo = b.dataset.x }), 'f-sitio': (b) => { if (b.dataset.x === '*' && !datos.mias?.length) location.hash = `${vista().v}/plataformas`; filtrar((q) => { q.sitio = b.dataset.x }) },
  'f-gen': (b) => filtrar((q) => { const g = b.dataset.x, v = { 1: -1, [-1]: 0 }[q.gen[g]] ?? 1; if (v) q.gen[g] = v; else delete q.gen[g] }),
  'f-eq': (b) => filtrar((q) => { const e = b.dataset.x; q.eq = q.eq.includes(e) ? q.eq.filter((x) => x !== e) : [...q.eq, e] }),
  'todos-gen': () => { todosGen = !todosGen }, limpiar: () => { buscaEq = ''; f[vista().v] = filtroLimpio(null); filtrar(() => {}) },
  quitar: (b) => filtrar((q) => { const [k, x] = b.dataset.x.split(/:(.*)/); if (k === 'gen') delete q.gen[x]; else if (k === 'eq') q.eq = q.eq.filter((e) => e !== x); else if (k === 'anios') q.desde = q.hasta = null; else q[k] = k === 'tmax' ? null : '' }),
  otra: () => { salto++ },
  'estado-l': (b) => { f.estado = b.dataset.x; f.q = ''; limite = 90 }, tipoR: (b) => { f.tipoR = b.dataset.x }, 'mas-lista': () => { limite += 120 },
  empezar: (b) => { const i = datos.items.find((z) => z.uid === b.dataset.u); if (i.tipo !== 'pelicula' && i.estado === 'pendiente') cambiar('estado', { uid: i.uid, estado: 'viendo' }); location.hash = `hoy/${encodeURIComponent(i.uid)}` },
  votar: (b) => abrirVoto(b.dataset.u, +b.dataset.x), estrella: (b) => { voto.n = +b.dataset.x }, volver: () => { volver(); return false },
  motivo: (b) => { const m = b.dataset.x; voto.motivos = voto.motivos.includes(m) ? voto.motivos.filter((x) => x !== m) : [...voto.motivos, m] },
  'voto-hasta': (b) => { voto.hasta = b.dataset.x },
  'guardar-voto': () => {
    const i = datos.items.find((z) => z.uid === voto.uid)
    if (voto.hasta) for (const m of marcasHasta(i.partes, i.vistas, voto.hasta)) cambiar('parte', { uid: i.uid, ...m })
    const motivos = conPegas(i) ? voto.motivos : []
    if (voto.n || motivos.length) cambiar('calificar', { uid: voto.uid, estrellas: voto.n ?? null, opinion: voto.texto.trim(), motivos })
    avisar('Guardado'); volver(); return false },
  'abrir-agregar': () => { Object.assign(nuevo, { nota: '', estado: 'pendiente', corrige: null, carpeta: null }); resultados = null; hoja.previa = ''; location.hash = `${vista().v}/+` },
  corregir: (b) => { const i = datos.items.find((z) => z.uid === b.dataset.u); Object.assign(nuevo, { nota: i.nota, tipo: i.tipo ?? '', corrige: i.uid, carpeta: null }); resultados = null; hoja.previa = ''; location.hash = `${vista().v}/+`; buscarNuevo() },
  cerrar, 'es-este': (b) => { cambiar('identificar', { uid: b.dataset.u, ref: b.dataset.x, tipo: b.dataset.t }); avisar('Listo, traigo su ficha') },
  estado: (b) => { cambiar('estado', { uid: b.dataset.u, estado: b.dataset.x }); preguntarVoto(b.dataset.u) },
  parte: (b) => { const vista = b.getAttribute('aria-pressed') !== 'true'; cambiar('parte', { uid: b.dataset.u, parte: b.dataset.x, vista }); if (vista) preguntarVoto(b.dataset.u) },
  ep: (b) => {
    const uid = b.dataset.u, n = +b.dataset.x, i = datos.items.find((z) => z.uid === uid), p = parte(i, i.sigue)
    if (i.estado === 'pausa' && n === i.ep + 1) cambiar('estado', { uid, estado: 'viendo' })   // vio uno más: lo retomó
    if (p.estado === 'emitida' && p.eps && n >= p.eps) { cambiar('parte', { uid, parte: p.id, vista: true }); avisar(`${p.nombre} terminada`); preguntarVoto(uid) } else cambiar('ep', { uid, n, parte: p.id })
  },
  voy: (b) => cambiar('ep', { uid: b.dataset.u, n: 0, parte: b.dataset.x }),
  // Dos toques para borrar: el primero solo cambia el texto del botón.
  borrar: (b) => { if (b.dataset.seguro) { cambiar('borrar', { uid: b.dataset.u }); avisar('Quitado') } else { b.dataset.seguro = 1; b.textContent = 'Toca otra vez para quitarlo'; return false } },
  'n-tipo': (b) => { nuevo.tipo = b.dataset.x; guardar('ultimoTipo', nuevo.tipo); marcar(b); buscarNuevo(); return false },
  'n-estado': (b) => { nuevo.estado = b.dataset.x; marcar(b); return false },
  elegir: (b) => {
    const c = resultados[+b.dataset.x]
    if (nuevo.carpeta) {
      cambiar('carpeta', { nombre: nuevo.carpeta, ref: c.ref, tipo: c.tipo })
      if (!mio(c)) cambiar('agregar', { uid: id(), nota: c.titulo, tipo: c.tipo, estado: nuevo.estado, ref: c.ref })
      cerrar(); avisar(`${c.titulo}: en tu PC`); return
    }
    if (!nuevo.corrige) { ponerEstado(c); return false }
    cambiar('identificar', { uid: nuevo.corrige, ref: c.ref, tipo: c.tipo })
    cerrar(); avisar(`Anotado: ${c.titulo}`)
  },
  'guardar-ver': (b) => { history.replaceState(null, '', `#${vista().v}/+`); ponerEstado(mira.c, b.dataset.x) },
  'ver-reco': (b) => {
    const r = recoDe(b.dataset.x)
    location.hash = `${vista().v}/reco:${r.ref}`
    if (r.donde === undefined && !r.sinDonde) r.buscando = true, pedir(`/api/donde?ref=${r.ref}`).then((d) => Object.assign(r, d), () => { r.sinDonde = true }).then(pintar)
  }, 'reco-si': (b) => anotarReco(b.dataset.x, 'pendiente'), 'reco-visto': (b) => anotarReco(b.dataset.x, 'visto'), 'reco-medias': (b) => anotarReco(b.dataset.x, 'pausa'),
  foto: (b) => { location.hash = `${vista().v}/foto:${b.dataset.x}` }, pasar: (b) => { pasar(+b.dataset.x); return false },
  'abrir-vas': (b) => abrirVas(b.dataset.u), 'vas-parte': (b) => { vas.parte = b.dataset.x; vas.n = '' },
  'guardar-vas': () => {
    const i = datos.items.find((z) => z.uid === vas.uid), p = parteVas(i), n = Math.min(Math.max(0, Math.round(+vas.n) || 0), p?.eps ?? p?.emitidos ?? 5000)
    // Antes de que lleguen sus temporadas ya se puede decir el capítulo.
    if (!p) { if (n) cambiar('ep', { uid: i.uid, n, ...(vas.parte && { parte: vas.parte }) }); avisar('Guardado'); history.back(); return false }
    for (const a of anteriores(i.partes, i.vistas, p.id)) cambiar('parte', { uid: i.uid, parte: a, vista: true })
    if (p.estado === 'emitida' && p.eps && n >= p.eps) cambiar('parte', { uid: i.uid, parte: p.id, vista: true })
    else {
      if (i.vistas.includes(p.id)) cambiar('parte', { uid: i.uid, parte: p.id, vista: false })   // la tenías por vista entera
      cambiar('ep', { uid: i.uid, n, parte: p.id })
    }
    avisar('Guardado'); history.back(); return false
  },
  'reco-no': (b) => { recoDe(b.dataset.x).fuera = true; cambiar('descartar', { ref: b.dataset.x }); if (vista().x?.startsWith('reco:')) history.back() },
  // En la app, en su propia pantalla: ver Cine.kt.
  'ver-cap': (b) => { if (nativo) return nativo.ver(b.dataset.x), false; location.hash = `${vista().v}/play:${b.dataset.x}` }, 'otro-cap': () => { otroCap(); return false },
  suelto: (b) => { Object.assign(nuevo, { nota: b.dataset.x, tipo: 'anime', estado: 'pendiente', corrige: null, carpeta: b.dataset.x }); resultados = null; hoja.previa = ''; location.hash = `${vista().v}/+`; buscarNuevo() },
  servidor: () => { location.hash = `${vista().v}/conexion`; buscarPc() }, 'buscar-pc': () => { buscarPc() },
  'esta-pc': (b) => { const p = pcs[+b.dataset.x]; usarPc(p.url, p.id) },
}
const marcar = (b) => b.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', c === b))
// Clic derecho en la PC, o mantener presionado en el teléfono, sobre un resultado de Anotar: su ficha.
let dedo = null, mantenido = false
const soltar = () => { clearTimeout(dedo?.t); dedo = null }
const resultadoEn = (e) => e.target.closest?.('#res [data-a=elegir]')
document.addEventListener('contextmenu', (e) => { const b = resultadoEn(e); if (b) { e.preventDefault(); soltar(); mantenido = e.pointerType === 'touch'; abrirResultado(+b.dataset.x) } })
document.addEventListener('pointerdown', (e) => {
  mantenido = false; soltar()
  const b = resultadoEn(e)
  if (b && e.pointerType === 'touch') dedo = { x: e.clientX, y: e.clientY, t: setTimeout(() => { mantenido = true; soltar(); abrirResultado(+b.dataset.x) }, 500) }
})
document.addEventListener('pointermove', (e) => { if (dedo && Math.hypot(e.clientX - dedo.x, e.clientY - dedo.y) > 10) soltar() })
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, soltar)
// Al levantar el dedo después de mantenerlo no se guarda nada.
document.addEventListener('click', (e) => { if (mantenido) { mantenido = false; e.preventDefault(); e.stopImmediatePropagation() } }, true)
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]')
  if (!b || !HACER[b.dataset.a]) return
  if (HACER[b.dataset.a](b) !== false) { guardar('filtros', { ...f, q: '' }); pintar() }
})
// En la web el tráiler se ve aquí mismo; en la app, el enlace lo abre YouTube.
hoja.addEventListener('click', (e) => {
  const t = e.target.closest('.trailer')
  if (!t || nativo) return
  e.preventDefault()
  hoja.querySelector('.video')?.remove()
  ;(t.closest('.dos') ?? t).insertAdjacentHTML('beforebegin', `<iframe class="video" src="https://www.youtube-nocookie.com/embed/${esc(t.dataset.t)}?autoplay=1&cc_load_policy=1&cc_lang_pref=es&hl=es" title="Tráiler" allow="autoplay; fullscreen; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`)
})
// Enter en el nombre solo esconde el teclado: se guarda al tocar el título, o con el botón de abajo.
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'nota') { e.preventDefault(); e.target.blur() } })
document.addEventListener('submit', (e) => {
  e.preventDefault()
  if (e.target.dataset.a === 'conectar') { const d = document.getElementById('direccion').value.trim(); if (d) usarPc(d); return }
  const nota = nuevo.nota.trim()
  if (!nota) return document.getElementById('nota').focus()
  if (nuevo.corrige) { cambiar('renombrar', { uid: nuevo.corrige, nota, tipo: nuevo.tipo || null }); cerrar() }
  else {
    cambiar('agregar', { uid: id(), nota, tipo: nuevo.tipo || null, estado: nuevo.estado })
    // Queda abierto y vacío, para seguir con el siguiente.
    nuevo.nota = document.getElementById('nota').value = ''; buscarNuevo(); document.getElementById('nota').focus()
  }
  avisar(enLinea === false ? 'Anotado. Se manda cuando vuelvas a tu red' : 'Anotado, busco su ficha')
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'busca-eq') { buscaEq = e.target.value; pintar() }
  // Mientras se arrastra la barra solo cambian los textos: volver a pintarla cortaría el gesto.
  if (e.target.dataset.r) { moverBarra(e.target); return }
  if (e.target.id === 'opinion') voto.texto = e.target.value
  if (e.target.id === 'vas-n') vas.n = e.target.value
  if (e.target.id === 'nota') { nuevo.nota = e.target.value; buscarNuevo() }
  const k = e.target.dataset.f
  if (k) { f[k] = e.target.value; limite = 90; guardar('filtros', { ...f, q: '' }); pintar() }
})
function moverBarra(b) {
  const { v } = vista(), q = f[v], n = +b.value, k = b.dataset.r
  if (k === 'tmax') q.tmax = TIEMPOS[n]
  else {
    q[k] = n === ANIO[k === 'desde' ? 0 : 1] ? null : n
    // Si se cruzan, el otro extremo acompaña.
    const otro = k === 'desde' ? 'hasta' : 'desde', o = document.getElementById(`r-${otro}`)
    if (k === 'desde' ? n > +o.value : n < +o.value) { o.value = n; q[otro] = n; llenar(o) }
  }
  llenar(b)
  document.getElementById('t-tmax').textContent = textoTiempo(q.tmax); document.getElementById('t-anios').textContent = textoAnios(q); document.getElementById('ver-n').textContent = textoVer(v)
}
function llenar(b) {
  const p = `${((b.value - b.min) / (b.max - b.min)) * 100}%`
  b.style.setProperty('--p', p); b.parentElement.style.setProperty(b.dataset.r === 'desde' ? '--a' : '--b', p)
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'cap') {
    const n = Math.round(+e.target.value)
    if (e.target.value === '' || !(n >= 0)) e.target.value = e.target.defaultValue
    else { e.target.defaultValue = e.target.value; HACER.ep({ dataset: { u: e.target.dataset.u, x: Math.min(n, +e.target.max) } }) }
    return
  }
  if (e.target.dataset.r) { filtrar(() => {}); guardar('filtros', { ...f, q: '' }); pintar() }
})
hoja.addEventListener('cancel', (e) => { e.preventDefault(); cerrar() })
encimera.addEventListener('cancel', (e) => { e.preventDefault(); volver() })
encimera.addEventListener('click', (e) => { if (e.target === encimera || /^(velo|foto)\b/.test(e.target.className)) volver() })
document.addEventListener('keydown', (e) => { if (vista().x?.startsWith('foto:') && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); pasar(e.key === 'ArrowLeft' ? -1 : 1) } })
for (const [t, f] of [['timeupdate', alAvanzar], ['ended', alTerminar], ['loadedmetadata', siNoSeVe], ['error', siNoSeVe]]) encimera.addEventListener(t, f, true)   // estos avisos no suben solos
encimera.addEventListener('change', (e) => {
  if (e.target.id !== 'cine-a') return
  const v = document.getElementById('video'), t = v.currentTime
  guardar('audio', cine.audios[+e.target.value].idioma); v.src = fuente(cine.v, e.target.value); v.currentTime = t; v.play().catch(() => {})
})
let desde = null
encimera.addEventListener('touchstart', (e) => { desde = e.touches.length === 1 ? e.touches[0].clientX : null }, { passive: true })
encimera.addEventListener('touchend', (e) => { const d = desde == null ? 0 : e.changedTouches[0].clientX - desde; if (vista().x?.startsWith('foto:') && Math.abs(d) > 50) pasar(d < 0 ? 1 : -1) })
hoja.addEventListener('click', (e) => { if (e.target === hoja || e.target.classList.contains('velo')) cerrar() })
let vistaPrevia = vista().v
addEventListener('hashchange', () => { const { v } = vista(); pintar(); if (v !== vistaPrevia) { scrollTo(0, 0); vistaPrevia = v } })
addEventListener('online', sincronizar)
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar() })
setInterval(() => { if (!document.hidden && (cola.length || enLinea === false)) sincronizar() }, 30000)
pintar(); sincronizar()
