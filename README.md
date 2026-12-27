# Qué ver

Mi inventario de animes, películas y series: qué tengo pendiente, qué dejé a medias, qué temporada nueva salió y qué me
conviene ver con el tiempo que tengo. Un servidor en la PC de casa, una web y una app de Android que también anota sin
conexión.

## Qué hace

- **¿Cuánto tiempo tienes?** Elige entre lo pendiente algo que quepa en 2 horas, una tarde o un fin de semana, empezando
  por lo que más va con tus gustos.
- **Visto no es olvidado.** Se guarda qué temporadas viste. Si anuncian o estrenan otra, el título vuelve solo a la
  portada, con una etiqueta del día, el mes o la estación en que sale, y la app avisa con una notificación.
- **Anota como te acuerdes**: en japonés, inglés o español, a medias o con faltas. Si el parecido no es claro no adivina:
  muestra las opciones y tú tocas la correcta.
- **Cada ficha** trae sinopsis, tráiler, capturas, géneros, temporadas, capítulos, minutos por capítulo y duración total.
- **Dónde verlo**: en qué plataformas está en tu país, con el enlace. El país se cambia con la variable `PAIS` (por
  defecto, `EC`).
- **Filtros** por tiempo, años, tipo, géneros (pedir o excluir), estudio, director o actor y plataforma, en Hoy, Mi lista y
  Para ti. Cada estudio o persona tiene su página: lo que ya tienes y qué más ha hecho.
- **Calificaciones** de 1 a 5 estrellas con una nota tuya, junto a la del público (AniList o IMDb).
- **Para ti**: recomendaciones según lo que guardas, terminas y puntúas.
- **App de Android**: abre sin conexión, y lo anotado fuera de casa se manda solo al volver a la red. Se actualiza desde
  los releases de este repo.

Los datos salen de [AniList](https://anilist.co) y [Kitsu](https://kitsu.app) (anime), de IMDb y Cinemeta (cine y
series) y de [JustWatch](https://www.justwatch.com) (plataformas). Ninguno pide cuenta ni clave.

## Poner en marcha

Hace falta Node 24. No hay dependencias que instalar.

```bash
npm start      # http://localhost:4330
npm test
```

En segundo plano, con PM2: `pm2 start ecosystem.config.cjs`.

La app está en los [releases](https://github.com/edgarguitarist/que-ver/releases/latest). La dirección de la PC se cambia
al pie de la pantalla, en «Dirección de tu PC».

**Es para una red de casa**: no tiene usuarios ni contraseña. No abras el puerto a internet.

## Cómo está armado

| Ruta | Qué es |
|---|---|
| `server.js` | API, base SQLite (`node:sqlite`), identificación de títulos, revisión diaria y recomendaciones |
| `lib/fuentes.js` | Acceso a AniList, Kitsu, IMDb, Cinemeta y JustWatch |
| `public/` | La web. `nucleo.js` es la lógica pura que comparten el servidor y la pantalla |
| `android/` | La app: empaqueta `public/` y le añade red nativa, envío en segundo plano y actualizador |
