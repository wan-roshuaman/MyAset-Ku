import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY || '';
const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // API Endpoint for AI Receipt OCR & Parsing (must be before vite.middlewares)
  app.post('/api/receipts/parse', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: 'Image data is required' });
      }

      const prompt = `Anda adalah AI OCR dan Pengekstrak Resit Profesional untuk pasaran Malaysia (Bahasa Melayu / Bahasa Inggeris).
Analisis imej resit ini dan ekstrak maklumat berikut dalam format JSON yang sah:
- storeName (string): Nama kedai atau pembekal
- receiptNumber (string atau null): Nombor resit jika ada
- purchaseDate (string, format YYYY-MM-DD): Tarikh pembelian. Jika tiada, guna tarikh hari ini.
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

Pastikan output adalah JSON murni tanpa markdown backticks tambahan jika boleh, dengan struktur:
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

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: { parts: [imagePart, { text: prompt }] },
        config: {
          responseMimeType: 'application/json',
        },
      });

      const textResult = response.text || '{}';
      const cleaned = textResult.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
      const parsedData = JSON.parse(cleaned);

      return res.json(parsedData);
    } catch (err) {
      console.error('Receipt parse error:', err);
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses resit dengan AI.' });
    }
  });

  // Fallback for any other /api/* requests so they never return HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API endpoint ${req.method} ${req.originalUrl} not found` });
  });

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer();
