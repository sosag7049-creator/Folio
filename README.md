# FOLIO

Bloc de notas minimalista de un solo archivo (`index.html`), inspirado en diseño editorial suizo e industrial funcional (Dieter Rams / Teenage Engineering).

**Demo en vivo:** https://folio-weebapp.pages.dev

## Características

- **Un solo archivo autónomo:** HTML, CSS y JavaScript sin dependencias de build.
- **Estética editorial suiza:** retícula de `1px`, temas `PAPEL` (`#F6F4EE`) y `CARBÓN` (`#121212`), retícula milimetrada activable (`RED`) e intro de cortina dividida (`50vh`).
- **Canales cromáticos + personalizados:** 5 canales base (`IDEA`, `SISTEMA`, `TAREA`, `CITA`, `BORRADOR`) más creación de canales personalizados con selector de color y contraste automático.
- **Escritura y formato:** `H1–H3`, negrita, cursiva, subrayado, tachado, resaltado, código, listas y casillas interactivas, tipografía (`SANS` / `SERIF` / `MONO`), escala (`S` / `M` / `L`) y modos `EDITAR | SPLIT | VISTA`.
- **Conexión entre ideas:** enlaces internos `[[nota]]` con autocompletado y referencias inversas (`VÍNCULOS`).
- **Imágenes editoriales:** adjuntar, arrastrar o pegar (`Ctrl+V`) con 4 modos de colocación (`ANCHO`, `CENTRO`, `IZQ`, `DER`) y adaptación al fondo (`ORIGINAL`, `FUNDIR`, `SIN FONDO` en Canvas).
- **Modo híbrido local + nube:** `localStorage` + `IndexedDB` offline, y sincronización privada por usuario con **Supabase** (Auth Google / enlace por correo + Postgres RLS + Storage privado).
- **Impresión / PDF y móvil:** hoja `@media print` limpia y diseño responsive táctil.

## Uso local

Abre `index.html` directamente en cualquier navegador o sírvelo con cualquier servidor estático:

```bash
npx serve .
```

## Publicación

La web está en Cloudflare Pages (proyecto `folio-weebapp`) y se publica a mano subiendo `index.html`. El flujo `.github/workflows/publicar.yml` puede hacerlo solo, pero está desactivado: para usarlo hay que activarlo en Actions y guardar los secretos `CLOUDFLARE_API_TOKEN` (permiso *Cloudflare Pages: Edit*) y `CLOUDFLARE_ACCOUNT_ID`.
