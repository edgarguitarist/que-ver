# Qué ver

Inventario de animes, películas y series de Edgar. Qué hace y cómo está armado: `README.md`.

## Reglas que no se ven en el código

- **Nada entra identificado sin una ficha real y un parecido claro** (`elegir` en `public/nucleo.js`). Ante la duda se
  pregunta. Edgar lo pidió expresamente (26-dic-2026): «que haya fiabilidad de que lo que yo agregué realmente existe».
  Todo cruce malo que aparezca se añade como caso a `lib/nucleo.test.js`.
- **«Visto» se guarda por temporada** (tabla `vistas`), y el estado que se muestra se calcula (`enQueVas`). No añadir un
  «visto» global: es justo lo que hacía olvidar las temporadas nuevas.
- **«Ya lo vi» marca lo elegido y sus temporadas anteriores, nunca la saga entera ni las películas** (`vistoHasta`): Edgar
  eligió Naruto Shippuden y le salió Boruto como visto. `en` guarda de qué temporada es el capítulo, para poder ir por la
  serie sin haber visto la película de antes. Lo que cambia estados vive en `nucleo.js` y lo usan pantalla y servidor.
  Sí entran las temporadas que son la misma serie con un número más (`continua`): de Attack on Titan solo se marcaba la
  primera (29-dic-2026). Para lo demás, la hoja de calificar pregunta hasta qué temporada.
- **«A medias» (`pausa`) no es «Viendo»** (1-ene-2027: en «Sigue viendo» se le mezclaba lo que ve ahora con lo que dejó para otro día).
  Decir el capítulo no lo devuelve a «Viendo» (`enPausa`); «Retomar» o sumar un capítulo, sí. «A medias» de Para ti guarda `pausa`.
- **La portada de Hoy sugiere solo lo no empezado**; lo que se está viendo va en «Sigue viendo» (1-ene-2027: Black Clover salía
  arriba como si fuera nuevo). El recuento de sus filtros cuenta lo mismo.
- **«Temporada N» solo si es la misma serie con un número más** (`nombrar`): Shippuden y Boruto van por su nombre, y la ficha
  habla de «partes». La saga sigue en un solo título. Para contar temporadas, `temporada(p)`, nunca el texto del nombre.
- **Clic derecho o mantener presionado un resultado de Anotar abre su ficha** (`ver:` en `#encimera`, `/api/ficha`) sin guardar nada:
  no reconocía Kamisama Kiss porque él lo conoce como Kamisama Hajimemashita. El resultado dice también por qué nombre salió (`porNombre`).
- **Buscar en Mi lista mira también dentro de cada ficha** (`coincide`): «Boruto» sale con su portada y «Dentro de Naruto». El foco
  de Anotar se pone en `pintar`, dentro del mismo toque; en `hashchange` llegaba tarde y el teléfono no sacaba el teclado.
- En Anotar solo se guarda al tocar un título o el botón de abajo. Todo botón dentro de un formulario lleva `type="button"`.
  **No se cierra al guardar**: Edgar anota varios seguidos. Volver a tocar un título lo cambia al estado elegido, y las
  etiquetas de los resultados dicen lo mismo que los botones (`COMO`).
- Calificar, «en qué te quedaste» y la imagen en grande se abren en `#encimera`, encima de la ficha (`#hoja`), que no se
  repinta ni se cierra. El hueco de la barra de desplazamiento queda reservado para que la lista no salte al abrirlas.
- La web y la app mandan la misma cola de operaciones a `/api/sync`. Cada una lleva un `id`; repetirla no hace nada.
  La pantalla las aplica al instante (`LOCAL` en `app.js`) y la respuesta del servidor manda: si cambia una, cambiar la otra.
- **Entre la PC y el celular gana el cambio que se hizo más tarde, no el que llega más tarde** (pedido el 1-ene-2027). Cada
  operación lleva su hora (`al`) y la tabla `historial` guarda cómo estaba el título antes de cada una: si llega una atrasada se
  vuelve a ese punto y se repiten las posteriores. Un título anotado en los dos se junta en uno con los cambios de ambos en orden
  (`asignar`), lo quitado solo vuelve si se tocó después, y anotar de nuevo como «quiero verlo» no borra lo visto. Todo cambio
  de un título pasa por `anotarCambio`; una operación nueva debe poder repetirse. Casos en `lib/sync.test.js`.
- **«Para ti» aprende de todo**: notas, estados, «Paso» (un poco en contra) y los motivos de una nota baja (`motivos`). Si dice qué
  no le gustó, pesa en contra solo eso; la trama no dice nada de otros títulos. Los motivos son opcionales: no quiere más pasos.
  Lo que la gente recomienda a partir de lo recién anotado entra como candidato al momento (`ampliarCatalogo`).
  **Tiene que verse que cambia** (reclamo del 1-ene-2027: entraba un título al final y arriba todo igual): lo último que marca
  pesa mucho (`loUltimo`) y lo nuevo entra en el hueco de la tarjeta que tocó, sin mover las demás (`acomodar`).
- «Dónde verlo» es la API interna de JustWatch para Ecuador. Solo devuelve lo disponible en el país, así que «sin
  resultado» casi siempre significa que no está. **Consultarla despacio**: el 26-dic-2026 respondió 403 tras unas 700
  consultas seguidas; ante un rechazo se pausa dos días, no se intenta esquivar. `mismaObra` impide tomar la plataforma de otra obra: el id de IMDb en
  cine; el título original y el año en anime, y si no, el id de IMDb.
