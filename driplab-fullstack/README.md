# DripLab

This folder contains:
- `index.html` — API-ready frontend (configure window.ENV and point to your proxy).
- `index-free.html` — Free API edition (DummyJSON) — works as a static site with no backend.
- `server.js` — Node/Express proxy for catalog + try-on (fill `.env.example`).
- `package.json` — deps and start scripts.
- `.env.example` — copy to `.env` and fill keys/URLs.

## Quick start (Free API)
Open `index-free.html` locally, or deploy `driplab-free-site.zip` as a static site (GitHub Pages/Netlify).

## Quick start (Full stack)
```bash
npm i
cp .env.example .env  # fill values
npm run dev
# open index.html which points to /api endpoints
```

