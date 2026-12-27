import { enQueVas, normal, segunVistas } from './nucleo.js'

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
let recos = leer('recos', null)
let enLinea = null, mandando = false, cargado = datos.items.length > 0
const id = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`   // en http de red local no hay randomUUID

const recalcular = (i) => Object.assign(i, enQueVas(i.base, i.partes, i.vistas))
// Lo mismo que hace el servidor, para que la pantalla responda al instante; su respuesta lo reemplaza.
const LOCAL = {
  agregar: (c) => datos.items.some((i) => i.uid === c.uid) || datos.items.unshift(recalcular({ uid: c.uid, nota: c.nota, tipo: c.tipo, gusto: null, creado: Date.now(), base: { estado: c.estado ?? 'pendiente', ep: 0 }, partes: [], vistas: [], ficha: c.ficha, porque: [] })),
  estado: (c, i) => {
    i.base.estado = c.estado
    if (c.estado === 'pendiente') { i.vistas = []; i.base.ep = 0 }
    if (c.estado === 'visto') { i.vistas = i.partes.filter((p) => p.estado === 'emitida').map((p) => p.id); i.base.ep = i.partes.find((p) => p.estado === 'en_emision')?.emitidos ?? 0 }
  },
  parte: (c, i) => { i.vistas = i.vistas.filter((v) => v !== c.parte).concat(c.vista ? c.parte : []); i.base = { estado: segunVistas(i.partes, i.vistas), ep: 0 } },
  ep: (c, i) => { i.base = { estado: c.n ? 'viendo' : i.base.estado, ep: c.n } },
  gusto: (c, i) => { i.gusto = c.gusto },
  borrar: (c) => { datos.items = datos.items.filter((i) => i.uid !== c.uid) },
  identificar: (c, i) => { i.candidatos = null; i.buscado = false },
  renombrar: (c, i) => { i.nota = c.nota; i.candidatos = null; i.buscado = false },
  descartar: () => {},
  plataformas: (c) => { datos.mias = c.lista },
}
function aplicarLocal(c) {
  const i = datos.items.find((x) => x.uid === c.uid)
  if (!i && !['agregar', 'descartar', 'plataformas'].includes(c.op)) return
  LOCAL[c.op](c, i)
  if (i) { i.cambiado = Date.now(); recalcular(i) }
}
function cambiar(op, x = {}) {
  const c = { op, id: id(), ...x }
  aplicarLocal(c)
  delete c.ficha
  cola.push(c); guardarCola(); guardar('datos', datos)
  pintar(); sincronizar()
}
function guardarCola() { guardar('cola', cola); nativo?.guardarCola(JSON.stringify(cola)) }

async function sincronizar() {
  if (mandando) return
  mandando = true
  try {
    const van = [...cola]
    const r = van.length ? await pedir('/api/sync', { cambios: van }) : await pedir('/api/estado')
    // Un «identificar» que falló por red se guarda; los demás errores no se arreglan repitiendo.
    const repetir = new Set((r.errores ?? []).filter((e) => e.reintentar).map((e) => e.id))
    for (const e of r.errores ?? []) avisar(e.error)
    const mandadas = new Set(van.map((c) => c.id))
    cola = cola.filter((c) => !mandadas.has(c.id) || repetir.has(c.id))
    datos = { items: r.items, revisado: r.revisado, mias: r.mias, ahora: Date.now() }
    cola.filter((c) => !mandadas.has(c.id)).forEach(aplicarLocal)
    if (van.length) { recos = null; if (vista().v === 'parati') cargarRecos() }
    enLinea = true; cargado = true
    guardarCola(); guardar('datos', datos)
  } catch (e) { enLinea = false; if (!cargado) console.warn(e) } finally { mandando = false }
  pintar()
  if (enLinea && (cola.length || datos.items.some((i) => !i.ref && !i.buscado))) setTimeout(sincronizar, 5000)
}
async function cargarRecos() {
  try { recos = await pedir('/api/parati'); guardar('recos', recos) } catch { if (!recos) recos = { error: true } }
  pintar()
}

// ---------- Textos ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const ESTADOS = { pendiente: 'Por ver', viendo: 'A medias', espera: 'Esperando', visto: 'Vistos', abandonado: 'Dropeados' }
const TIPOS = { anime: 'Anime', pelicula: 'Películas', serie: 'Series' }
const TIEMPOS = [['120', '2 horas'], ['330', 'Una tarde'], ['900', 'Un finde'], ['', 'Sin apuro']]
const duracion = (m) => { m = Math.round(m); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` }
const titulo = (i) => i.ficha?.titulo ?? i.nota
const parte = (i, pid) => i.partes.find((p) => p.id === pid)
const cuantas = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
const temporadas = (i) => i.partes.filter((p) => p.nombre.startsWith('Temporada') && p.estado !== 'por_estrenar').length
/** «12 caps × 24 min», de lo que toca ver. */
function medida(i) {
  if (i.tipo === 'pelicula') return i.ficha?.min ? duracion(i.ficha.min) : 'Película'
  const p = parte(i, i.sigue) ?? i.partes.find((x) => x.estado !== 'por_estrenar') ?? i.partes[0]
  if (!p) return i.ficha ? 'Sin estrenar' : ''
  const t = temporadas(i), eps = p.eps ?? p.emitidos
  return [eps && (p.formato === 'MOVIE' ? 'Película' : cuantas(eps, 'cap', 'caps')) + (p.min ? ` × ${p.min} min` : ''), t > 1 && `${t} temporadas`].filter(Boolean).join(' · ') || p.estreno.texto
}
const dias = (e) => { const s = String(e.orden), d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6)); return Math.ceil((d - Date.now()) / 864e5) }
function etiqueta(p) {
  const e = p.estreno
  const [a, b] = {
    dia: () => { const n = dias(e); return [e.texto.replace(/ \d{4}$/, ''), n > 1 && n < 100 ? `en ${n} días` : n === 1 ? 'mañana' : n === 0 ? 'hoy' : e.texto.slice(-4)] },
    mes: () => [e.texto, ''], anio: () => [e.texto, 'sin mes aún'], nada: () => ['Anunciada', 'sin fecha'],
    estacion: () => { const [x, y] = e.texto.split(' ('); return [x, y.slice(0, -1)] },
  }[e.precision]()
  return `<span class="estreno ${e.estacion ?? ''}">${esc(a)}${b ? `<small>${esc(b)}</small>` : ''}</span>`
}
const imagen = (url, alt = '') => (url ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '')
function portada(i, { estreno = true } = {}) {
  const p = estreno && (parte(i, i.anunciada)), sig = parte(i, i.sigue)
  const esq = i.nueva && sig ? `<span class="esta nueva">${esc(sig.nombre)}</span>`
    : i.estado === 'espera' && sig?.proximo ? `<span class="esta">Cap. ${sig.proximo.n} · ${fecha(sig.proximo.en)}</span>`
    : i.estado === 'viendo' && i.ep ? `<span class="esta">Vas por el ${i.ep}</span>` : ''
  return `<span class="port"><span class="sin">${esc(titulo(i))}</span>${imagen(i.ficha?.portada)}${p ? etiqueta(p) : ''}${esq}</span>`
}
const fecha = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' })
const card = (i, pie) => `<a class="card" href="#${vista().v}/${encodeURIComponent(i.uid)}">${portada(i)}<h3>${esc(titulo(i))}</h3><p>${esc(pie ?? medida(i))}</p></a>`
const chip = (a, v, txt, on, n) => `<button class="chip" data-a="${a}" data-x="${esc(v)}" aria-pressed="${on}">${esc(txt)}${n != null ? `<small>${n}</small>` : ''}</button>`