- **Nombres:** en cine manda el español de Latinoamérica (JustWatch `es-419`; lo que no conoce, Wikidata). En anime el
  principal sigue siendo el inglés y la ficha muestra español, inglés y japonés, sin repetir los iguales. JustWatch se
  consulta de ocho en ocho títulos por petición (`dondeVerVarios`).
- El navegador interno de Android puede ser viejo (el del emulador no tiene `Object.groupBy`): probar siempre en la app.
- **Noticias de anuncios** (`lib/noticias.js`): RSS de Google Noticias, solo para lo que aún no sale, una consulta cada 3 s y
  una vez por semana. Solo pasan medios de la lista `MEDIOS` que nombren la obra y la temporada correcta; ni rumores ni
  preguntas. Si algo malo se cuela, añadir el titular a `lib/noticias.test.js`. Sin noticia, quedan las cuentas oficiales.
  El 26-dic-2026 respondió 429 por repetir pruebas: ante eso se pausa un día. Para probar el filtro, titulares guardados.
- AniList permite 30 peticiones por minuto: todo pasa en fila por `anilist()`.
- **El repo es público y lo usan otras personas.** No versionar `datos/` ni `import/keep.json`, ni dejar en el código
  nada propio de Edgar: ni la dirección de su PC, ni su país como texto fijo.
- **La app encuentra la PC sola** (`Buscar.kt`): recorre el wifi preguntando `/api/hola`. Cada servidor tiene un `id` que
  viaja en la cabecera `x-que-ver`; si no coincide con el recordado, ni la app le cree ni el servidor acepta el pedido
  (421). Así no se mezcla con la lista de otra persona. Solo busca con la app abierta, nunca en segundo plano.

- Diseño «Cartelera», elegido por Edgar entre cuatro (26-dic-2026): fondo casi negro, la imagen manda, blanco para la
  acción y amarillo solo para notas. Botones **con texto, no iconos sueltos** (los de «i» y flecha no se entendían).
  Las estrellas que se tocan son suyas; la nota del público (AniList, IMDb) se guarda de 0 a 100 y se muestra sobre 5,
  en la misma escala, porque verla sobre 10 le confundía. No mezclarlas: en la portada, la suya a la izquierda y la del
  público a la derecha. Opciones que se excluyen van en una pieza (`segmento`) y las que se suman, en casillas (`opc`): las
  píldoras sueltas no le gustaron.

- Filtro: `cumple` en `public/nucleo.js` vale para la web, la app y el servidor. Lo que no tiene el dato por el que se
  filtra no pasa. Mientras se arrastra una barra no se repinta la hoja, porque se cortaría el gesto.

## Videos de la PC («En tu PC», pedido el 1-ene-2027)

- `lib/videos.js` lee `CARPETA_ANIME` (en `datos/.env`, que no se versiona). **Los videos no se tocan ni se convierten**: los torrents
  siguen compartiéndose. El navegador no deja elegir pista de audio, así que al enviar un MKV se cambia en la cabecera el tipo de las
  demás pistas (`cabeceraCon`) y solo queda la elegida. Si un nombre de archivo se lee mal, añadirlo a `lib/videos.test.js`.
- Un torrent a medias ocupa su tamaño completo: `completo` busca trozos de ceros.
- **En la app el reproductor es otra pantalla** (`Cine.kt`), servida por la PC: desde la página segura de la app Android bloquea el video
  sin cifrar, también con el contenido mixto permitido (comprobado en WebView 113). Ahí no hay puente nativo.
- El reproductor se pinta una sola vez (`REPRODUCTOR`): todo lo demás se cambia por dentro, o se cortaría el video.
- Los subtítulos en español se traducen aquí del inglés, se guardan como `.es.auto.srt` y dicen que son traducidos; uno puesto a mano va antes (`alLado`). No bajarlos de índices de copias.

## Servidor

PM2, proceso `que-ver`, puerto 4330. Tras tocar `server.js`, `lib/` o `public/nucleo.js`: `pm2 restart que-ver`.
El resto de `public/` se sirve del disco, pero **la app lleva su propia copia**: un cambio de interfaz también pide release.

## Flujo de trabajo: igual que Clima y Reproductor

Todo cambio terminado se publica, para que llegue al teléfono por el actualizador:

1. Subir `versionCode` y `versionName` en `android/app/build.gradle.kts`.
2. `npm test` y, en `android/`, `JAVA_HOME="/c/Program Files/Java/jdk-22" ./gradlew assembleRelease`.
3. Comprobar que la firma es la de la versión anterior (`apksigner verify --print-certs` contra el último de `dist/`).
4. Probar el APK de release en el emulador sin ventana (AVD `afinador`): primera apertura, anotar sin red y sincronizar.
5. Commit en `master` con el formato `Qué ver X.Y.Z: qué cambió` y `git push`.
6. Copiar a `dist/QueVer-X.Y.Z.apk` y `gh release create vX.Y.Z dist/QueVer-X.Y.Z.apk --title "Qué ver X.Y.Z" --notes "…"`
   con la cuenta `edgarguitarist`.
