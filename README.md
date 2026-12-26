# Serenity

**Human inspired, AI generated.**

Serenity is a calm, offline-capable coloring studio for iPad, Apple Pencil, touch, and the browser. Open a mandala or another generative page, fill and draw with quiet tools, and keep the session on the device. No accounts. No ads.

The idea is human: a still place to color. The implementation was generated with AI from that brief.

> **[Enter Serenity](https://bliedblad.github.io/Serenity/)**

Repository: [https://github.com/bliedblad/Serenity](https://github.com/bliedblad/Serenity)

![HTML5](https://img.shields.io/badge/HTML5-Canvas-orange)
![JavaScript](https://img.shields.io/badge/JavaScript-ES%20Modules-yellow)
![Paper.js](https://img.shields.io/badge/Paper.js-Vector%20Engine-blue)
![Vite](https://img.shields.io/badge/Vite-Build%20Tool-purple)
![License](https://img.shields.io/badge/License-MIT-green)

---

## What Serenity includes

- **Unified Fill** — solid color or linear/radial gradient, with start and end stops on the same picker
- **Pen** — fine-point stroke with size and softness
- **Pencil** — layered dry marks that grow darker with each pass
- **Brush** — wet wash with feathered edges, pigment pooling, and translucent layering
- **Eraser** — reset a fill or remove a drawn stroke
- **Stay in lines** — clip Pen, Pencil, and Brush to the region under the pointer
- **Stylus only** — ignore finger drawing when a pencil is in use
- **Pinch zoom, pan, and Fit** — keep the page framed between the header and footer
- **Hang Drum music** — generative tones synthesized in the browser
- **Local Gallery** — save, reopen, and delete pages in the browser
- **Export** — PNG, SVG, saved progress, and share links
- **Offline PWA** — installable app shell, launch loading bar, and versioned service-worker caching

Seasonal pigment themes sit beside the color bar: Default, Spring, Autumn, and Winter.

### Patterns

Mandala, Floral, Geometric, Zentangle, Ocean, Elephant, Butterfly, Celestial, Garden, Mosaic, Kente, Sashiko, Paisley, and Spirograph. Spirograph generates a new random page on each tap.

---

## Inspirations & Credits

Serenity stands on earlier work. Please keep these attributions with the project:

- **[Stillness](https://github.com/LadyNaggaga/Stillness)** by Maria Naggaga — the original MIT-licensed calming coloring app that inspired Serenity's foundation and patterns.
- **[Watercolor Playground](https://github.com/msurguy/watercolor-playground)** — inspiration for the 3D pigment palette bar, native color wheel + eyedropper, wet watercolor brush feel, top header controls, and zoom/fit design.
- **[SolidCraft](https://app.solidcraft.io/)** — inspiration for the instant inline launch loading bar and atomic versioned Service Worker offline caching architecture.

---

## Getting started

```bash
git clone https://github.com/bliedblad/Serenity.git
cd Serenity
npm install
```

### Development server

```bash
npm run dev
```

### Production build

```bash
npm run build
```

This writes the static app into `docs/`, including a regenerated `docs/sw.js` whose precache list matches the hashed assets.

### GitHub Pages

The site deploys from `docs/` at [https://bliedblad.github.io/Serenity/](https://bliedblad.github.io/Serenity/). Vite is configured with `base: '/Serenity/'` so asset URLs match that path. The web app manifest uses `start_url` and `scope` of `./`, so the installed app stays inside the Pages folder.

---

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `F` | Fill |
| `B` | Pen |
| `P` | Pencil |
| `W` | Brush |
| `E` | Eraser |
| `Space` + drag | Pan |
| `+` / `-` | Zoom in / out |
| `0` | Fit to screen |
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` | Redo |

Saved gallery items and progress stay on the original localStorage keys, so pages stored before the Serenity rename still open.

---

## License

MIT — free for personal and commercial use. See [LICENSE](LICENSE).
