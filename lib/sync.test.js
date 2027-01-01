import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Una base de mentira con las fichas ya puestas: no sale a la red.
process.env.DATOS = fs.mkdtempSync(path.join(os.tmpdir(), 'que-ver-'))
delete process.env.pm_id
const tv = (ref, titulo, eps, saga = [], x = {}) => ({ ref, tipo: 'anime', titulo, original: titulo, nombres: [titulo], formato: 'TV', estado: 'emitida', eps, emitidos: eps, min: 24, estreno: { orden: +ref.slice(1) }, generos: [], temas: [], equipo: [], saga, recos: [['a999', 1]], ...x })
const F = [
  tv('a1', 'Naruto', 220, [{ ref: 'a2', r: 'SEQUEL' }]), tv('a2', 'Boruto', 293, [{ ref: 'a1', r: 'PREQUEL' }]),
  tv('a3', 'Black Clover', 170, [{ ref: 'a4', r: 'SEQUEL' }]), tv('a4', 'Black Clover Season 2', 13, [{ ref: 'a3', r: 'PREQUEL' }]),
  tv('a5', 'Dororo', 24),
]
{
  const db = new DatabaseSync(path.join(process.env.DATOS, 'que-ver.db'))
  db.exec('CREATE TABLE fichas (ref TEXT PRIMARY KEY, datos TEXT NOT NULL, al INTEGER NOT NULL); CREATE TABLE donde (ref TEXT PRIMARY KEY, datos TEXT NOT NULL, al INTEGER NOT NULL)')
  for (const f of F) { db.prepare('INSERT INTO fichas VALUES (?,?,1)').run(f.ref, JSON.stringify(f)); db.prepare("INSERT INTO donde VALUES (?,'{}',1)").run(f.ref) }
  db.close()
}
const { aplicar, db, estadoCompleto, identificarPendientes } = await import('../server.js')
test.after(() => { db.close(); fs.rmSync(process.env.DATOS, { recursive: true, force: true }) })

const T = Date.now() - 36e5
let n = 0
/** Manda cambios hechos en el minuto que dice cada uno. */
const mandar = async (...cs) => { assert.deepEqual(await aplicar(cs.map(([min, op, x]) => ({ id: `op${++n}`, op, al: T + min * 6e4, ...x }))), []); await identificarPendientes() }
const alta = (min, uid, ref, estado = 'pendiente') => [min, 'agregar', { uid, nota: F.find((f) => f.ref === ref).titulo, tipo: 'anime', estado, ref }]
const ver = (uid) => { const i = estadoCompleto().items.find((x) => x.uid === uid); return i && { estado: i.estado, ep: i.ep, sigue: i.sigue, vistas: i.vistas, estrellas: i.estrellas } }
const caso = (nombre, f) => test(nombre, async () => { db.exec('DELETE FROM items; DELETE FROM vistas; DELETE FROM historial; DELETE FROM alias'); await f() })

