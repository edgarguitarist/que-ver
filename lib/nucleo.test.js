import test from 'node:test'
import assert from 'node:assert/strict'
import { acomodar, anteriores, coincide, cumple, elegir, enPausa, enQueVas, filtroLimpio, etiquetaEstreno, leerNota, loUltimo, marcarParte, marcasHasta, motivosDe, nombrar, nombreEspanol, normal, parecido, porNombre, perfil, pesoGusto, puntuar, reabrir, segunEp, segunVistas, vistoHasta } from '../public/nucleo.js'
import { fichaCine, mismaObra } from './fuentes.js'

const c = (ref, anio, ...nombres) => ({ ref, tipo: 'anime', anio, nombres })
const ref = (t, ...cs) => elegir(t, cs).seguro?.ref ?? null

test('reconoce nombres mal escritos o a medias ', () => {
  assert.equal(ref('Undead unlock', c('ok', 2023, 'Undead Unluck'), c('no', 2020, 'Undead Girl')), 'ok')
  assert.equal(ref('Taiho Sichau', c('ok', 1996, 'Taiho Shichau zo')), 'ok')
  assert.equal(ref('Kokora ga sakebitagatterunda', c('ok', 2015, 'Kokoro ga Sakebitagatterunda.')), 'ok')
  assert.equal(ref('koiwafutagodewarikirenai', c('ok', 2024, 'Koi wa Futago de Warikirenai')), 'ok')
  assert.equal(ref('The ossan newbie adventurer', c('ok', 2024, 'The Ossan Newbie Adventurer, Trained to Death by the Most Powerful Party')), 'ok')
})
test('no asigna otra serie cuando la anotada no existe', () => {
  assert.equal(ref('Oyasumi pun pun', c('no', 2011, 'Oyasumi')), null)
  assert.equal(ref('Vagabond', c('no', 2023, 'Rurouni Kenshin', 'Samurai X: Vagabond of the Meiji Era')), null)
  assert.equal(ref('Divine Blood', c('no', 1998, 'Ninja Resurrection')), null)
  assert.equal(elegir('algo', []).seguro, null)
})
test('ante dos títulos iguales pregunta, salvo que el año decida; las secuelas no estorban', () => {
  const a = { ref: 'a', tipo: 'pelicula', anio: 2003, nombres: ['Oldboy'] }, b = { ...a, ref: 'b', anio: 2013 }
  assert.equal(elegir('Oldboy', [a, b]).seguro, null)
  assert.equal(elegir('Oldboy 2003', [b, a]).seguro.ref, 'a')
  assert.equal(ref('Dungeon meshi', c('1', 2024, 'Dungeon Meshi'), c('2', 2027, 'Dungeon Meshi 2nd Season')), '1')
})
test('lee año y temporada de la nota', () => {
  assert.deepEqual(leerNota('Nippon sangoku - temp 2'), { titulo: 'Nippon sangoku', anio: null, temporada: 2 })
  assert.deepEqual(leerNota('11.22.63 (2016)'), { titulo: '11.22.63', anio: 2016, temporada: null })
  assert.equal(leerNota('1917').titulo, '1917')
  assert.equal(leerNota('Blade runner 2049').titulo, 'Blade runner 2049')
  assert.ok(parecido('', 'x') === 0)
})

