import assert from 'node:assert/strict'
import { test } from 'node:test'
import { elegirNoticias, nombresBase, temporadaDe } from './noticias.js'

const N = (titulo, dominio, dia) => ({ titulo, dominio, medio: dominio, url: 'https://news.google.com/x', en: Date.parse(dia) }), cr = 'crunchyroll.com'
const titulos = (l, o) => elegirNoticias(l, o).map((n) => n.titulo)
test('temporada que dice un titular', () => {
  assert.deepEqual(['HELL MODE confirma temporada 3', 'Kanojo tiene su sexta temporada', 'X 2nd Season', 'La temporada 2 de', 'Black Clover tendrá una tercera y final temporada', 'Dr. STONE'].map(temporadaDe), [3, 6, 2, 2, 3, null])
})
test('nombre de la obra sin la entrega', () => {
  assert.deepEqual(nombresBase(['Re:Monster 2nd Season']), ['re monster'])
  assert.ok(nombresBase(['BORUTO: NARUTO NEXT GENERATIONS Part 2']).includes('boruto'))
  assert.ok(nombresBase(['Nippon Sangoku (Zoku-hen)']).includes('nippon sangoku'))
})
test('solo pasan noticias de esa obra y esa temporada (titulares reales del 26-dic-2026)', () => {
  assert.deepEqual(titulos([N('Anuncian la segunda temporada de Re:Monster', cr, '2025-09-25'), N("Este anime isekai es imparable. 'Re:ZERO' confirma su temporada 5", 'espinof.com', '2026-11-18'), N('Crunchyroll anuncia la edición limitada de la temporada 1 de Solo Leveling', cr, '2025-04-15')], { nombres: ['re monster'], numero: 2 }), ['Anuncian la segunda temporada de Re:Monster'])
  assert.deepEqual(titulos([N('HELL MODE confirma temporada 3 para su anime', cr, '2026-09-25'), N('HELL MODE revela más seiyuus para el ending de su temporada 2', cr, '2026-06-19'), N('Hell Mode Season 3 ver online en buena calidad', 'kinoafisha.info', '2026-12-14')], { nombres: ['hell mode'], numero: 3 }), ['HELL MODE confirma temporada 3 para su anime'])
  const bocchi = [N('El anime BOCCHI THE ROCK! confirma segunda temporada', cr, '2025-02-16'), N('Bocchi the Rock: Película en 2027 protagonizada por Nijika', 'areajugones.sport.es', '2026-11-01'), N('Bocchi the Rock!: El manga regresa tras 5 meses de pausa', 'areajugones.sport.es', '2026-05-19')]
  assert.deepEqual(titulos(bocchi, { nombres: ['bocchi the rock'], numero: 2 }), ['El anime BOCCHI THE ROCK! confirma segunda temporada'])
  assert.deepEqual(titulos(bocchi, { nombres: ['bocchi the rock'], pelicula: true }), ['Bocchi the Rock: Película en 2027 protagonizada por Nijika'])
  assert.deepEqual(titulos([N('Dr. STONE TERRAFORMING será adaptado al anime', cr, '2026-10-10'), N('Dr. Stone revela el opening de su parte final', cr, '2026-04-10')], { nombres: ['dr stone'], propias: ['terraforming'] }), ['Dr. STONE TERRAFORMING será adaptado al anime'])
  assert.deepEqual(titulos([N('NIPPON SANGOKU tendrá secuela', cr, '2026-09-02')], { nombres: ['nippon sangoku'], desde: Date.parse('2026-10-01') }), [])
})
test('primero el anuncio y después lo más reciente, un titular por medio', () => {
  const l = [N('Chained Soldier: fecha de la temporada 3', 'as.com', '2026-12-20'), N('Chained Soldier confirma su tercera temporada', cr, '2026-08-02'), N('Imagen de la temporada 3 de Chained Soldier', cr, '2026-11-01'), N('La temporada 3 de Chained Soldier y su reparto', 'espinof.com', '2026-09-09')]
  assert.deepEqual(elegirNoticias(l, { nombres: ['chained soldier'], numero: 3 }).map((n) => n.medio), [cr, 'as.com', 'espinof.com'])
})
test('ni rumores ni preguntas, y de varias películas la última anunciada', () => {
  const skip = [N('Skip to Loafer: ¿Habrá temporada 2 del anime?', 'areajugones.sport.es', '2023-06-13'), N('La temporada 2 de Skip to Loafer ya tiene luz verde, según una filtración', 'areajugones.sport.es', '2023-08-01'), N('Skip to Loafer temporada 2 revela tráiler', 'somoskudasai.com', '2026-11-16')]
  assert.deepEqual(elegirNoticias(skip, { nombres: ['skip to loafer'], numero: 2 }).map((n) => [n.titulo, n.anuncio]), [['Skip to Loafer temporada 2 revela tráiler', undefined]])
  const s2 = [N("'Bocchi the Rock!' anuncia un nuevo anime para el año que viene, pero es un tremendo chasco si esperamos la temporada 2", 'espinof.com', '2023-05-23'), N('Productor de Bocchi the Rock! revela que la Temporada 2 no estaba planeada', 'somoskudasai.com', '2026-01-16'), N('El anime BOCCHI THE ROCK! confirma segunda temporada', cr, '2025-02-16')]
  assert.deepEqual(titulos(s2, { nombres: ['bocchi the rock'], numero: 2 }), ['El anime BOCCHI THE ROCK! confirma segunda temporada'])
  const b = [N('Bocchi the Rock! anuncia película recopilatoria', cr, '2023-05-22'), N('Anunciada una película de Bocchi the Rock!', 'ramenparados.com', '2026-11-03'), N('Bocchi the Rock! anuncia nueva película para 2027', 'somoskudasai.com', '2026-11-04')]
  assert.deepEqual(titulos(b, { nombres: ['bocchi the rock'], pelicula: true }), ['Anunciada una película de Bocchi the Rock!', 'Bocchi the Rock! anuncia nueva película para 2027'])
  assert.equal(titulos([N('¿Demasiado fácil? Hell Mode anuncia la tercera temporada de su anime', 'somoskudasai.com', '2026-09-26')], { nombres: ['hell mode'], numero: 3 }).length, 1)
})
