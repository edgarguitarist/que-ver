# Qué ver

Mi inventario de animes, películas y series: qué tengo pendiente, qué dejé a medias, qué temporada nueva salió y qué me
conviene ver con el tiempo que tengo. Un servidor en la PC de casa, una web y una app de Android que también anota sin
conexión.

## Qué hace

- **¿Cuánto tiempo tienes?** Elige entre lo pendiente algo que quepa en 2 horas, una tarde o un fin de semana, empezando
  por lo que más va con tus gustos.
- **Visto no es olvidado.** Se guarda qué temporadas viste. Si anuncian o estrenan otra, el título vuelve solo a la
  portada, con una etiqueta del día, el mes o la estación en que sale, y la app avisa con una notificación.
- **Qué se anunció y dónde**: de lo que aún no sale, el tráiler, la noticia en español con su medio y fecha, y las cuentas
  oficiales.
- **Anota como te acuerdes**: en japonés, inglés o español, a medias o con faltas. Si el parecido no es claro no adivina:
  muestra las opciones y tú tocas la correcta.
- **Cada ficha** trae sinopsis, tráiler, capturas, géneros, temporadas, capítulos, minutos por capítulo y duración total.
- **Dónde verlo**: en qué plataformas está en tu país, con el enlace. El país se cambia con la variable `PAIS` (por
  defecto, `EC`).
- **Filtros** por tiempo, años, tipo, géneros (pedir o excluir), estudio, director o actor y plataforma, en Hoy, Mi lista y
  Para ti. Cada estudio o persona tiene su página: lo que ya tienes y qué más ha hecho.
- **Calificaciones** de 1 a 5 estrellas con una nota tuya, junto a la del público (AniList o IMDb) en la misma escala.
- **Para ti**: recomendaciones según lo que guardas, terminas, puntúas y pasas, y por qué no te gustó algo. Se renuevan al momento.
- **App de Android**: abre sin conexión, y lo anotado fuera de casa se manda solo al volver a la red. Se actualiza desde
  los releases de este repo.

Los datos salen de [AniList](https://anilist.co) y [Kitsu](https://kitsu.app) (anime), de IMDb y Cinemeta (cine y
series) de [JustWatch](https://www.justwatch.com) (plataformas) y de Google Noticias (anuncios). Ninguno pide cuenta ni clave.

## Poner en marcha

Cada quien usa su propio servidor, con su propia lista. Hace falta [Node 24](https://nodejs.org) y nada más.

**1. En la PC**

```bash
git clone https://github.com/edgarguitarist/que-ver.git
cd que-ver
npm start      # http://localhost:4330
```

La primera vez, Windows pregunta si permite a Node usar la red: hay que aceptar para redes privadas, o el teléfono no
podrá conectarse. La lista se guarda en `datos/`.

Si no estás en Ecuador, pon tu país para que «Dónde verlo» acierte: `PAIS=MX npm start`, o en PowerShell
`$env:PAIS = 'MX'; npm start`.

**2. En el teléfono**

Instala el APK de los [releases](https://github.com/edgarguitarist/que-ver/releases/latest) y ábrelo conectado al mismo
wifi que la PC. **La encuentra sola**, y si el router le cambia la dirección, la vuelve a encontrar al abrirse. Si en el
wifi hay varias PC con Qué ver, se elige una en «Conexión con tu PC», al pie de la pantalla. Ahí también se escribe la
dirección a mano, que hace falta con otro puerto o si la red separa los equipos.

**Que quede siempre encendido** (opcional), con [PM2](https://pm2.keymetrics.io): `pm2 start ecosystem.config.cjs`.

**Ver los videos que tienes en la PC** (opcional). Crea `datos/.env` y reinicia:

```
CARPETA_ANIME=D:/Anime
TRADUCTOR='"C:/ruta/python.exe" "C:/ruta/traducir.py"'
```

Los capítulos de esa carpeta aparecen en la ficha de cada título y en «En tu PC», y al terminarlos se marcan solos. Se
mira cada dos minutos, también en subcarpetas; lo que se está bajando espera a estar completo. Los videos se envían tal
cual, sin convertir: los HEVC dependen de que el aparato los abra. Para los subtítulos que vienen dentro de un MKV hace
falta [ffmpeg](https://ffmpeg.org). Con `TRADUCTOR`, los que solo están en inglés se traducen y quedan al lado del video
como `.es.auto.srt`; es cualquier programa que acepte `entrada.srt --salida salida.srt`. También vale poner ahí tu propio `.srt`.

**Es para una red de casa**: no tiene usuarios ni contraseña, y cualquiera en tu wifi puede ver y cambiar la lista, y ver los videos de esa carpeta. No
abras el puerto a internet.

Para las pruebas: `npm test`.

## Cómo está armado

| Ruta | Qué es |
|---|---|
| `server.js` | API, base SQLite (`node:sqlite`), identificación de títulos, revisión diaria y recomendaciones |
| `lib/fuentes.js` | Acceso a AniList, Kitsu, IMDb, Cinemeta, JustWatch y Wikidata |
| `public/` | La web. `nucleo.js` es la lógica pura que comparten el servidor y la pantalla |
| `android/` | La app: empaqueta `public/` y le añade red nativa, envío en segundo plano y actualizador |