const P = (id, estado, x = {}) => ({ id, nombre: id, eps: 12, emitidos: 12, min: 24, estado, ...x })
const it = (estado, ep = 0) => ({ estado, ep })
test('visto con una temporada anunciada queda en espera, y al estrenarse vuelve a «a medias»', () => {
  const t1 = P('1', 'emitida')
  assert.equal(enQueVas(it('visto'), [t1], ['1']).estado, 'visto')
  const espera = enQueVas(it('visto'), [t1, P('2', 'por_estrenar')], ['1'])
  assert.equal(espera.estado, 'espera'); assert.equal(espera.anunciada, '2')
  const nueva = enQueVas(it('visto'), [t1, P('2', 'emitida')], ['1'])
  assert.deepEqual([nueva.estado, nueva.sigue, nueva.nueva, nueva.minutos], ['viendo', '2', true, 288])
})
test('capítulos: resta lo visto, completa la temporada y espera el próximo si está en emisión', () => {
  assert.equal(enQueVas(it('viendo', 5), [P('1', 'emitida')], []).minutos, 7 * 24)
  assert.equal(enQueVas(it('viendo', 12), [P('1', 'emitida')], []).estado, 'visto')
  const aire = P('1', 'en_emision', { emitidos: 8 })
  assert.equal(enQueVas(it('viendo', 8), [aire], []).estado, 'espera')
  assert.equal(enQueVas(it('viendo', 7), [aire], []).estado, 'viendo')
})
test('marcar temporadas a mano: con todas las emitidas queda como visto, para avisar de la próxima', () => {
  const ps = [P('1', 'emitida'), P('2', 'emitida'), P('3', 'por_estrenar')]
  assert.deepEqual([segunVistas(ps, []), segunVistas(ps, ['1']), segunVistas(ps, ['1', '2'])], ['pendiente', 'viendo', 'visto'])
})
test('terminado en emisión: al salir capítulos avisa cuántos; lo dejado a medias no es novedad', () => {
  const aire = (emitidos) => [P('1', 'en_emision', { emitidos })]
  assert.deepEqual([segunEp(aire(8), [], 8), segunEp(aire(8), [], 5), segunEp(aire(8), [], 0)], ['visto', 'viendo', 'pendiente'])
  const r = enQueVas(it('visto', 8), aire(10), [])
  assert.deepEqual([r.estado, r.nueva, r.caps], ['viendo', true, 2])
  assert.equal(enQueVas(it('visto', 8), aire(8), []).nueva, false)
  assert.equal(enQueVas(it('viendo', 5), aire(10), []).nueva, false)
})
test('pendiente, abandonado y algo que aún no se estrena', () => {
  assert.equal(enQueVas(it('pendiente'), [P('1', 'emitida')], []).estado, 'pendiente')
  assert.equal(enQueVas(it('abandonado'), [P('1', 'emitida')], ['1']).estado, 'abandonado')
  assert.equal(enQueVas(it('pendiente'), [P('1', 'por_estrenar')], []).estado, 'pendiente')
})
test('etiqueta de estreno con la precisión que haya', () => {
  assert.equal(etiquetaEstreno({ d: 9, m: 1, a: 2027 }).texto, '9 ene 2027')
  assert.equal(etiquetaEstreno({ m: 7, a: 2027 }).estacion, 'SUMMER')
  assert.equal(etiquetaEstreno({ a: 2027, estacion: 'SPRING' }).texto, 'Primavera 2027 (abr–jun)')
  assert.equal(etiquetaEstreno({}).texto, 'Sin fecha')
  assert.ok(etiquetaEstreno({ d: 1, m: 1, a: 2027 }).orden < etiquetaEstreno({ a: 2027 }).orden)
})
test('serie: separa temporadas emitidas, en emisión y anunciadas', () => {
  const v = (season, episode, released) => ({ season, episode, released })
  const f = fichaCine({ id: 'tt1', type: 'series', name: 'X', runtime: '50 min', videos: [v(0, 1, '2020-01-01'), v(1, 1, '2020-01-01'), v(2, 1, '2026-12-01'), v(2, 2, '2027-01-05'), v(3, 1, null)] }, Date.parse('2026-12-26'))
  assert.deepEqual(f.partes.map((p) => [p.id, p.estado]), [['T1', 'emitida'], ['T2', 'en_emision'], ['T3', 'por_estrenar']])
  assert.equal(f.partes[1].proximo.n, 2)
})
test('las estrellas mandan sobre el estado, y más estrellas pesan más', () => {
  const p = [1, 2, 3, 4, 5].map((estrellas) => pesoGusto({ estrellas, estado: 'visto' }))
  assert.deepEqual(p, [...p].sort((a, b) => a - b))
  assert.ok(p[1] < 0 && p[2] > 0)
  assert.ok(pesoGusto({ estrellas: 4, estado: 'abandonado' }) > 0 && pesoGusto({ estado: 'abandonado' }) < 0)
})
test('gustos: sube lo parecido a lo que gustó y baja lo parecido a lo que no', () => {
  const f = (generos) => ({ generos, nota: 65 })
  const fondo = [f(['Comedia']), f(['Terror']), f(['Drama']), f(['Acción'])]
  const p = perfil([{ ficha: f(['Comedia']), peso: 2 }, { ficha: f(['Comedia']), peso: 1 }, { ficha: f(['Terror']), peso: -2 }], fondo)
  assert.ok(puntuar(f(['Comedia']), p).puntos > puntuar(f(['Drama']), p).puntos)
  assert.ok(puntuar(f(['Drama']), p).puntos > puntuar(f(['Terror']), p).puntos)
})
test('dónde ver: no toma la plataforma de otra obra', () => {
  const n = (title, originalTitle, originalReleaseYear, imdbId, objectType = 'SHOW') => ({ objectType, content: { title, originalTitle, originalReleaseYear, externalIds: { imdbId } } })
  const monster = { ref: 'a19', tipo: 'anime', formato: 'TV', anio: 2004, nombres: ['MONSTER', 'Monster'] }
  assert.ok(mismaObra(monster, n('Monster', 'MONSTER', 2004)))
  assert.ok(mismaObra({ ref: 'a1', tipo: 'anime', formato: 'TV', anio: 2015, nombres: ['Ansatsu Kyoushitsu'] }, n('Ansatsu kyôshitsu', 'Ansatsu kyôshitsu', 2015)))
  assert.ok(!mismaObra(monster, n('Monstruo: La historia de Jeffrey Dahmer', 'Monster', 2022)))
  assert.ok(!mismaObra(monster, n('Monster', 'Monster', 2003, 'tt1', 'MOVIE')))
  assert.ok(!mismaObra({ ref: 'tt1', tipo: 'pelicula', nombres: ['Brothers'] }, n('Brothers', 'Brothers', 2009, 'tt2', 'MOVIE')))
})
test('filtro: tiempo, años, géneros pedidos y excluidos, estudio y plataforma', () => {
  const x = { minutos: 288, anio: 2009, tipo: 'anime', generos: ['Comedia'], temas: ['Escolar'], equipo: ['MAPPA'], donde: [{ n: 'Netflix', modo: 'incluido' }, { n: 'Apple TV Store', modo: 'alquiler' }] }
  const va = (q, mias) => cumple(x, filtroLimpio(q), mias)
  assert.ok(va({}) && va({ tmax: 288, hasta: 2009, tipo: 'anime', gen: { Comedia: 1, Escolar: 1, Terror: -1 }, eq: ['Bones', 'MAPPA'] }))
  assert.ok(!va({ tmax: 287 }) && !va({ desde: 2010 }) && !va({ gen: { Comedia: 1, Terror: 1 } }) && !va({ gen: { Escolar: -1 } }) && !va({ eq: ['Bones'] }))
  assert.ok(va({ sitio: '*' }, ['Netflix']) && !va({ sitio: '*' }, ['HBO Max']) && !va({ sitio: 'Apple TV Store' }))
  assert.ok(!cumple({ tipo: 'anime' }, filtroLimpio({ tmax: 100 })) && !cumple({}, filtroLimpio({ hasta: 2010 })))
  assert.deepEqual(filtroLimpio({ tmax: 'x', gen: { a: 7 }, eq: 'no' }), filtroLimpio(null))
})
test('volver a «viendo» algo terminado lo reabre de verdad (Great Teacher Onizuka se quedaba en terminado)', () => {
  const p = (id, estado, extra) => ({ id, estado, eps: 43, min: 24, ...extra }), estadoTras = (ps, r) => enQueVas({ estado: 'viendo', ep: r.ep }, ps, r.vistas).estado
  const una = [p('1', 'emitida')], dos = [p('1', 'emitida'), p('2', 'emitida'), p('3', 'por_estrenar')], aire = [p('1', 'emitida'), p('2', 'en_emision', { eps: 12, emitidos: 8 })]
  assert.deepEqual(reabrir(una, ['1'], 0), { vistas: [], ep: 0, en: '1' })
  assert.deepEqual(reabrir(dos, ['1', '2'], 0), { vistas: ['1'], ep: 0, en: '2' })
  assert.deepEqual(reabrir(aire, ['1'], 8), { vistas: ['1'], ep: 7, en: '2' })
  assert.deepEqual(reabrir(una, [], 43), { vistas: [], ep: 0, en: '1' })
  for (const [ps, v, ep] of [[una, ['1'], 0], [dos, ['1', '2'], 0], [aire, ['1'], 8], [una, [], 43]]) assert.equal(estadoTras(ps, reabrir(ps, v, ep)), 'viendo')
  // Lo que iba a medias no pierde su avance.
  assert.deepEqual(reabrir(dos, ['1'], 5), { vistas: ['1'], ep: 5, en: null })
  assert.deepEqual(reabrir([], [], 0), { vistas: [], ep: 0, en: null })
})
test('«ya lo vi» marca hasta el título elegido, no la saga entera', () => {
  const p = (id, estado = 'emitida', x) => ({ id, estado, eps: 12, min: 24, ...x }), saga = [p('naruto'), p('shippuden'), p('boruto'), p('boruto2', 'por_estrenar')]
  assert.deepEqual(anteriores(saga, ['naruto'], 'boruto'), ['shippuden'])
  assert.deepEqual(anteriores(saga, [], 'naruto'), [])
  assert.deepEqual(anteriores(saga, [], 'no-existe'), [])
  assert.deepEqual(vistoHasta(saga, 'shippuden'), { vistas: ['naruto', 'shippuden'], ep: 0, en: null, estado: 'viendo' })
  assert.equal(enQueVas(vistoHasta(saga, 'shippuden'), saga, ['naruto', 'shippuden']).nueva, false)
  assert.equal(vistoHasta(saga, 'boruto').estado, 'visto')
  const conPeli = [p('t1'), p('peli', 'emitida', { formato: 'MOVIE' }), p('t2')]
  assert.deepEqual(anteriores(conPeli, [], 't2'), ['t1'])   // la película de en medio no se da por vista
  assert.deepEqual([vistoHasta(conPeli, 't2').vistas, vistoHasta(conPeli, 'peli').vistas], [['t1', 't2'], ['peli']])
  assert.deepEqual(vistoHasta([p('tt1:1'), p('tt1:2')], 'tt1').vistas, ['tt1:1', 'tt1:2'])
  assert.deepEqual(vistoHasta(saga, 'naruto', ['naruto', 'shippuden'], { estado: 'viendo', ep: 5 }), { vistas: ['naruto', 'shippuden'], ep: 5, en: 'boruto', estado: 'viendo' })
  assert.deepEqual(vistoHasta([p('1'), p('2', 'en_emision', { emitidos: 8 })], '2'), { vistas: ['1'], ep: 8, en: '2', estado: 'visto' })
})
test('«ya lo vi» sobre Attack on Titan marca todas sus temporadas; sobre Naruto, Dragon Ball o Bleach, solo la elegida', () => {
  const saga = (...ts) => ts.map(([titulo, formato = 'TV', estado = 'emitida'], k) => ({ id: `${k}`, titulo, formato, estado, eps: 12, min: 24 }))
  const vistas = (l, ref = '0') => vistoHasta(l, ref).vistas.join('')
  const titan = saga(['Attack on Titan'], ['Attack on Titan Season 2'], ['Attack on Titan Season 3 Part 2'], ['Attack on Titan Final Season'], ['Attack on Titan Final Season THE FINAL CHAPTERS Special 1', 'SPECIAL'])
  assert.equal(vistas(titan), '01234')
  assert.equal(vistoHasta(titan, '0').estado, 'visto')
  assert.equal(vistas(titan, '1'), '01')
  assert.equal(vistas(saga(['Naruto'], ['Naruto: Shippuden'], ['Boruto: Naruto Next Generations'])), '0')
  assert.equal(vistas(saga(['Dragon Ball'], ['Dragon Ball Z'], ['Dragon Ball Super'])), '0')
  assert.equal(vistas(saga(['Bleach'], ['BLEACH: Thousand-Year Blood War'])), '0')
  assert.equal(vistas(saga(['Overlord'], ['Overlord: The Undead King', 'MOVIE'], ['Overlord II'], ['Overlord IV'])), '023')
  assert.equal(vistas(saga(['Mob Psycho 100'], ['Mob Psycho 100 II'], ['Mob Psycho 100 Season 4', 'TV', 'en_emision'])), '01')
  assert.equal(vistas(saga(['JUJUTSU KAISEN'], ['JUJUTSU KAISEN 0', 'MOVIE'], ['JUJUTSU KAISEN Season 3: The Culling Game Part 1'])), '02')
})
test('nombre en español de un anime: el de aquí, si no el de España, nunca el catalán ni el japonés con otras letras', () => {
  const n = (titulo, original, latino, espana) => nombreEspanol({ titulo, original }, latino, espana)
  assert.equal(n('Attack on Titan', 'Shingeki no Kyojin', 'Attack on Titan', 'Ataque a los titanes'), 'Ataque a los titanes')
  assert.equal(n('The Seven Deadly Sins', 'Nanatsu no Taizai', 'Los Siete Pecados Capitales', 'The Seven Deadly Sins'), 'Los Siete Pecados Capitales')
  assert.equal(n('Demon Slayer: Kimetsu no Yaiba', 'Kimetsu no Yaiba', 'Demon Slayer: Kimetsu no Yaiba', 'Guardians de la nit: Kimetsu no Yaiba'), null)
  assert.equal(n('Handyman Saitou in Another World', 'Benriya Saitou-san, Isekai ni Iku', 'Benriya Saitou-san, Isekai ni Iku'), null)
  assert.equal(n('Gintama', 'Gintama', 'Gintama', undefined), null)
})
test('decir hasta qué temporada se vio marca esas y desmarca las de después', () => {
  const l = [{ id: '1' }, { id: 'peli', formato: 'MOVIE' }, { id: '2' }, { id: '3' }, { id: '4', estado: 'por_estrenar' }].map((p) => ({ estado: 'emitida', ...p }))
  assert.deepEqual(marcasHasta(l, ['1'], '3'), [{ parte: '2', vista: true }, { parte: '3', vista: true }])
  assert.deepEqual(marcasHasta(l, ['1', 'peli', '2', '3'], '1'), [{ parte: '2', vista: false }, { parte: '3', vista: false }])
  assert.deepEqual([marcasHasta(l, ['1'], '1'), marcasHasta(l, [], 'otra')], [[], []])
})
test('se puede ir por la serie sin haber visto la película de antes, y marcarla después no borra el capítulo', () => {
  const saga = [{ id: 'n', estado: 'emitida', eps: 10, min: 20 }, { id: 'peli', estado: 'emitida', eps: 1, min: 90 }, { id: 'b', estado: 'emitida', eps: 20, min: 20 }]
  const item = { estado: 'viendo', ep: 5, en: 'b' }, va = enQueVas(item, saga, ['n'])
  assert.deepEqual([va.sigue, va.ep, va.minutos], ['b', 5, 90 + 15 * 20])
  assert.deepEqual(marcarParte(item, saga, ['n'], 'peli', true), { vistas: ['n', 'peli'], ep: 5, en: 'b', estado: 'viendo' })
  assert.deepEqual(marcarParte(item, saga, ['n'], 'b', true), { vistas: ['n', 'b'], ep: 0, en: null, estado: 'viendo' })
  const fin = enQueVas({ ...item, ep: 20 }, saga, ['n'])
  assert.deepEqual([fin.sigue, fin.ep], ['peli', 0])
  assert.equal(enQueVas({ estado: 'viendo', ep: 0 }, saga, ['n']).sigue, 'peli')
})

