// Carga única de unas notas ya cruzadas: import/keep.json, [{ nota, tipo, ref, estado, estrellas }]. Repetirla no duplica nada.
import fs from 'node:fs'
import { db, revisar, estadoCompleto } from '../server.js'
import { normal } from '../public/nucleo.js'

const notas = JSON.parse(fs.readFileSync(new URL('keep.json', import.meta.url), 'utf8'))
const poner = db.prepare('INSERT OR IGNORE INTO items (uid, nota, tipo, estado, estrellas, creado, cambiado) VALUES (?,?,?,?,?,?,?)')
const alias = db.prepare('INSERT OR REPLACE INTO alias VALUES (?,?,?)')
const ya = db.prepare("SELECT valor FROM ajustes WHERE clave = 'keep'").get()
if (ya) { console.log('Las notas ya se importaron.'); process.exit() }
const base = Date.now()
notas.forEach((n, i) => {
  poner.run(`keep-${i}`, n.nota, n.tipo, n.estado, n.estrellas, base - i * 1000, base)
  if (n.ref) alias.run(normal(n.nota), n.ref, n.tipo)
})
await revisar({ fuerza: true })
const { items } = estadoCompleto()
if (items.every((i) => i.ref || i.buscado)) db.prepare("INSERT INTO ajustes VALUES ('keep', '1')").run()
console.log(`${notas.length} notas → ${items.length} títulos, ${items.filter((i) => !i.ref).length} por identificar`)
console.log(Object.entries(Object.groupBy(items, (i) => i.estado)).map(([k, v]) => `${k}: ${v.length}`).join(' · '))
process.exit()
