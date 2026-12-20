import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client (API key stays strictly on server)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
]);

const EDITOR_TOOLS = [
  {
    type: 'function' as const,
    name: 'apply_caption_preset',
    description:
      'Change the active caption animation preset, accent hex color, and optional font size.',
    parameters: {
      type: 'object',
      properties: {
        preset: {
          type: 'string',
          enum: ['viral-pop', 'magazine-serif', 'minimal-clean', 'neon-glow', 'box-highlight'],
          description: 'Caption preset style ID.',
        },
        accentColor: {
          type: 'string',
          description: 'Hex color string such as #F59E0B, #22C55E, #38BDF8, or #F43F5E.',
        },
        fontSizePx: {
          type: 'number',
          description: 'Optional caption font size in pixels (20 to 72).',
        },
      },
      required: ['preset'],
    },
  },
  {
    type: 'function' as const,
    name: 'apply_jump_cut_zoom',
    description:
      'Enable or disable alternating jump-cut punch-in zoom across consecutive clips on mainTrack.',
    parameters: {
      type: 'object',
      properties: {
        enabled: {
          type: 'boolean',
          description: 'True to activate alternating zoom, false to reset all clips to 1.0x.',
        },
        zoomScale: {
          type: 'number',
          description: 'Punch-in scale factor (default 1.12, range 1.05 to 1.35).',
        },
      },
      required: ['enabled'],
    },
  },
  {
    type: 'function' as const,
    name: 'add_broll_slot',
    description: 'Insert a B-Roll keyword slot on brollTrack at the given timeline time range.',
    parameters: {
      type: 'object',
      properties: {
        startSec: { type: 'number', description: 'Start time in seconds (>= 0).' },
        endSec: { type: 'number', description: 'End time in seconds (> startSec).' },
        keyword: { type: 'string', description: 'Short descriptive B-Roll keyword/topic.' },
      },
      required: ['startSec', 'endSec', 'keyword'],
    },
  },
  {
    type: 'function' as const,
    name: 'add_motion_overlay',
    description: 'Add an animated motion graphics overlay component to motionTrack.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['notification-banner', 'typing-text', 'keyword-callout', 'lower-third'],
          description: 'Type of motion graphic component.',
        },
        startSec: { type: 'number', description: 'Start time in seconds (>= 0).' },
        endSec: { type: 'number', description: 'End time in seconds (> startSec).' },
        title: { type: 'string', description: 'Main heading or keyword text.' },
        subtitle: { type: 'string', description: 'Optional secondary text or description.' },
        position: {
          type: 'string',
          enum: ['top', 'center', 'bottom'],
          description: 'Optional vertical position.',
        },
        accentColor: {
          type: 'string',
          description: 'Optional hex accent color.',
        },
      },
      required: ['type', 'startSec', 'endSec', 'title'],
    },
  },
  {
    type: 'function' as const,
    name: 'auto_generate_sfx',
    description:
      'Automatically place synthesized whoosh and pop SFX events synchronized to B-Roll, zoom transitions, and motion overlays.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function' as const,
    name: 'update_item_timing',
    description: 'Update startSec and endSec of an existing item on a track.',
    parameters: {
      type: 'object',
      properties: {
        track: {
          type: 'string',
          enum: ['main', 'broll', 'motion', 'caption', 'sfx'],
        },
        itemId: { type: 'string', description: 'Exact item ID from the project summary.' },
        startSec: { type: 'number' },
        endSec: { type: 'number' },
      },
      required: ['track', 'itemId', 'startSec', 'endSec'],
    },
  },
  {
    type: 'function' as const,
    name: 'delete_item',
    description: 'Delete an existing item from the specified timeline track by ID.',
    parameters: {
      type: 'object',
      properties: {
        track: {
          type: 'string',
          enum: ['main', 'broll', 'motion', 'caption', 'sfx'],
        },
        itemId: { type: 'string', description: 'Exact item ID from the project summary.' },
      },
      required: ['track', 'itemId'],
    },
  },
];

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(raw)) {
    return {
      status: 403,
      message: 'API key Gemini belum valid. Silakan periksa Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return {
      status: 429,
      message: 'Kuota API Gemini sedang habis. Coba lagi sebentar atau periksa tier di Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: 'Permintaan ke AI gagal diproses. Coba ulangi beberapa saat lagi.',
  };
}