test('cada temporada se llama como lo que es', () => {
  const de = (...ts) => nombrar(ts.map((t) => (Array.isArray(t) ? { titulo: t[0], formato: t[1] } : { titulo: t, formato: 'TV' }))).map((p) => p.nombre)
  const B = 'Boruto: Naruto Next Generations'
  assert.deepEqual(de('Naruto', 'Naruto: Shippuden', ['Boruto: Naruto the Movie', 'MOVIE'], B, 'BORUTO: NARUTO NEXT GENERATIONS Part 2'), ['Naruto', 'Naruto: Shippuden', 'Película', B, 'BORUTO: NARUTO NEXT GENERATIONS Part 2'])
  assert.deepEqual(de('Black Clover', 'Black Clover Season 2', 'Black Clover Final Season'), ['Temporada 1', 'Temporada 2', 'Temporada 3'])
  assert.deepEqual(de('Skip and Loafer', 'Sukippu to Rofa 2nd Season'), ['Temporada 1', 'Temporada 2'])
  assert.deepEqual(de('Love Live!', 'Love Live! Sunshine!!', 'Love Live! Sunshine!! Season 2')[2], 'Love Live! Sunshine!! Season 2')
  assert.deepEqual(de('Golden Boy'), ['Temporada 1'])
})

test('buscar en la lista encuentra también lo que va dentro de otra ficha (Boruto, en Naruto)', () => {
  const i = { nota: 'Naruto', ficha: { nombres: ['Naruto', 'ナルト'] }, partes: [
    { id: 'n', titulo: 'Naruto' }, { id: 'peli', titulo: 'Boruto: Naruto the Movie', formato: 'MOVIE' }, { id: 'b', titulo: 'Boruto: Naruto Next Generations', nombres: ['BORUTO-ボルト-'] }] }
  assert.equal(coincide(i, 'naruto'), true)
  assert.deepEqual(['boruto', 'movie', 'ボルト', 'bleach'].map((t) => coincide(i, normal(t))?.id ?? null), ['b', 'peli', 'b', null])
  assert.equal(coincide({ nota: 'Dark', ficha: null, partes: [{ id: 'T1', nombre: 'Temporada 1' }] }, 'temporada'), null)
})

