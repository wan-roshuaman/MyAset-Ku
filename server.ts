import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || '';
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateReceiptAnalysisWithRetry(
  aiClient: GoogleGenAI,
  imagePart: { inlineData: { mimeType: string; data: string } },
  prompt: string
) {
  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let lastError: unknown;

  for (const model of modelsToTry) {
    let delay = 1200;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await aiClient.models.generateContent({
          model,
          contents: { parts: [imagePart, { text: prompt }] },
          config: {
            responseMimeType: 'application/json',
          },
        });
      } catch (err: unknown) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
        const isTransient =
          status === 503 ||
          status === 429 ||
          msg.includes('503') ||
          msg.includes('high demand') ||
          msg.includes('UNAVAILABLE');

        if (isTransient && attempt < 2) {
          console.warn(`Gemini ${model} transient error (${status ?? 'unknown'}). Retrying in ${delay}ms...`);
          await new Promise((resolve) => setTimeout(resolve, delay));
          delay *= 2;
          continue;
        }
        // Try next fallback model on 503/404/transient
        break;
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Ensure JSON body parser errors for /api/* return JSON instead of HTML
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && req.path.startsWith('/api/')) {
      const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode ?? 400;
      const msg = err instanceof Error ? err.message : 'Permintaan JSON tidak sah.';
      return res.status(status).json({
        error: status === 413
          ? 'Saiz gambar atau fail resit terlalu besar untuk diproses. Sila kecilkan saiz fail atau guna kamera terus.'
          : `Ralat permintaan pelayan: ${msg}`,
      });
    }
    return next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // API Endpoint for AI Receipt OCR & Parsing (must be before vite.middlewares / static)
  app.post('/api/receipts/parse', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || '';
      if (!apiKey) {
        return res.status(500).json({
          error: 'Kunci API Gemini pelayan belum ditetapkan. Sila semak Settings > Secrets.',
        });
      }

      const { imageBase64, mimeType } = req.body || {};
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Data imej atau fail resit diperlukan.' });
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const prompt = `Anda adalah AI OCR dan Pengekstrak Resit Profesional untuk pasaran Malaysia (Bahasa Melayu / Bahasa Inggeris).
Analisis imej atau dokumen resit ini dan ekstrak maklumat berikut dalam format JSON yang sah:
- storeName (string): Nama kedai atau pembekal
- receiptNumber (string atau null): Nombor resit jika ada
- purchaseDate (string, format YYYY-MM-DD): Tarikh pembelian. Jika tiada tarikh pada resit, guna tarikh hari ini (${todayIso}).
- subtotal (number): Subjumlah sebelum cukai/diskaun
- tax (number): Cukai (SST/Service Tax/Government Tax) jika ada, jika tiada 0
- discount (number): Diskaun jika ada, jika tiada 0
- grandTotal (number): Jumlah keseluruhan resit
- items (array of objects):
  - name (string): Nama barang asal dari resit
  - quantity (number): Kuantiti (default 1)
  - unitPrice (number): Harga seunit
  - totalPrice (number): Jumlah harga untuk item (quantity * unitPrice)
  - category (string): Pilih SATU daripada kategori rasmi berikut sahaja:
    "Alatan Elektrik", "Alatan Elektronik", "Alat Ganti Kereta", "Alat Ganti Motosikal", "Sayur-sayuran", "Buah-buahan", "Barangan Dapur", "Alatan Mandian", "Barang Keperluan Rumah", "LPG / Tong Gas", "Perabot", "Peralatan Kebersihan", "Penyelenggaraan dan Servis", "Lain-lain"
  - subcategory (string): Subkategori yang sesuai
  - confidence (number antara 0 hingga 1): Tahap keyakinan AI

Pastikan output adalah JSON murni tanpa markdown backticks tambahan dengan struktur:
{
  "storeName": "...",
  "receiptNumber": "...",
  "purchaseDate": "YYYY-MM-DD",
  "subtotal": 0,
  "tax": 0,
  "discount": 0,
  "grandTotal": 0,
  "items": [
    {
      "name": "...",
      "quantity": 1,
      "unitPrice": 0,
      "totalPrice": 0,
      "category": "...",
      "subcategory": "...",
      "confidence": 0.95
    }
  ]
}`;

      const imagePart = {
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: imageBase64,
        },
      };

      const ai = getAiClient();
      const response = await generateReceiptAnalysisWithRetry(ai, imagePart, prompt);

      const textResult = response?.text || '{}';
      const cleaned = textResult.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();
      const parsedData = JSON.parse(cleaned || '{}');

      return res.json(parsedData);
    } catch (err: unknown) {
      console.error('Receipt parse error:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
      const is503 =
        status === 503 ||
        errMsg.includes('503') ||
        errMsg.includes('high demand') ||
        errMsg.includes('UNAVAILABLE');
      const isAuthErr = status === 400 || status === 403 || errMsg.includes('API_KEY_INVALID') || errMsg.includes('PERMISSION_DENIED');
      const isQuotaErr = status === 429 || errMsg.includes('RESOURCE_EXHAUSTED');

      if (is503) {
        return res.status(503).json({
          error: 'Model AI sedang mengalami trafik tinggi (Ralat 503). Sila cuba sebentar lagi atau gunakan borang manual yang telah dibuka.',
        });
      }
      if (isAuthErr) {
        return res.status(403).json({
          error: 'Kunci API Gemini pelayan tidak sah atau tiada kebenaran. Sila semak Settings > Secrets.',
        });
      }
      if (isQuotaErr) {
        return res.status(429).json({
          error: 'Had kuota AI telah dicapai sementara waktu. Sila cuba sebentar lagi atau isi borang manual.',
        });
      }

      return res.status(500).json({
        error: errMsg || 'Gagal memproses resit dengan AI.',
      });
    }
  });

  // Fallback for any other /api/* requests so they never return HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API endpoint ${req.method} ${req.originalUrl} not found` });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProdEnv =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE) ||
    process.env.npm_lifecycle_event === 'start';
  const useProdStatic = isProdEnv && fs.existsSync(distIndex);

  if (useProdStatic) {
    app.use(express.static(distDir));
    const htmlContent = fs.readFileSync(distIndex, 'utf8');
    const prefixMatch = htmlContent.match(/src="(\/[^"]+)\/assets\//);
    if (prefixMatch && prefixMatch[1]) {
      app.use(prefixMatch[1], express.static(distDir));
    }
    app.get('*', (req, res) => {
      if (req.path.includes('/assets/') || /\.(js|css|map|png|jpg|jpeg|svg|ico|woff2?)$/i.test(req.path)) {
        return res.status(404).send('Not found');
      }
      return res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on port ${port} (${useProdStatic ? 'production' : 'development'})`);
  });
}

startServer();