function buildSystemInstruction(projectSummary: unknown): string {
  return [
    'Kamu adalah asisten editor video untuk SpeedCut AI. Jawab ringkas dan santai dalam Bahasa Indonesia.',
    'Tugasmu: ubah timeline proyek video pengguna dengan memanggil tools yang tersedia sesuai permintaan mereka.',
    'Kamu boleh memanggil beberapa tools sekaligus dalam satu giliran (misal gaya Viral + Jump-Cut + Auto-SFX).',
    'Aturan penting:',
    '- Gunakan exact item ID dari ringkasan proyek saat memanggil update_item_timing atau delete_item.',
    '- Pastikan startSec >= 0 dan endSec > startSec dan tetap masuk akal dengan totalDurationSec proyek.',
    '- Untuk saran B-Roll dari transkrip, lihat captions.segments lalu panggil add_broll_slot dengan keyword singkat & relevan.',
    '- Jangan mengarang fitur di luar tools yang tersedia.',
    '',
    'Ringkasan project.json saat ini:',
    JSON.stringify(projectSummary ?? {}),
  ].join('\n');
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY belum tersedia di server. Silakan cek Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        message?: unknown;
        projectSummary?: unknown;
        history?: unknown;
      };

      const message = typeof body?.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 2000) {
        res.status(400).json({ error: 'Pesan harus berisi 1–2000 karakter.' });
        return;
      }

      // Build lightweight prior dialogue context text safely
      const historyLines: string[] = [];
      if (Array.isArray(body?.history)) {
        for (const entry of body.history.slice(-8)) {
          if (
            entry &&
            typeof entry === 'object' &&
            'role' in entry &&
            'text' in entry &&
            typeof (entry as { text: unknown }).text === 'string'
          ) {
            const role = (entry as { role: unknown }).role === 'user' ? 'User' : 'Assistant';
            const text = (entry as { text: string }).text.slice(0, 400);
            historyLines.push(`${role}: ${text}`);
          }
        }
      }

      const promptInput =
        historyLines.length > 0
          ? `Riwayat singkat sebelumnya:\n${historyLines.join('\n')}\n\nPermintaan baru pengguna:\n${message}`
          : message;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: promptInput,
        system_instruction: buildSystemInstruction(body?.projectSummary),
        tools: EDITOR_TOOLS,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const toolCalls = (interaction.steps ?? [])
        .filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> =>
            step.type === 'function_call',
        )
        .map((call) => ({
          id: call.id,
          name: call.name,
          arguments: call.arguments ?? {},
        }));

      const replyText = interaction.output_text?.trim() ?? '';

      res.json({
        replyText,
        toolCalls,
      });
    } catch (err) {
      console.error('Error in /api/ai/chat:', err);
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY belum tersedia di server. Silakan cek Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        audioBase64?: unknown;
        mimeType?: unknown;
        durationSec?: unknown;
      };

      const audioBase64 =
        typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      const rawMime =
        typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/wav';
      const durationSec =
        typeof body?.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0
          ? body.durationSec
          : undefined;

      if (!audioBase64 || audioBase64.length < 100) {
        res.status(400).json({ error: 'Data audio tidak valid atau kosong.' });
        return;
      }
      if (!ALLOWED_AUDIO_MIMES.has(rawMime)) {
        res.status(400).json({ error: 'Format audio tidak didukung untuk transkrip.' });
        return;
      }

      const mimeType = rawMime === 'audio/wave' || rawMime === 'audio/x-wav' ? 'audio/wav' : rawMime;
      const durationHint = durationSec
        ? `Total durasi audio adalah sekitar ${durationSec.toFixed(2)} detik.`
        : '';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'audio',
            mime_type: mimeType,
            data: audioBase64,
          },
          {
            type: 'text',
            text: [
              'Transkripsikan ucapan dalam audio ini secara akurat dalam bahasa aslinya (umumnya Bahasa Indonesia atau Inggris).',
              'Pecah menjadi segmen caption pendek yang enak dibaca di layar video (maksimal sekitar 4-7 kata per segmen).',
              durationHint,
              'Pastikan setiap segmen memiliki startSec dan endSec yang akurat berurutan dalam detik.',
            ]
              .filter(Boolean)
              .join(' '),
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string', description: 'Short caption line text.' },
                startSec: { type: 'number', description: 'Segment start timestamp in seconds.' },
                endSec: { type: 'number', description: 'Segment end timestamp in seconds.' },
              },
              required: ['text', 'startSec', 'endSec'],
            },
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawJson = interaction.output_text?.trim() || '[]';
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        res.status(502).json({ error: 'Hasil transkrip AI tidak berbentuk JSON valid.' });
        return;
      }

      if (!Array.isArray(parsed)) {
        res.json({ segments: [] });
        return;
      }

      const segments = parsed
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const text = typeof (item as { text?: unknown }).text === 'string'
            ? (item as { text: string }).text.trim()
            : '';
          const start = Number((item as { startSec?: unknown }).startSec);
          const end = Number((item as { endSec?: unknown }).endSec);
          if (!text || !Number.isFinite(start) || !Number.isFinite(end)) return null;
          const safeStart = Math.max(0, start);
          const safeEnd = Math.max(safeStart + 0.25, end);
          return {
            text,
            startSec: Math.round(safeStart * 100) / 100,
            endSec: durationSec
              ? Math.round(Math.min(durationSec, safeEnd) * 100) / 100
              : Math.round(safeEnd * 100) / 100,
          };
        })
        .filter((s): s is { text: string; startSec: number; endSec: number } => Boolean(s))
        .filter((s) => s.endSec > s.startSec);

      res.json({ segments });
    } catch (err) {
      console.error('Error in /api/ai/transcribe:', err);
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeedCut AI server running on http://localhost:${PORT}`);
  });
}

void createApp();