test('decir qué no gustó pesa solo contra eso, no contra todo lo que se le parezca', () => {
  const f = (generos, equipo, anio = 2005) => ({ generos, equipo, anio, nota: 65 }), C = ['Comedia']
  const fondo = [...Array(20)].flatMap(() => [f(C, ['Otro']), f(['Drama'], ['Otro']), f(['Terror'], ['Nadie'])])
  const mios = [{ ficha: f(C, ['Buena']), peso: 1.5 }, { ficha: f(['Drama'], ['Buena']), peso: 1.5 }], mala = f(C, ['Pesado'])
  const punt = (x, extra) => puntuar(x, perfil([...mios, extra], fondo)).puntos
  const sin = { ficha: mala, peso: -2.2 }, actor = { ...sin, motivos: ['e:Pesado'] }, trama = { ...sin, motivos: ['trama'] }
  assert.ok(punt(f(C, ['Otro']), sin) < punt(f(C, ['Otro']), actor), 'la comedia no paga por el actor')
  assert.ok(punt(f(['Drama'], ['Pesado']), actor) < punt(f(['Drama'], ['Pesado']), sin), 'el actor señalado pesa más que deducido')
  assert.ok(punt(f(['Drama'], ['Pesado']), actor) < punt(f(['Drama'], ['Otro']), actor))
  assert.ok(punt(f(['Terror'], ['Nadie']), trama) >= punt(f(['Terror'], ['Nadie']), { ficha: mala, peso: 0 }) - 0.2, 'la trama no toca lo demás')
  assert.deepEqual(motivosDe(f(C, ['Pesado'], 1994)), [['trama', 'La trama'], ['g:Comedia', 'Comedia'], ['e:Pesado', 'Pesado'], ['d:1990', 'Los años 90']])
})

