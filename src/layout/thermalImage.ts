import type { LabelObject } from "../document/schema";

export type ThermalOptions = {
  imageMode?: LabelObject["imageMode"];
  brightness?: number;
  contrast?: number;
  blackLevel?: number;
  ditherDpi?: number;
  invert?: boolean;
  forPrint?: boolean;
  widthUm?: number;
  heightUm?: number;
};

const cache = new Map<string, string>();
const MAX_DIM = 2400;

function clamp(v: number) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function targetDotSize(um: number | undefined, dpi: number) {
  if (!um) return MAX_DIM;
  return Math.max(16, Math.min(MAX_DIM, Math.round((um / 25400) * dpi)));
}

export function thermalCacheKey(src: string, options: ThermalOptions) {
  const dpi = options.imageMode === "dither" || !options.imageMode ? (options.ditherDpi ?? 300) : 300;
  return `${options.imageMode ?? "dither"}|${options.brightness ?? 0}|${options.contrast ?? 0}|${options.blackLevel ?? 128}|${dpi}|${options.invert ? 1 : 0}|${options.forPrint ? 1 : 0}|${targetDotSize(options.widthUm, dpi)}x${targetDotSize(options.heightUm, dpi)}|${src.slice(0, 48)}:${src.length}`;
}

export function processThermalImage(src: string, options: ThermalOptions): Promise<string> {
  if (typeof document === "undefined" || typeof Image === "undefined") return Promise.resolve(src);
  const key = thermalCacheKey(src, options);
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);

  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const dpi = options.imageMode === "dither" || !options.imageMode ? (options.ditherDpi ?? 300) : 300;
        const maxW = targetDotSize(options.widthUm, dpi);
        const maxH = targetDotSize(options.heightUm, dpi);
        const scale = Math.min(maxW / (img.naturalWidth || 1), maxH / (img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) { resolve(src); return; }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        const mode = options.imageMode ?? "dither";
        const brightness = ((options.brightness ?? 0) / 100) * 128;
        const c = options.contrast ?? 0;
        const contrastFactor = (259 * (c * 2.55 + 255)) / (255 * (259 - c * 2.55));
        const threshold = options.blackLevel ?? 128;
        const invert = Boolean(options.invert);

        const lum = new Float32Array(w * h);
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          let gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          gray = contrastFactor * (gray - 128) + 128 + brightness;
          if (invert) gray = 255 - gray;
          gray = clamp(gray);
          // Compensate for physical thermal dot gain when printing so paper output matches screen preview.
          if (options.forPrint) {
            gray = Math.pow(gray / 255, 1 / 1.55) * 255;
          }
          lum[p] = clamp(gray);
        }

        if (mode === "dither") {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const idx = y * w + x;
              const oldVal = lum[idx];
              const newVal = oldVal < threshold ? 0 : 255;
              lum[idx] = newVal;
              const err = oldVal - newVal;
              if (x + 1 < w) lum[idx + 1] += err * (7 / 16);
              if (y + 1 < h) {
                if (x > 0) lum[idx + w - 1] += err * (3 / 16);
                lum[idx + w] += err * (5 / 16);
                if (x + 1 < w) lum[idx + w + 1] += err * (1 / 16);
              }
            }
          }
        } else if (mode === "threshold") {
          for (let p = 0; p < lum.length; p++) {
            lum[p] = lum[p] < threshold ? 0 : 255;
          }
        } else {
          // grayscale: shift midpoint using blackLevel
          const shift = 128 - threshold;
          for (let p = 0; p < lum.length; p++) {
            lum[p] = clamp(lum[p] + shift);
          }
        }

        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
          const v = lum[p];
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
          data[i + 3] = 255;
        }
        ctx.putImageData(imageData, 0, 0);
        const out = canvas.toDataURL("image/png");
        if (cache.size > 60) cache.clear();
        cache.set(key, out);
        resolve(out);
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}
