import test from 'node:test'
import assert from 'node:assert/strict'
import { alLado, aVtt, leerNombre, leerSubtitulo, subtituloDe, duenio, enParte } from './videos.js'

const corto = (a) => { const x = leerNombre(a); return x && [x.titulo, x.temporada, x.n, x.extra] }
test('qué capítulo es cada archivo', () => {
  for (const [a, r] of [
    ['Nombre Corto - A Long Title With Words - S01E11 [BD 1080p HEVC 10bit AAC-FLAC] [Dual-Audio].mkv', ['Nombre Corto - A Long Title With Words', 1, 11, false]],
    ['[Grupo] Serie Uno The Animation - 11 END (BD 1080p Opus 2.0 x265) [Dual Audio].mkv', ['Serie Uno The Animation', null, 11, false]],
    ['[Grupo] Serie Uno the Animation OVA - EX01v2 (BD 1080p AVC FLAC).mkv', ['Serie Uno the Animation', null, 1, true]],
    ['[Grupo-Studio] Serie Dos [01][Ma10p_1080p][x265_flac].mkv', ['Serie Dos', null, 1, false]],
    ['[Grupo-Studio] Serie Dos [NCOP][Ma10p_1080p][x265_flac].mkv', null],
    ['[Grupo-Studio] Serie Dos [Web Preview 01][Ma10p_1080p][x265_flac].mkv', null],
    ['[Grupo-Studio] Serie Dos [CM01][Ma10p_1080p][x265_flac].mkv', null],
    ['[Grupo] Great Teacher Onizuka HD Latino 07.mp4', ['Great Teacher Onizuka', null, 7, false]],
    ['Slam Dunk - 08.mp4', ['Slam Dunk', null, 8, false]],
    ['[Grupo] Mob Psycho 100 S3 - 05 (1080p) [ABCD1234].mkv', ['Mob Psycho 100', 3, 5, false]],
    ['Dr.Stone.S02E03.1080p.WEB-DL.mkv', ['Dr Stone', 2, 3, false]],
    ['[Grupo] One Piece - 1071 [1080p].mkv', ['One Piece', null, 1071, false]],
    ['Your Name (2016) [BD 1080p].mkv', ['Your Name', null, null, false]],
    ['Blade Runner 2049.mkv', ['Blade Runner 2049', null, null, false]],
  ]) assert.deepEqual(corto(a), r, a)
})

const p = (id, titulo, eps, x = {}) => ({ id, titulo, eps, estado: 'emitida', formato: 'TV', ...x })
const item = (uid, partes) => ({ uid, nota: partes[0].titulo, tipo: 'anime', ref: partes[0].id, ficha: { titulo: partes[0].titulo, nombres: [partes[0].titulo] }, partes })
const LISTA = [
  item('n', [p('a1', 'Naruto', 220), p('a2', 'Naruto: Shippuden', 500), p('a3', 'Boruto', 293)]),
  item('k', [p('a4', 'Nombre Corto: A Long Title With Words', 12)]),
  item('b', [p('a5', 'Black Clover', 170), p('a6', 'Black Clover Season 2', 13)]),
  item('m', [p('a7', 'Your Name', 1, { formato: 'MOVIE' })]),
]
test('de qué título de la lista es', () => {
  const de = (a, alias) => { const x = leerNombre(a), i = duenio(x.titulo, LISTA, alias), r = i && enParte(x, i, alias); return r ? [i.uid, r.parte, r.n] : null }
  assert.deepEqual(de('Nombre Corto - A Long Title With Words - S01E11 [BD].mkv'), ['k', 'a4', 11])
  assert.deepEqual(de('Boruto - 208.mkv'), ['n', 'a3', 208])
  assert.deepEqual(de('Naruto Shippuden - 08.mkv'), ['n', 'a2', 8])
  assert.deepEqual(de('Naruto - 08.mkv'), ['n', 'a1', 8])
  assert.deepEqual(de('Black Clover S02E03.mkv'), ['b', 'a6', 3])
  assert.deepEqual(de('Black Clover - 172.mkv'), ['b', 'a6', 2])
  assert.deepEqual(de('Your Name (2016).mkv'), ['m', 'a7', 1])
  assert.equal(de('Serie Dos - 01.mkv'), null)
  assert.deepEqual(de('Nombre raro - 03.mkv', 'a6'), ['b', 'a6', 3])
  assert.deepEqual(de('Black Clover S09E01.mkv'), ['b', null, 1])
})

test('el subtítulo que va con cada video: uno bueno va antes que el automático', () => {
  const l = ['A - 1.mkv', 'A - 1.es.auto.srt', 'A - 10.es.srt', 'A - 2.mkv', 'A - 2.es.auto.srt', 'A - 2.es.srt', 'A - 3.srt', 'A - 4.en.srt']
  assert.deepEqual(alLado('A - 1.mkv', l), { archivo: 'A - 1.es.auto.srt', auto: true })
  assert.deepEqual(alLado('A - 2.mkv', l), { archivo: 'A - 2.es.srt', auto: false })
  assert.deepEqual(alLado('A - 3.mkv', l), { archivo: 'A - 3.srt', auto: false })
  assert.equal(alLado('A - 4.mkv', l), null)
})

test('subtítulos: diálogos sin dibujos ni carteles animados, y la pista que toca', () => {
  const l = leerSubtitulo(`[Events]
Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,{\\i1}Hola,{\\i0} ¿qué\\Ntal?
Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,Hola, ¿qué\\Ntal?
Dialogue: 0,0:00:02.00,0:00:02.04,Sign,,0,0,0,,{\\pos(1,2)}Cartel
Dialogue: 0,0:00:02.00,0:00:05.00,Sign,,0,0,0,,{\\p1}m 0 0 l 10 10
Dialogue: 0,0:01:00.00,0:01:02.00,Default,,0,0,0,,{\\an8}A < B`)
  assert.deepEqual(l, [{ de: 1, a: 3.5, texto: 'Hola, ¿qué\ntal?', arriba: false }, { de: 60, a: 62, texto: 'A < B', arriba: true }])
  assert.match(aVtt(l), /00:01:00\.000 --> 00:01:02\.000 line:0\nA &lt; B/)
  assert.equal(leerSubtitulo('1\n00:00:01,000 --> 00:00:02,000\nUno\n\n2\n00:00:03,000 --> 00:00:04,000\nDos\n').length, 2)
  const s = (idioma, nombre, codec = 'S_TEXT/ASS') => ({ tipo: 17, idioma, nombre, codec })
  assert.deepEqual(subtituloDe({ pistas: [s('eng', 'Signs & Songs'), s('eng', 'Dialogue')] }), { n: 1, es: false })
  assert.deepEqual(subtituloDe({ pistas: [s('eng', ''), s('spa', 'Forced'), s('es-419', 'Latino')] }), { n: 2, es: true })
  assert.equal(subtituloDe({ pistas: [s('spa', '', 'S_HDMV/PGS')] }), null)
})