test('Para ti: lo nuevo entra en el hueco de lo que se tocó y lo demás no se mueve', () => {
  const r = (...l) => l.map((ref) => ({ ref })), v = (l) => l.map((x) => x.ref + (x.llego ? '*' : '')).join(' ')
  assert.equal(v(acomodar(r('a', 'b', 'c', 'd'), r('n', 'd', 'a', 'c'), 1)), 'a n* c d')
  assert.equal(v(acomodar(r('a', 'b', 'c'), r('c', 'n', 'm', 'o'), 1)), 'n* m* c o*')
  assert.equal(v(acomodar(r('a', 'b'), r('b'), 1)), 'b')
  assert.equal(acomodar([{ ref: 'a', fuera: true }], r('a'), 1)[0].fuera, true)   // la PC aún no se enteró
})
test('Para ti: lo último que marcó tira de lo parecido, y pasar algo lo aleja', () => {
  const f = (titulo, generos, equipo) => ({ titulo, generos, equipo }), fondo = [...Array(30)].flatMap((_, k) => [f('x', ['Drama'], ['p' + k]), f('y', ['Comedia'], ['q' + k])]).concat(f('z', ['Misterio'], ['Abrams']))
  const lost = f('Lost', ['Drama', 'Misterio'], ['Abrams']), de = (interes) => loUltimo([{ ficha: lost, interes }], fondo)
  assert.ok(de(0.7)(f('Fringe', ['Misterio'], ['Abrams'])).puntos > de(0.7)(f('Otra', ['Drama'], ['p1'])).puntos)
  assert.equal(de(0.7)(f('Fringe', ['Misterio'], ['Abrams'])).por, 'Lost')
  assert.ok(de(-0.5)(f('Fringe', ['Misterio'], ['Abrams'])).puntos < 0)
  assert.equal(de(0.7)(f('Nada', ['Comedia'], ['q1'])).puntos, 0)
})