// ---------- Vistas ----------
const f = leer('filtros', { tiempo: '330', tipoHoy: '', estado: 'pendiente', tipo: '', cuanto: '', genero: '', sitio: '', orden: 'afin', q: '', tipoR: 'anime' })
let salto = 0, resultados = null, buscando = 0, limite = 90
const vista = () => { const [v, x] = location.hash.slice(1).split('/'); return { v: ['hoy', 'lista', 'parati'].includes(v) ? v : 'hoy', x: x ? decodeURIComponent(x) : null } }
const porAfin = (a, b) => (b.afin ?? -9) - (a.afin ?? -9)

const VISTAS = {
  hoy() {
    const it = datos.items
    if (!it.length) return `<div class="hoy"><h1>${cargado || enLinea ? 'Todavía no hay nada anotado' : enLinea === false ? 'No encuentro el servidor' : 'Cargando tu lista…'}</h1><p class="vacio">${enLinea === false ? 'Conéctate a la red de tu casa una primera vez para traer la lista. Mientras tanto puedes anotar: se manda sola después.' : 'Toca «Anotar» para empezar.'}</p></div>`
    const cabe = it.filter((i) => ['pendiente', 'viendo'].includes(i.estado) && i.minutos > 0 && (!f.tiempo || i.minutos <= +f.tiempo) && (!f.tipoHoy || i.tipo === f.tipoHoy) && (!f.mias || laTengo(i.ficha))).sort(porAfin)
    const e = cabe[salto % (cabe.length || 1)]
    const dudas = it.filter((i) => !i.ref && i.buscado), nuevas = it.filter((i) => i.nueva && i.estado === 'viendo' && i.base.estado === 'visto')
    const medias = it.filter((i) => i.estado === 'viendo' && !nuevas.includes(i)).sort((a, b) => b.cambiado - a.cambiado)
    const orden = (a, b) => parte(a, a.anunciada).estreno.orden - parte(b, b.anunciada).estreno.orden
    const esperas = it.filter((i) => i.estado === 'espera').sort((a, b) => (a.anunciada && b.anunciada ? orden(a, b) : a.anunciada ? 1 : -1))
    const anuncios = it.filter((i) => i.anunciada && i.estado !== 'espera' && i.estado !== 'abandonado' && parte(i, i.anunciada).estreno.precision !== 'nada').sort(orden)
    const fila = (t, l, pie, extra = '') => (l.length ? `<section><div class="cab"><h2>${t}</h2>${extra}</div><div class="fila">${l.slice(0, 30).map((i) => card(i, pie?.(i))).join('')}</div></section>` : '')
    return `<div class="hoy"><div class="telon">${imagen(e?.ficha.fondo ?? e?.ficha.portada)}</div>
      <h1>¿Cuánto tiempo tienes?</h1>
      <div class="chips">${TIEMPOS.map(([v, t]) => chip('tiempo', v, t, f.tiempo === v)).join('')}</div>
      <div class="chips">${chip('tipoHoy', '', 'Todo', !f.tipoHoy)}${Object.entries(TIPOS).map(([v, t]) => chip('tipoHoy', v, t, f.tipoHoy === v)).join('')}${chip('mias', '', 'En mis plataformas', !!f.mias)}</div>
      ${e ? `<div class="elegida"><a href="#hoy/${encodeURIComponent(e.uid)}">${portada(e, { estreno: false })}</a><div>
        <h2>${esc(titulo(e))}</h2><p class="dura">${esc(medida(e))}${e.tipo === 'pelicula' ? '' : ` · ${duracion(e.minutos)}`}</p>
        ${incluidas(e.ficha).length ? `<p>En ${esc([...incluidas(e.ficha)].sort((a, b) => esMia(b) - esMia(a)).slice(0, 3).map((d) => d.n).join(', '))}</p>` : ''}
        <p class="suave">${esc((e.porque?.length ? e.porque : e.ficha.generos.slice(0, 3)).join(', '))}</p>
        <div class="botones"><button class="boton si" data-a="empezar" data-u="${esc(e.uid)}">${e.tipo === 'pelicula' ? 'Ver ficha' : e.estado === 'viendo' ? 'Seguir' : 'Empezar'}</button>${cabe.length > 1 ? `<button class="boton" data-a="otra">Otra (${cuantas(cabe.length - 1, 'más', 'más')})</button>` : ''}</div>
      </div><div class="otras">${[1, 2, 3, 4].map((k) => cabe[(salto + k) % cabe.length]).filter((x, k) => k + 1 < cabe.length).map((x) => card(x)).join('')}</div></div>` : `<p class="vacio">No tienes nada así. Prueba con más tiempo${f.mias ? ', con todas las plataformas' : ''} o con otro tipo.</p>`}</div>
      ${fila('Salió temporada nueva', nuevas, (i) => `Ya puedes ver: ${parte(i, i.sigue).nombre}`)}
      ${fila('Estás esperando', esperas, (i) => (i.anunciada ? parte(i, i.anunciada).nombre : 'Al día, en emisión'))}
      ${fila('Sigue viendo', medias, (i) => { const p = parte(i, i.sigue); return p ? `${p.nombre}${i.ep ? `, cap. ${i.ep + 1}` : ''} · faltan ${duracion(i.minutos ?? 0)}` : '' })}
      ${fila('Por estrenar, de tu lista', anuncios, (i) => parte(i, i.anunciada).nombre)}
      ${dudas.length ? `<section><div class="cab"><h2>¿Cuál de estos es?</h2><span class="suave">${dudas.length} sin identificar</span></div>${dudas.slice(0, 1).map(duda).join('')}</section>` : ''}`
  },
  lista() {
    const t = normal(f.q)
    const base = datos.items.filter((i) => (!f.tipo || i.tipo === f.tipo) && (!f.sitio || (f.sitio === '*' ? laTengo(i.ficha) : incluidas(i.ficha).some((d) => d.n === f.sitio))) && (!f.genero || i.ficha?.generos.includes(f.genero) || i.ficha?.temas.includes(f.genero))
      && (!f.cuanto || (i.minutos > 0 && i.minutos <= +f.cuanto) || (!['pendiente', 'viendo'].includes(i.estado) && i.partes.reduce((s, p) => s + (p.eps ?? 0) * (p.min ?? 0), 0) <= +f.cuanto)))
    // Se busca por cualquiera de sus nombres (japonés, inglés, sinónimos) y por lo que anotaste.
    const hallados = t ? base.filter((i) => [i.nota, ...(i.ficha?.nombres ?? [])].some((n) => normal(n).includes(t))) : null
    const lista = (hallados ?? base.filter((i) => i.estado === f.estado)).sort({
      afin: porAfin, nuevo: (a, b) => b.creado - a.creado, corto: (a, b) => (a.minutos || 1e9) - (b.minutos || 1e9),
      nota: (a, b) => (b.ficha?.nota ?? 0) - (a.ficha?.nota ?? 0), az: (a, b) => titulo(a).localeCompare(titulo(b), 'es'),
    }[f.orden])
    const gs = [...new Set(datos.items.flatMap((i) => [...(i.ficha?.generos ?? []), ...(i.ficha?.temas ?? [])]))].map((g) => [g, datos.items.filter((i) => i.ficha?.generos.includes(g) || i.ficha?.temas.includes(g)).length]).filter(([, c]) => c > 2).sort((a, b) => a[0].localeCompare(b[0], 'es'))
    const sel = (k, nombre, ops) => `<select id="s-${k}" data-f="${k}" aria-label="${nombre}">${ops.map(([v, x]) => `<option value="${esc(v)}"${f[k] === v ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`
    return `<section class="busca"><input id="q" class="campo" type="search" data-f="q" placeholder="Buscar en tu lista por cualquier nombre" aria-label="Buscar en tu lista" value="${esc(f.q)}" autocomplete="off"></section>
      <section style="padding-top:0"><div class="chips fila">${Object.entries(ESTADOS).map(([v, x]) => chip('estado-l', v, x, !t && f.estado === v, base.filter((i) => i.estado === v).length)).join('')}</div>
      <div class="selects">${sel('tipo', 'Tipo', [['', 'Tipo'], ...Object.entries(TIPOS)])}${sel('cuanto', 'Duración', [['', 'Duración'], ...TIEMPOS.slice(0, 3)])}${sel('sitio', 'Plataforma', [['', 'Plataforma'], ['*', 'En las mías'], ...sitios().map(([s, c]) => [s, `${s} (${c})`])])}${sel('genero', 'Género', [['', 'Género'], ...gs.map(([g, c]) => [g, `${g} (${c})`])])}${sel('orden', 'Orden', [['afin', 'Más para ti'], ['corto', 'Más cortos'], ['nota', 'Mejor nota'], ['nuevo', 'Recién anotados'], ['az', 'A–Z']])}</div>
      <p class="suave" style="margin:14px 0">${cuantas(lista.length, 'título', 'títulos')}${t ? ' en toda tu lista' : ''}</p>
      <div class="rejilla">${lista.slice(0, limite).map((i) => card(i)).join('')}</div>
      ${lista.length > limite ? `<div class="botones"><button class="boton" data-a="mas-lista">Ver ${lista.length - limite} más</button></div>` : ''}
      ${lista.length ? '' : `<p class="vacio">Nada por aquí con esos filtros.${t ? ' Si no lo tienes, tócale a «Anotar».' : ''}</p>`}</section>`
  },
  parati() {
    if (!recos) { cargarRecos(); return '<section><h1>Para ti</h1><p class="vacio">Buscando lo que te puede gustar…</p></section>' }
    if (recos.error) return '<section><h1>Para ti</h1><p class="vacio">Hace falta conexión con tu PC para calcular las recomendaciones.</p></section>'
    const l = (recos[f.tipoR] ?? []).filter((r) => !r.fuera)
    return `<section><h1>Para ti</h1><p class="suave" style="margin-top:8px;max-width:60ch">Cosas que no tienes anotadas, según lo que guardas, terminas y puntúas. Cada voto afina la lista.</p>
      <div class="chips">${Object.entries(TIPOS).map(([v, t]) => chip('tipoR', v, t, f.tipoR === v)).join('')}</div>
      <p class="gustos">${recos.gustos[f.tipoR === 'anime' ? 'anime' : 'cine'].map((g, k) => `<span style="font-size:${Math.max(15, 23 - k)}px;font-weight:700">${esc(g)}</span>`).join('')}</p></section>
      <section><div class="rejilla">${l.map((r) => `<div class="reco"><button class="card" data-a="ver-reco" data-x="${r.ref}" style="width:100%"><span class="port"><span class="sin">${esc(r.titulo)}</span>${imagen(r.portada)}</span><h3>${esc(r.titulo)}</h3><p>${esc([r.anio, r.eps > 1 ? `${r.eps} caps × ${r.min ?? '?'} min` : r.min && duracion(r.min)].filter(Boolean).join(' · '))}</p><p>${esc(r.por ? `Porque tienes ${r.por}` : r.porque.join(', '))}</p></button>
        <div class="acc"><button class="si" data-a="reco-si" data-x="${r.ref}">Anotar</button><button data-a="reco-no" data-x="${r.ref}">Paso</button></div></div>`).join('')}</div></section>`
  },
}
const duda = (i) => `<div class="duda"><p>Anotaste <b>«${esc(i.nota)}»</b>${i.candidatos?.length ? '. Toca el correcto, si está:' : ' y no encontré ninguna ficha con ese nombre.'}</p>
  ${i.candidatos?.length ? `<div class="ops">${i.candidatos.map((c) => `<button class="op" data-a="es-este" data-u="${esc(i.uid)}" data-x="${esc(c.ref)}" data-t="${esc(c.tipo)}"><span class="port"><span class="sin">${esc(c.titulo)}</span>${imagen(c.portada)}</span><b>${esc(c.titulo)}</b>${esc([c.anio, TIPOS[c.tipo]].filter(Boolean).join(' · '))}</button>`).join('')}</div>` : ''}
  <div class="botones" style="margin:0"><button class="boton" data-a="corregir" data-u="${esc(i.uid)}">Buscarlo con otro nombre</button><button class="boton borrar" data-a="borrar" data-u="${esc(i.uid)}">Quitar</button></div></div>`

const TILDE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 18-6-6L5.600 9.900l3.900 3.900 9-9 2.100 2.100z"/></svg>'
const CERRAR = '<button class="cerrar" data-a="cerrar" aria-label="Cerrar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 10.600 5.300-5.300 1.400 1.400-5.300 5.300 5.300 5.300-1.400 1.400-5.300-5.300-5.300 5.300-1.400-1.400 5.300-5.300-5.300-5.300 1.400-1.400z"/></svg></button>'
function cabecera(x, extra) {
  return `${CERRAR}<div class="hoy"><div class="telon">${imagen(x.fondo ?? x.portada)}</div><div class="elegida"><span class="port"><span class="sin">${esc(x.titulo)}</span>${imagen(x.portada)}</span><div><h2>${esc(x.titulo)}</h2>${x.original && x.original !== x.titulo ? `<p class="suave">${esc(x.original)}</p>` : ''}${extra}</div></div></div>`
}
function ficha(i) {
  if (!i.ficha) return `<div class="ficha">${CERRAR}<section style="padding-top:80px"><h2>${esc(i.nota)}</h2><p class="vacio">${i.buscado ? 'Falta decir cuál es.' : enLinea ? 'Buscando su ficha…' : 'Anotado. Buscaré su ficha cuando vuelva la conexión con tu PC.'}</p>${i.buscado ? duda(i) : `<button class="boton borrar" data-a="borrar" data-u="${esc(i.uid)}">Quitar</button>`}</section></div>`
  const x = i.ficha, u = `data-u="${esc(i.uid)}"`, total = i.partes.filter((p) => p.estado !== 'por_estrenar').reduce((s, p) => s + (p.eps ?? p.emitidos ?? 0) * (p.min ?? 0), 0)
  const caps = i.partes.filter((p) => p.estado !== 'por_estrenar' && p.formato !== 'MOVIE').reduce((s, p) => s + (p.eps ?? p.emitidos ?? 0), 0)
  const est = (v, t) => `<button class="chip" data-a="estado" ${u} data-x="${v}" aria-pressed="${v === 'visto' ? ['visto', 'espera'].includes(i.estado) : i.estado === v}">${t}</button>`
  const gu = (v, t) => `<button class="chip" data-a="gusto" ${u} data-x="${v}" aria-pressed="${i.gusto === v}">${t}</button>`
  return `<div class="ficha">${cabecera(x, `<p class="dura">${esc([x.anio, TIPOS[i.tipo]?.replace(/s$/, '')].filter(Boolean).join(' · '))}</p>${normal(i.nota) !== normal(x.titulo) && normal(i.nota) !== normal(x.original) ? `<p class="suave">Lo anotaste como «${esc(i.nota)}»</p>` : ''}`)}
    <section style="padding-top:0"><div class="chips" style="margin:0">${est('pendiente', 'Por ver')}${i.tipo === 'pelicula' ? '' : est('viendo', 'A medias')}${est('visto', i.tipo === 'pelicula' ? 'Ya la vi' : 'Vi todo lo que hay')}${est('abandonado', 'Dropeado')}</div>
      <h3 style="margin:18px 0 0">¿Qué te pareció?</h3><div class="chips" style="margin-top:8px">${gu(2, 'Me encantó')}${gu(1, 'Me gustó')}${gu(-1, 'No me gustó')}</div></section>
    <section><div class="datos">${[[i.tipo !== 'pelicula' && temporadas(i), temporadas(i) === 1 ? 'temporada' : 'temporadas'], [i.tipo !== 'pelicula' && caps, caps === 1 ? 'capítulo' : 'capítulos'], [i.tipo !== 'pelicula' && x.min && `${x.min} min`, 'por capítulo'], [total && duracion(total), 'en total'], [i.minutos && i.minutos !== total && duracion(i.minutos), 'te falta'], [x.nota && `${x.nota}%`, i.tipo === 'anime' ? 'en AniList' : 'en IMDb']].filter(([v]) => v).map(([v, t]) => `<div><b>${esc(v)}</b>${t}</div>`).join('')}</div></section>
    ${dondeVerlo(x)}
    ${i.partes.length && (i.tipo !== 'pelicula' || i.anunciada) ? `<section><h3>Temporadas</h3><ul class="partes">${i.partes.map((p) => {
      const fut = p.estado === 'por_estrenar', on = i.vistas.includes(p.id)
      const sig = p.id === i.sigue && i.tipo !== 'pelicula' && p.formato !== 'MOVIE', max = p.eps ?? p.emitidos ?? 999
      return `<li><div><b>${esc(p.nombre)}</b><small>${esc([p.titulo && p.titulo !== x.titulo && p.titulo, p.eps && p.eps > 1 && `${p.eps} caps`, p.min && `${p.min} min`, !fut && p.estreno.texto, p.estado === 'en_emision' && `en emisión${p.proximo ? `, cap. ${p.proximo.n} el ${fecha(p.proximo.en)}` : ''}`].filter(Boolean).join(' · '))}</small>
        ${sig ? `<div class="caps"><button data-a="ep" ${u} data-x="${Math.max(0, i.ep - 1)}" aria-label="Un capítulo menos">−</button><output>${i.ep} de ${max === 999 ? '?' : max}</output><button data-a="ep" ${u} data-x="${Math.min(max, i.ep + 1)}" aria-label="Vi un capítulo más">+</button></div>` : ''}</div>
        ${fut ? etiqueta(p) : `<button class="marca-v" data-a="parte" ${u} data-x="${esc(p.id)}" aria-pressed="${on}" aria-label="${esc(p.nombre)} vista">${TILDE}</button>`}</li>`
    }).join('')}</ul></section>` : ''}
    <section><p class="suave">${esc([...x.generos, ...x.temas].join(', '))}</p>${x.equipo.length ? `<p class="suave">${esc(x.equipo.join(', '))}</p>` : ''}${x.sinopsis ? `<p class="sinopsis" style="margin-top:12px" lang="${x.es ? 'es' : 'en'}">${esc(x.sinopsis)}</p>` : ''}</section>
    <section style="padding-bottom:40px"><button class="boton borrar" data-a="borrar" ${u}>Quitar de mi lista</button></section></div>`
}
const fichaReco = (r) => `<div class="ficha">${cabecera(r, `<p class="dura">${esc([r.anio, r.eps > 1 ? `${r.eps} caps × ${r.min ?? '?'} min` : r.min && duracion(r.min), r.nota && `${r.nota}%`].filter(Boolean).join(' · '))}</p>`)}
  <section style="padding-top:0"><div class="botones" style="margin:0"><button class="boton si" data-a="reco-si" data-x="${r.ref}">Anotar</button><button class="boton" data-a="reco-visto" data-x="${r.ref}">Ya lo vi</button><button class="boton" data-a="reco-no" data-x="${r.ref}">Paso</button></div></section>
  ${dondeVerlo(r)}
  <section style="padding-bottom:40px"><p class="suave">${esc([...r.generos, ...r.temas].join(', '))}</p><p class="suave">${esc(r.equipo.join(', '))}</p><p class="sinopsis" style="margin-top:12px" lang="${r.es ? 'es' : 'en'}">${esc(r.sinopsis)}</p></section></div>`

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
const elegirPlataformas = () => `<div class="ficha">${CERRAR}<section style="padding-top:calc(24px + env(safe-area-inset-top))"><h2 style="font-size:26px;margin-right:56px">Mis plataformas</h2><p class="suave" style="margin-top:8px">Marca las que tienes. El número es cuántos títulos de tu lista trae cada una en Ecuador.</p>
  <div class="chips">${sitios().map(([s, n]) => chip('mia', s, s, (datos.mias ?? []).includes(s), n)).join('')}</div></section></div>`
function dondeVerlo(x) {
  const l = [...(incluidas(x).length ? incluidas(x) : x.donde ?? [])].sort((a, b) => esMia(b) - esMia(a))
  return `<section><h3>Dónde verlo en Ecuador</h3>${l.length ? `<div class="chips" style="margin:0">${l.map((d) => `<a class="chip sitio${esMia(d) ? ' mia' : ''}" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.n)}${MODOS[d.modo] ? `<small>${MODOS[d.modo]}</small>` : ''}</a>`).join('')}</div>`
    : `<p class="suave">${x.donde === undefined ? 'Buscando…' : 'No aparece en ninguna plataforma de Ecuador, según JustWatch. Lo vuelvo a mirar cada semana.'}</p>`}${l.length && !laTengo(x) ? '<p class="suave" style="margin-top:8px">En ninguna de las tuyas.</p>' : ''}</section>`
}

const nuevo = { nota: '', tipo: leer('ultimoTipo', 'anime'), estado: 'pendiente', corrige: null }
function anotar() {
  return `<div class="ficha">${CERRAR}<section style="padding-top:calc(24px + env(safe-area-inset-top))"><h2 style="font-size:26px;margin-right:56px">${nuevo.corrige ? 'Buscar con otro nombre' : 'Anotar'}</h2>
    <form data-a="anotar" style="margin-top:16px"><input id="nota" class="campo" placeholder="Nombre, como te acuerdes" aria-label="Nombre" maxlength="200" autocomplete="off" enterkeyhint="done" value="${esc(nuevo.nota)}">
    <div class="chips">${Object.entries({ anime: 'Anime', pelicula: 'Película', serie: 'Serie', '': 'No sé' }).map(([v, t]) => chip('n-tipo', v, t, nuevo.tipo === v)).join('')}</div>
    ${nuevo.corrige ? '' : `<div class="chips">${Object.entries({ pendiente: 'Quiero verlo', viendo: 'Lo dejé a medias', visto: 'Ya lo vi' }).map(([v, t]) => chip('n-estado', v, t, nuevo.estado === v)).join('')}</div>`}
    <div class="botones"><button class="boton si">${nuevo.corrige ? 'Buscar de nuevo' : 'Anotar así'}</button></div></form>
    <p class="suave" style="margin-top:14px" id="pista"></p><div class="res" id="res"></div></section></div>`
}
function pintarResultados() {
  const r = document.getElementById('res'), p = document.getElementById('pista')
  if (!r) return
  p.textContent = enLinea === false ? 'Sin conexión con tu PC: anótalo igual y se busca solo cuando vuelvas a casa.' : buscando ? 'Buscando…' : resultados?.length ? 'O toca el que es:' : resultados && nuevo.nota.length > 2 ? 'No encontré nada parecido. Revisa el nombre, o anótalo y queda por identificar.' : ''
  r.innerHTML = (resultados ?? []).map((c, k) => `<button data-a="elegir" data-x="${k}"><span class="port">${imagen(c.portada)}</span><span><b>${esc(c.titulo)}</b><small>${esc([c.anio, TIPOS[c.tipo]?.replace(/s$/, ''), c.detalle].filter(Boolean).join(' · '))}</small></span>${c.tengo ? '<small>Ya lo tienes</small>' : ''}</button>`).join('')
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
const app = document.getElementById('app'), hoja = document.getElementById('hoja')
let previa = '', previaHoja = ''
function pintar() {
  const { v, x } = vista()
  document.querySelectorAll('nav a').forEach((a) => (a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')))
  const foco = document.activeElement?.id, cursor = document.activeElement?.selectionStart
  const h = VISTAS[v]()
  if (h !== previa) { app.innerHTML = previa = h; if (foco && app.querySelector(`#${CSS.escape(foco)}`)) { const e = document.getElementById(foco); e.focus(); if (cursor != null && e.setSelectionRange) e.setSelectionRange(cursor, cursor) } }
  let d = ''
  if (x === 'plataformas') d = elegirPlataformas()
  else if (x === '+') d = previaHoja.includes('data-a="anotar"') ? previaHoja : anotar()
  else if (x?.startsWith('reco:')) { const r = ['anime', 'pelicula', 'serie'].flatMap((t) => recos?.[t] ?? []).find((z) => z.ref === x.slice(5)); d = r ? fichaReco(r) : '' }
  else if (x) { const i = datos.items.find((z) => z.uid === x); d = i ? ficha(i) : '' }
  if (d !== previaHoja) { const y = hoja.scrollTop, misma = hoja.dataset.x === x; hoja.innerHTML = previaHoja = d; hoja.scrollTop = misma ? y : 0; hoja.dataset.x = x ?? '' }
  if (d && !hoja.open) { hoja.showModal(); document.body.style.overflow = 'hidden' }
  if (!d && hoja.open) { hoja.close(); document.body.style.overflow = '' }
  if (x && !d && cargado) history.replaceState(null, '', `#${v}`)
  if (x === '+') pintarResultados()
  const pend = cola.length
  document.getElementById('pie').innerHTML = `<span>${enLinea === false ? 'Sin conexión con tu PC' : enLinea ? 'Al día con tu PC' : 'Conectando…'}${pend ? `, ${cuantas(pend, 'cambio por mandar', 'cambios por mandar')}` : ''}.</span>${datos.revisado ? `<span>Estrenos revisados ${esc(new Date(datos.revisado).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}.</span>` : ''}
    <a class="enlace" href="#${v}/plataformas">Mis plataformas</a>
    ${nativo ? '<button class="enlace" data-a="servidor">Dirección de tu PC</button>' : '<a class="enlace" href="https://github.com/edgarguitarist/que-ver/releases/latest">Bajar la app para Android</a>'}`
}
let relojAviso
function avisar(t) { const a = document.getElementById('aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(relojAviso); relojAviso = setTimeout(() => a.classList.remove('ver'), 3200) }
const cerrar = () => { location.hash = vista().v }

// ---------- Acciones ----------
const recoDe = (ref) => ['anime', 'pelicula', 'serie'].flatMap((t) => recos?.[t] ?? []).find((r) => r.ref === ref)
function anotarReco(ref, estado) {
  const r = recoDe(ref); r.fuera = true
  cambiar('agregar', { uid: id(), nota: r.titulo, tipo: r.tipo, estado, ref, ficha: r })
  if (vista().x) cerrar(); avisar(estado === 'visto' ? 'Guardado como visto' : 'Anotado')
}
const HACER = {
  mias: () => { f.mias = !f.mias; salto = 0; if (f.mias && !datos.mias?.length) location.hash = 'hoy/plataformas' },
  mia: (b) => { const m = datos.mias ?? [], s = b.dataset.x; cambiar('plataformas', { lista: m.includes(s) ? m.filter((z) => z !== s) : [...m, s] }) },
  tiempo: (b) => { f.tiempo = b.dataset.x; salto = 0 }, tipoHoy: (b) => { f.tipoHoy = b.dataset.x; salto = 0 }, otra: () => { salto++ },
  'estado-l': (b) => { f.estado = b.dataset.x; f.q = ''; limite = 90 }, tipoR: (b) => { f.tipoR = b.dataset.x }, 'mas-lista': () => { limite += 120 },
  empezar: (b) => { const i = datos.items.find((z) => z.uid === b.dataset.u); if (i.tipo !== 'pelicula' && i.estado === 'pendiente') cambiar('estado', { uid: i.uid, estado: 'viendo' }); location.hash = `hoy/${encodeURIComponent(i.uid)}` },
  'abrir-agregar': () => { Object.assign(nuevo, { nota: '', estado: 'pendiente', corrige: null }); resultados = null; previaHoja = ''; location.hash = `${vista().v}/+` },
  corregir: (b) => { const i = datos.items.find((z) => z.uid === b.dataset.u); Object.assign(nuevo, { nota: i.nota, tipo: i.tipo ?? '', corrige: i.uid }); resultados = null; previaHoja = ''; location.hash = `${vista().v}/+`; buscarNuevo() },
  cerrar, 'es-este': (b) => { cambiar('identificar', { uid: b.dataset.u, ref: b.dataset.x, tipo: b.dataset.t }); avisar('Listo, traigo su ficha') },
  estado: (b) => cambiar('estado', { uid: b.dataset.u, estado: b.dataset.x }),
  parte: (b) => cambiar('parte', { uid: b.dataset.u, parte: b.dataset.x, vista: b.getAttribute('aria-pressed') !== 'true' }),
  ep: (b) => {
    const uid = b.dataset.u, n = +b.dataset.x, i = datos.items.find((z) => z.uid === uid), p = parte(i, i.sigue)
    if (p.estado === 'emitida' && p.eps && n >= p.eps) { cambiar('parte', { uid, parte: p.id, vista: true }); avisar(`${p.nombre} terminada`) } else cambiar('ep', { uid, n })
  },
  gusto: (b) => { const v = +b.dataset.x; cambiar('gusto', { uid: b.dataset.u, gusto: b.getAttribute('aria-pressed') === 'true' ? null : v }) },
  // Dos toques para borrar: el primero solo cambia el texto del botón.
  borrar: (b) => { if (b.dataset.seguro) { cambiar('borrar', { uid: b.dataset.u }); avisar('Quitado') } else { b.dataset.seguro = 1; b.textContent = 'Toca otra vez para quitarlo'; return false } },
  'n-tipo': (b) => { nuevo.tipo = b.dataset.x; guardar('ultimoTipo', nuevo.tipo); marcar(b); buscarNuevo(); return false },
  'n-estado': (b) => { nuevo.estado = b.dataset.x; marcar(b); return false },
  elegir: (b) => {
    const c = resultados[+b.dataset.x]
    if (nuevo.corrige) cambiar('identificar', { uid: nuevo.corrige, ref: c.ref, tipo: c.tipo })
    else cambiar('agregar', { uid: id(), nota: nuevo.nota.trim() || c.titulo, tipo: c.tipo, estado: nuevo.estado, ref: c.ref })
    cerrar(); avisar(c.tengo && !nuevo.corrige ? 'Ya lo tenías: lo actualicé' : `Anotado: ${c.titulo}`)
  },
  'ver-reco': (b) => {
    const r = recoDe(b.dataset.x)
    location.hash = `parati/reco:${r.ref}`
    if (r.donde === undefined) pedir(`/api/donde?ref=${r.ref}`).then((d) => Object.assign(r, d), () => { r.donde = null }).then(pintar)
  }, 'reco-si': (b) => anotarReco(b.dataset.x, 'pendiente'), 'reco-visto': (b) => anotarReco(b.dataset.x, 'visto'),
  'reco-no': (b) => { recoDe(b.dataset.x).fuera = true; cambiar('descartar', { ref: b.dataset.x }); if (vista().x) cerrar() },
  servidor: () => { const d = prompt('Dirección de tu PC en la red', nativo.servidor()); if (d?.trim()) { nativo.ponerServidor(d.trim()); sincronizar() } },
}
const marcar = (b) => b.parentElement.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', c === b))
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-a]')
  if (!b || !HACER[b.dataset.a]) return
  if (HACER[b.dataset.a](b) !== false) { guardar('filtros', { ...f, q: '' }); pintar() }
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  const nota = nuevo.nota.trim()
  if (!nota) return document.getElementById('nota').focus()
  if (nuevo.corrige) cambiar('renombrar', { uid: nuevo.corrige, nota, tipo: nuevo.tipo || null })
  else cambiar('agregar', { uid: id(), nota, tipo: nuevo.tipo || null, estado: nuevo.estado })
  cerrar(); avisar(enLinea === false ? 'Anotado. Se manda cuando vuelvas a tu red' : 'Anotado, busco su ficha')
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'nota') { nuevo.nota = e.target.value; buscarNuevo() }
  const k = e.target.dataset.f
  if (k) { f[k] = e.target.value; limite = 90; guardar('filtros', { ...f, q: '' }); pintar() }
})
hoja.addEventListener('cancel', (e) => { e.preventDefault(); cerrar() })
hoja.addEventListener('click', (e) => { if (e.target === hoja) cerrar() })
let vistaPrevia = vista().v
addEventListener('hashchange', () => { const { v, x } = vista(); pintar(); if (v !== vistaPrevia) { scrollTo(0, 0); vistaPrevia = v } if (x === '+') document.getElementById('nota')?.focus() })
addEventListener('online', sincronizar)
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar() })
setInterval(() => { if (!document.hidden && (cola.length || enLinea === false)) sincronizar() }, 30000)
pintar(); sincronizar()
