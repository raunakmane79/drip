
/**
 * DripLab API Proxy
 * - /api/catalog  -> Macy's official API (if you have keys) or Rakuten Product Search API fallback
 * - /api/tryon    -> Forwards photo + item IDs to your try-on provider ("Nano Banana Gemini Pro" or equivalent)
 *
 * Security: Keep all secrets server-side. Never put tokens in the HTML.
 */

import express from 'express';
import fetch from 'node-fetch';
import multer from 'multer';
import FormData from 'form-data';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

const app = express();
app.use(express.json());

/* ------------------------------
   Config via .env
   ------------------------------
   MACYS_API_BASE=https://api.macys.com  (example, confirm in Macy's docs)
   MACYS_API_KEY=xxxxx
   USE_RAKUTEN_FALLBACK=true|false
   RAKUTEN_PRODUCT_SEARCH=https://api.rakutenadvertising.com/productsearch/1.0
   RAKUTEN_ACCESS_TOKEN=Bearer xxxxx
   TRYON_PROVIDER_URL=https://your-tryon-provider.example/v1/tryon
   TRYON_API_KEY=xxxxx
---------------------------------*/

const cfg = {
  macysBase: process.env.MACYS_API_BASE || 'https://api.macys.com',
  macysKey: process.env.MACYS_API_KEY || '',
  useRakuten: String(process.env.USE_RAKUTEN_FALLBACK || 'true').toLowerCase() === 'true',
  rakutenBase: process.env.RAKUTEN_PRODUCT_SEARCH || 'https://api.rakutenadvertising.com/productsearch/1.0',
  rakutenToken: process.env.RAKUTEN_ACCESS_TOKEN || '',
  tryonUrl: process.env.TRYON_PROVIDER_URL || '',
  tryonKey: process.env.TRYON_API_KEY || '',
  port: process.env.PORT || 3001,
};

// Simple normalization so the frontend can stay the same
function normalize(items = []) {
  return items.map((p) => ({
    id: p.id || p.productId || p.sku || p.upc || cryptoRandom(),
    title: p.title || p.name || p.productName || 'Untitled',
    brand: p.brand || p.brandName || (p.merchant && p.merchant.name) || 'Brand',
    gender: p.gender || 'Unisex',
    price: Number(p.price || p.salePrice || p.retailPrice || p.minPrice || 0),
    img: p.img || p.image || p.imageUrl || (Array.isArray(p.images) ? p.images[0] : null) || '',
    tags: p.tags || p.categories || [],
  }));
}

function cryptoRandom() {
  return 'id-' + Math.random().toString(36).slice(2);
}

/* -------------------------------------
   /api/catalog  (GET)
   Query params: q, budget, gender, chips
-------------------------------------- */
app.get('/api/catalog', async (req, res) => {
  const { q, budget, gender } = req.query;

  try {
    // Preferred: Macy's official API (requires registration & approval)
    if (!cfg.useRakuten && cfg.macysKey) {
      // TODO: Confirm endpoint path & params with Macy's developer docs (Mashery portal).
      // Example placeholder path (replace with real):
      const url = new URL('/v3/catalog/products/search', cfg.macysBase);
      if (q) url.searchParams.set('keyword', String(q));
      url.searchParams.set('limit', '40');
      // Add additional filters as supported by Macy's API (price range, gender, category)

      const r = await fetch(url.toString(), {
        headers: {
          'Accept': 'application/json',
          'x-macys-webservice-client-id': cfg.macysKey,
        },
      });
      if (!r.ok) throw new Error(`Macy's API error ${r.status}`);
      const data = await r.json();
      // TODO: map Macy's response schema to a product array
      const products = Array.isArray(data.products) ? data.products : (data.searchResults || []);
      return res.json(normalize(products));
    }

    // Fallback: Rakuten Advertising Product Search API (requires advertiser approval + token)
    if (cfg.rakutenToken) {
      const url = new URL(cfg.rakutenBase + '/products');
      if (q) url.searchParams.set('keyword', String(q));
      url.searchParams.set('results', '40');
      // Filter to Macy's advertiser if needed:
      // You can pass advertiserId once you know Macy's advertiser ID in Rakuten.
      // url.searchParams.set('advertiserId', 'YOUR_MACYS_ADVERTISER_ID');

      const r = await fetch(url.toString(), {
        headers: {
          'Authorization': cfg.rakutenToken,
          'Accept': 'application/json',
        },
      });
      if (!r.ok) throw new Error(`Rakuten Product Search error ${r.status}`);
      const data = await r.json();
      const products = Array.isArray(data?.results) ? data.results.map(x => ({
        id: x?.sku || x?.upc || x?.productId,
        title: x?.productName,
        brand: x?.brand,
        gender: 'Unisex',
        price: x?.salePrice || x?.price,
        img: x?.imageUrl,
        tags: [x?.category],
      })) : [];
      return res.json(normalize(products));
    }

    // If no API keys configured, send empty list
    return res.json([]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: String(err) });
  }
});

/* -------------------------------------
   /api/tryon  (POST multipart)
   Body: photo (file), items (JSON array of item IDs)
-------------------------------------- */
const upload = multer({ storage: multer.memoryStorage() });
app.post('/api/tryon', upload.single('photo'), async (req, res) => {
  try {
    const items = JSON.parse(req.body.items || '[]');
    if (!req.file) return res.status(400).json({ error: 'photo is required' });
    if (!cfg.tryonUrl) return res.status(500).json({ error: 'TRYON_PROVIDER_URL not configured' });

    // Forward to your try-on provider
    const fd = new FormData();
    fd.append('photo', req.file.buffer, { filename: req.file.originalname, contentType: req.file.mimetype });
    fd.append('items', JSON.stringify(items));

    const r = await fetch(cfg.tryonUrl, {
      method: 'POST',
      headers: { 'Authorization': cfg.tryonKey ? `Bearer ${cfg.tryonKey}` : undefined },
      body: fd,
    });

    if (!r.ok) {
      const txt = await r.text();
      return res.status(502).json({ error: 'Try-on upstream failed', detail: txt.slice(0, 500) });
    }

    // Pass-through the image as binary if content-type is image/*
    const ct = r.headers.get('content-type') || '';
    res.setHeader('Content-Type', ct);
    if (ct.startsWith('image/')) {
      const buf = await r.arrayBuffer();
      return res.send(Buffer.from(buf));
    } else {
      const txt = await r.text();
      return res.send(txt);
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: String(err) });
  }
});

app.listen(cfg.port, () => {
  console.log(`DripLab proxy running on http://localhost:${cfg.port}`);
});