test('un resultado dice por qué nombre salió cuando no es el que se muestra', () => {
  const k = { titulo: 'Kamisama Kiss', nombres: ['Kamisama Hajimemashita', 'Kamisama Kiss', '神様はじめました'] }
  assert.equal(porNombre('kamisama hajime mashita', k), 'Kamisama Hajimemashita')
  assert.equal(porNombre('kamisama kiss', k), null)
  assert.equal(porNombre('Forrest Gump', { titulo: 'Forrest Gump', nombres: ['Forrest Gump'] }), null)
})

test('a medias es aparte de viendo: decir el capítulo o una temporada no lo devuelve, terminarlo sí lo cierra', () => {
  const ps = ['1', '2'].map((id) => ({ id, nombre: id, eps: 12, emitidos: 12, min: 24, estado: 'emitida' })), it = { estado: 'pausa', ep: 5, en: '1' }
  assert.deepEqual([enQueVas(it, ps, []).estado, enQueVas({ ...it, ep: 0 }, ps, ['1']).estado, enQueVas(it, ps, ['1', '2']).estado], ['pausa', 'pausa', 'visto'])
  assert.equal(marcarParte(it, ps, [], '1', true).estado, 'pausa')
  assert.equal(marcarParte({ estado: 'pausa' }, ps, ['1'], '2', true).estado, 'visto')
  assert.deepEqual([enPausa('pausa', 'viendo'), enPausa('viendo', 'viendo'), enPausa('pausa', 'visto')], ['pausa', 'viendo', 'visto'])
})
