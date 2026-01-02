
import { GoogleGenAI } from "@google/genai";
import { get, set } from 'idb-keyval';
import { GenerationUsage } from './types';

const USAGE_KEY = 'curate_tours_gen_usage_v1';
const GEN_LIMIT = 20;
const WINDOW_MS = 60 * 60 * 1000; // 1 hour

export async function getGenerationUsage(): Promise<GenerationUsage> {
  const usage = await get(USAGE_KEY);
  const now = Date.now();
  if (!usage || (now - usage.windowStart) > WINDOW_MS) {
    const fresh = { count: 0, windowStart: now };
    await set(USAGE_KEY, fresh);
    return fresh;
  }
  return usage;
}

async function incrementUsage() {
  const usage = await getGenerationUsage();
  await set(USAGE_KEY, { ...usage, count: usage.count + 1 });
}

/**
 * Generates a high-quality abstract "draft" image locally using Canvas.
 * This saves API usage while maintaining the gallery aesthetic.
 */
export function generateLocalDraft(aspectRatio: number = 1): string {
  const canvas = document.createElement('canvas');
  const w = 800;
  const h = Math.round(w / aspectRatio);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  const themes = [
    ['#f3f4f6', '#e5e7eb'],
    ['#111827', '#1f2937'],
    ['#fff7ed', '#ffedd5'],
    ['#f0f9ff', '#e0f2fe']
  ];
  const theme = themes[Math.floor(Math.random() * themes.length)];
  ctx.fillStyle = theme[0];
  ctx.fillRect(0, 0, w, h);

  // Decorative shapes
  const shapes = 3 + Math.floor(Math.random() * 5);
  for (let i = 0; i < shapes; i++) {
    ctx.globalAlpha = 0.1 + Math.random() * 0.4;
    ctx.fillStyle = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#000000'][Math.floor(Math.random() * 6)];
    
    ctx.beginPath();
    const type = Math.random();
    if (type < 0.4) {
      // Circle
      ctx.arc(Math.random() * w, Math.random() * h, Math.random() * w * 0.4, 0, Math.PI * 2);
    } else if (type < 0.8) {
      // Rect
      ctx.rect(Math.random() * w, Math.random() * h, Math.random() * w * 0.5, Math.random() * h * 0.5);
    } else {
      // Triangle
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
    }
    ctx.fill();
  }

  // Texture/Noise
  ctx.globalAlpha = 0.05;
  for (let i = 0; i < 1000; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? '#fff' : '#000';
    ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1);
  }

  return canvas.toDataURL('image/jpeg', 0.8);
}

export async function generateDefaultArt(aspectRatio: "1:1" | "3:4" | "4:3" | "9:16" | "16:9" = "1:1", retryCount = 0): Promise<string> {
  const MAX_RETRIES = 2;
  const usage = await getGenerationUsage();
  if (usage.count >= GEN_LIMIT) {
    throw new Error("LIMIT_EXCEEDED");
  }

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [{ text: "High-end minimalist abstract painting, museum quality, professional lighting, fine art photography style, no text, no borders." }],
      },
      config: {
        imageConfig: { aspectRatio }
      }
    });

    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          await incrementUsage();
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
    }
    throw new Error("No image data");
  } catch (error: any) {
    const errorStr = JSON.stringify(error);
    if (errorStr.includes("429") && retryCount < MAX_RETRIES) {
      await new Promise(r => setTimeout(r, 2000));
      return generateDefaultArt(aspectRatio, retryCount + 1);
    }
    return generateLocalDraft();
  }
}
