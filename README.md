# FOLIO

Bloc de notas en una sola página (`index.html`) con aspecto de cuaderno: tinta grafito, hojas rayadas con margen rojo y fichas con pestañas de color.

**Demo en vivo:** https://folio-weebapp.pages.dev

## Características

- **Página autónoma:** HTML, CSS y JavaScript en `index.html`, más el editor ya compilado en `editor.js`. Si `editor.js` no carga, se escribe en un campo de texto simple.
- **Modo cuaderno u hoja libre:** las notas se reparten en hojas con anillas que se pasan solas al llenarse (también con `‹ ›`, `RePág`/`AvPág` o deslizando el dedo). `Alt+H` o el menú `···` cambian a una sola hoja continua. La entrada es un cuaderno que se abre.
- **Escritura sin símbolos:** al escribir se ven casillas, resaltado y enlaces de verdad; la nota se sigue guardando como Markdown.
- **Aspecto de cuaderno:** cada nota es una hoja con su número de folio, el fondo toma el color de su canal, los canales son separadores en el borde de la hoja, papel de rayas o cuadros (`Cuadros`) y temas `Día` y `Noche`.
- **Canales cromáticos + personalizados:** 5 canales base (`IDEA`, `SISTEMA`, `TAREA`, `CITA`, `BORRADOR`) más creación de canales personalizados con selector de color y contraste automático.
- **Escritura y formato:** `H1–H3`, negrita, cursiva, subrayado, tachado, resaltado, código, listas y casillas interactivas, tipografía (`SANS` / `SERIF` / `MONO`), escala (`S` / `M` / `L`) y modos `Editar | Dividir | Vista`.
- **Calendario:** una hoja más del cuaderno (`Alt+C`). Una tarea con `@28/12` (o `@28/12/2027`) aparece en el mes con el color de su canal y en `Hoy`, que reúne lo vencido, lo de hoy y los próximos 14 días. También se puede escribir en la propia hoja, en `Hoy` o en cualquier día del mes: esas tareas se guardan en la nota `Agenda`. La fecha es parte del texto de la nota; sin año se toma la más cercana a hoy.
- **Avisos:** la campana del calendario activa notificaciones en cada dispositivo (en iPhone, con Folio añadido a la pantalla de inicio). Llegan 3 días antes, 1 día antes y el mismo día a las 9:00, aunque Folio esté cerrado; los días y la hora se pueden cambiar.
- **Conexión entre ideas:** enlaces internos `[[nota]]` con autocompletado y referencias inversas (`VÍNCULOS`).
- **Imágenes editoriales:** adjuntar, arrastrar o pegar (`Ctrl+V`) con 4 modos de colocación (`ANCHO`, `CENTRO`, `IZQ`, `DER`) y adaptación al fondo (`ORIGINAL`, `FUNDIR`, `SIN FONDO` en Canvas).
- **Modo híbrido local + nube:** `localStorage` + `IndexedDB` offline, y sincronización privada por usuario con **Supabase** (Auth Google / enlace por correo + Postgres RLS + Storage privado).
- **Impresión / PDF y móvil:** hoja `@media print` limpia y diseño responsive táctil.

## Uso local

Abre `index.html` directamente en cualquier navegador o sírvelo con cualquier servidor estático:

```bash
npx serve .
```

## Cambiar el editor

El código está en `editor/src.js` (usa CodeMirror 6). Tras cambiarlo, regenera `editor.js` y sube los dos:

```bash
cd editor && npm install && npm run build
```

## Publicación

La web está en Cloudflare Pages (proyecto `folio-weebapp`) y se publica sola cuando un cambio llega a `main`. Las demás ramas generan una vista previa.

## Avisos

`sw.js` muestra las notificaciones y el Worker `folio-avisos` (`avisos/`) las envía: revisa cada 15 minutos qué toca a cada dispositivo. La página le habla por `/avisos/*` (`functions/avisos/`). Guarda en D1 solo las tareas con fecha sin hacer, y solo mientras la cuenta tenga avisos activados en algún dispositivo.

No se publica solo con `main`. Tras cambiar `avisos/worker.js`:

```bash
cd avisos && npx wrangler deploy
```