caso('capítulo: gana el que se puso más tarde, llegue cuando llegue', async () => {
  await mandar(alta(0, 'x', 'a5'), [10, 'ep', { uid: 'x', n: 8, parte: 'a5' }])
  await mandar([5, 'ep', { uid: 'x', n: 3, parte: 'a5' }])
  assert.equal(ver('x').ep, 8)
  await mandar([20, 'ep', { uid: 'x', n: 4, parte: 'a5' }])   // corregir hacia abajo también vale
  assert.equal(ver('x').ep, 4)
})
caso('lo que no choca se junta: la nota del celular y el capítulo de la PC', async () => {
  await mandar(alta(0, 'x', 'a3'), [10, 'parte', { uid: 'x', parte: 'a3', vista: true }], [12, 'calificar', { uid: 'x', estrellas: 5, opinion: 'pc' }])
  await mandar([5, 'calificar', { uid: 'x', estrellas: 2, opinion: '' }], [11, 'ep', { uid: 'x', n: 6, parte: 'a4' }])
  assert.deepEqual(ver('x'), { estado: 'viendo', ep: 6, sigue: 'a4', vistas: ['a3'], estrellas: 5 })
})
caso('los motivos van con su nota, y se van al subirla', async () => {
  const motivos = () => estadoCompleto().items[0].motivos
  await mandar(alta(0, 'x', 'a5'), [10, 'calificar', { uid: 'x', estrellas: 2, opinion: '', motivos: ['trama', 'd:2010'] }])
  await mandar([5, 'calificar', { uid: 'x', estrellas: 1, opinion: '', motivos: ['g:Drama'] }])
  assert.deepEqual(motivos(), ['trama', 'd:2010'])
  await mandar([20, 'calificar', { uid: 'x', estrellas: 5, opinion: '', motivos: [] }])
  assert.deepEqual(motivos(), [])
  assert.equal((await aplicar([{ id: 'malo', op: 'calificar', uid: 'x', estrellas: 2, motivos: ['<b>'] }]))[0].error, 'Motivo no válido')
})
caso('a medias: se guarda dónde quedó y sigue a medias hasta retomarlo', async () => {
  await mandar(alta(0, 'x', 'a3', 'pausa'), [1, 'parte', { uid: 'x', parte: 'a3', vista: true }], [2, 'ep', { uid: 'x', n: 4, parte: 'a4' }])
  assert.deepEqual([ver('x').estado, ver('x').ep, ver('x').sigue], ['pausa', 4, 'a4'])
  await mandar([5, 'estado', { uid: 'x', estado: 'viendo' }])
  assert.deepEqual([ver('x').estado, ver('x').ep], ['viendo', 4])
})
caso('un capítulo atrasado no deshace un «terminado» posterior', async () => {
  await mandar(alta(0, 'x', 'a5'), [10, 'estado', { uid: 'x', estado: 'visto' }])
  await mandar([5, 'ep', { uid: 'x', n: 3, parte: 'a5' }])
  assert.deepEqual([ver('x').estado, ver('x').vistas], ['visto', ['a5']])
})
caso('el mismo título anotado en los dos sin verse: queda uno, con lo último de cada cosa', async () => {
  await mandar(alta(10, 'pc', 'a5', 'viendo'), [11, 'ep', { uid: 'pc', n: 8, parte: 'a5' }], [12, 'calificar', { uid: 'pc', estrellas: 4, opinion: '' }])
  await mandar(alta(0, 'cel', 'a5', 'viendo'), [1, 'ep', { uid: 'cel', n: 3, parte: 'a5' }], [20, 'calificar', { uid: 'cel', estrellas: 2, opinion: '' }], alta(2, 'otro', 'a3'))
  assert.equal(estadoCompleto().items.length, 2)
  assert.deepEqual(ver('pc'), { estado: 'viendo', ep: 8, sigue: 'a5', vistas: [], estrellas: 2 })
  await mandar([30, 'ep', { uid: 'cel', n: 9, parte: 'a5' }])   // el celular aún usa su nombre de antes
  assert.equal(ver('pc').ep, 9)
})
caso('anotado en los dos, y el del celular es el más reciente', async () => {
  await mandar(alta(0, 'pc', 'a5', 'viendo'), [1, 'ep', { uid: 'pc', n: 8, parte: 'a5' }])
  await mandar(alta(10, 'cel', 'a5', 'visto'), [11, 'calificar', { uid: 'cel', estrellas: 5, opinion: '' }])
  assert.deepEqual(ver('pc'), { estado: 'visto', ep: 0, sigue: null, vistas: ['a5'], estrellas: 5 })
})
caso('anotar de nuevo como «quiero verlo» no borra lo visto', async () => {
  await mandar(alta(0, 'pc', 'a3', 'visto'))
  await mandar(alta(10, 'cel', 'a3'))
  assert.deepEqual([ver('pc').estado, ver('pc').vistas], ['visto', ['a3', 'a4']])
})
caso('«ya lo vi» al anotar cuenta hasta lo elegido, también al repetirlo (Naruto no marca Boruto)', async () => {
  await mandar(alta(0, 'x', 'a1', 'visto'), [10, 'calificar', { uid: 'x', estrellas: 5, opinion: '' }])
  assert.deepEqual(ver('x').vistas, ['a1'])
  await mandar([5, 'calificar', { uid: 'x', estrellas: 1, opinion: '' }])
  assert.deepEqual([ver('x').vistas, ver('x').estrellas], [['a1'], 5])
})
caso('lo quitado no revive con algo anterior; con algo posterior, sí', async () => {
  await mandar(alta(0, 'x', 'a5'), [1, 'calificar', { uid: 'x', estrellas: 4, opinion: '' }], [10, 'borrar', { uid: 'x' }])
  await mandar([5, 'ep', { uid: 'x', n: 3, parte: 'a5' }])
  assert.equal(ver('x'), undefined)
  await mandar([6, 'calificar', { uid: 'x', estrellas: 3, opinion: '' }])
  await mandar([15, 'ep', { uid: 'x', n: 7, parte: 'a5' }])
  assert.deepEqual([ver('x').ep, ver('x').estrellas], [7, 3])   // vuelve con todo lo suyo
  await mandar([12, 'borrar', { uid: 'x' }])   // un borrado que llega tarde tampoco gana
  assert.equal(ver('x').ep, 7)
})
caso('anotado sin red antes de quitarlo en la PC: sigue quitado; anotado después, entra', async () => {
  await mandar(alta(0, 'pc', 'a3'), [10, 'borrar', { uid: 'pc' }])
  await mandar(alta(5, 'cel', 'a4'))
  assert.equal(estadoCompleto().items.length, 0)
  await mandar(alta(20, 'cel2', 'a3'))
  assert.equal(estadoCompleto().items.length, 1)
})
caso('títulos de antes del historial y versiones de la app que no mandan la hora', async () => {
  db.exec(`INSERT INTO items (uid, nota, tipo, ref, estado, ep, en, estrellas, creado, cambiado) VALUES ('v', 'Dororo', 'anime', 'a5', 'viendo', 8, 'a5', 4, 1, 1)`)
  await mandar([5, 'calificar', { uid: 'v', estrellas: 3, opinion: '' }])
  assert.deepEqual([ver('v').ep, ver('v').estrellas], [8, 3])
  await aplicar([{ id: 'vieja', op: 'ep', uid: 'v', n: 9, parte: 'a5' }])
  assert.equal(ver('v').ep, 9)
  await mandar(alta(1, 'cel', 'a5', 'viendo'), [2, 'ep', { uid: 'cel', n: 2, parte: 'a5' }])
  assert.deepEqual([ver('v').ep, ver('v').estrellas, estadoCompleto().items.length], [9, 3, 1])
})
caso('anotado con la versión de antes y todavía sin identificar', async () => {
  const sin = (uid, nota, estado, estrellas, creado) => db.prepare('INSERT INTO items (uid, nota, tipo, estado, estrellas, creado, cambiado) VALUES (?,?,?,?,?,?,?)').run(uid, nota, 'anime', estado, estrellas, creado, creado)
  for (const f of F) db.prepare('INSERT OR REPLACE INTO alias VALUES (?,?,?)').run(f.titulo.toLowerCase(), f.ref, 'anime')
  sin('a', 'Dororo', 'visto', 4, T)
  sin('b', 'Naruto', 'viendo', null, T)
  await identificarPendientes()
  assert.deepEqual(ver('a'), { estado: 'visto', ep: 0, sigue: null, vistas: ['a5'], estrellas: 4 })
  assert.deepEqual([ver('b').estado, ver('b').vistas], ['viendo', []])
  sin('c', 'Boruto', 'visto', 5, T + 6e4)   // ya estaba, dentro de Naruto
  await identificarPendientes()
  assert.deepEqual([ver('c'), ver('b').vistas, ver('b').estrellas], [undefined, ['a1', 'a2'], 5])
})
caso('un celular con el reloj adelantado no gana por eso', async () => {
  await mandar(alta(0, 'x', 'a5'))
  const H = 36e5, ya = Date.now()
  await aplicar([{ id: 'r1', op: 'ep', uid: 'x', n: 3, parte: 'a5', al: ya - 20 * 6e4 + 5 * H }], ya + 5 * H)
  await aplicar([{ id: 'r2', op: 'ep', uid: 'x', n: 8, parte: 'a5', al: ya - 10 * 6e4 }], ya)
  assert.equal(ver('x').ep, 8)
  await aplicar([{ id: 'r2', op: 'ep', uid: 'x', n: 1, parte: 'a5', al: ya }], ya)   // repetida: no hace nada
  assert.equal(ver('x').ep, 8)
})
caso('un «terminado» repetido semanas después no marca la temporada que salió luego', async () => {
  await mandar(alta(0, 'x', 'a5'), [10, 'estado', { uid: 'x', estado: 'visto' }])
  const h = db.prepare("SELECT n, cambio FROM historial WHERE cambio LIKE '%\"op\":\"estado\"%'").get(), c = JSON.parse(h.cambio)
  assert.deepEqual(c.partes, { a5: ['emitida', 24] })
  db.prepare('UPDATE historial SET cambio = ? WHERE n = ?').run(JSON.stringify({ ...c, partes: {} }), h.n)   // como si entonces no existiera
  await mandar([5, 'calificar', { uid: 'x', estrellas: 2, opinion: '' }])
  assert.deepEqual([ver('x').vistas, ver('x').estrellas], [[], 2])
})
