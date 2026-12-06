import bwipjs from "bwip-js/browser";

import { cornerRadius } from "./mediaGeometry";
import { processThermalImage } from "./thermalImage";
import type { DymoDocument, LabelObject } from "../document/schema";

export type RecordData = Record<string, string>;
export type SceneObject = LabelObject & { lines: string[]; image?: string; issue?: string };
export function resolveScene(doc: DymoDocument, record: RecordData = {}, index = 0, clock = new Date()): SceneObject[] {
  return doc.objects.map(object => {
    let issue: string | undefined;
    let value = object.value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, field: string) => {
      if (Object.hasOwn(record, field)) return record[field];
      issue = `Campo assente: ${field}`;
      return `{{${field}}}`;
    });
    let image = object.assetId ? doc.assets[object.assetId] : undefined;
    if (object.kind === "counter") {
      const start = Number(value);
      if (!Number.isSafeInteger(start)) issue = "Il contatore richiede un numero intero.";
      else value = String(start + index);
    }
    if (object.kind === "dateTime") {
      value = new Intl.DateTimeFormat("it-IT", { dateStyle: "short", ...(value === "time" ? { timeStyle: "short" } : {}) }).format(clock);
    }
    if (object.kind === "qr" || object.kind === "barcode") {
      try {
        const canvas = document.createElement("canvas");
        bwipjs.toCanvas(canvas, {
          bcid: object.kind === "qr" ? "qrcode" : (object.barcodeType ?? "code128"),
          text: value, scale: 4, padding: object.kind === "qr" || object.barcodeType === "datamatrix" ? 4 : 10,
          backgroundcolor: "FFFFFF",
        });
        image = canvas.toDataURL("image/png");
      } catch {
        issue = "Contenuto del codice non valido.";
      }
    }
    return { ...object, lines: value.split("\n"), image, issue };
  });
}
export const pt = (um: number) => um * 72 / 25400;
export const rowWidth = (media: DymoDocument["media"]) => media.widthUm * media.columns + media.columnGapUm * (media.columns - 1);

export async function exportPdf(doc: DymoDocument, rows: (SceneObject[] | null)[][], offset?: { xUm: number; yUm: number }) {
  const { StandardFonts, PDFDocument, pushGraphicsState, popGraphicsState, translate, rotateDegrees, clip, endPath, rectangle, drawEllipsePath, moveTo, lineTo, appendBezierCurve, closePath, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const fontCache = new Map<string, Awaited<ReturnType<typeof pdf.embedFont>>>();
  async function getFont(family: LabelObject["fontFamily"], weight: LabelObject["fontWeight"], style: LabelObject["fontStyle"]) {
    const bold = weight === "bold";
    const italic = style === "italic";
    const key = `${family ?? "sans"}-${bold ? "b" : "n"}-${italic ? "i" : "n"}`;
    let embedded = fontCache.get(key);
    if (!embedded) {
      const name = family === "serif"
        ? (bold && italic ? StandardFonts.TimesRomanBoldItalic : bold ? StandardFonts.TimesRomanBold : italic ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman)
        : family === "mono"
          ? (bold && italic ? StandardFonts.CourierBoldOblique : bold ? StandardFonts.CourierBold : italic ? StandardFonts.CourierOblique : StandardFonts.Courier)
          : (bold && italic ? StandardFonts.HelveticaBoldOblique : bold ? StandardFonts.HelveticaBold : italic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica);
      embedded = await pdf.embedFont(name);
      fontCache.set(key, embedded);
    }
    return embedded;
  }
  const mediaW = pt(doc.media.widthUm);
  const mediaH = pt(doc.media.heightUm);
  const r = pt(cornerRadius(doc.media));
  const k = r * 0.5522847498307936;
  function clippingPath(origin: number) {
    if (doc.media.shape === "ellipse") {
      return drawEllipsePath({ x: origin + mediaW / 2, y: mediaH / 2, xScale: mediaW / 2, yScale: mediaH / 2 });
    }
    if (!r) return [rectangle(origin, 0, mediaW, mediaH)];
    const end = origin + mediaW;
    return [
      moveTo(origin + r, 0), lineTo(end - r, 0),
      appendBezierCurve(end - r + k, 0, end, r - k, end, r),
      lineTo(end, mediaH - r), appendBezierCurve(end, mediaH - r + k, end - r + k, mediaH, end - r, mediaH),
      lineTo(origin + r, mediaH), appendBezierCurve(origin + r - k, mediaH, origin, mediaH - r + k, origin, mediaH - r),
      lineTo(origin, r), appendBezierCurve(origin, r - k, origin + r - k, 0, origin + r, 0), closePath(),
    ];
  }
  const offX = pt(offset?.xUm ?? 0);
  const offY = pt(offset?.yUm ?? 0);
  const images = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();
  for (const row of rows) {
    const page = pdf.addPage([pt(rowWidth(doc.media)), pt(doc.media.heightUm)]);
    for (const [column, scene] of row.entries()) {
      for (const object of scene ?? []) {
        if (object.issue) throw new Error(object.issue);
        const origin = pt(column * (doc.media.widthUm + doc.media.columnGapUm));
        // Layout uses a top-left origin. Turn each cell onto the stock in feed orientation.
        const position = doc.orientation === "rotated"
          ? [translate(origin, 0), rotateDegrees(90), translate(pt(object.xUm), -pt(object.yUm))]
          : [translate(origin + pt(object.xUm), mediaH - pt(object.yUm))];
        const w = pt(object.widthUm);
        const h = pt(object.heightUm);
        page.pushOperators(pushGraphicsState(), translate(offX, -offY), ...clippingPath(origin), clip(), endPath(), ...position, rotateDegrees(-object.rotationDeg));
        if (object.image) {
          const source = object.kind === "image" ? await processThermalImage(object.image, { ...object, forPrint: true }) : object.image;
          let image = images.get(source);
          if (!image) {
            image = await (source.startsWith("data:image/jpeg") ? pdf.embedJpg(source) : pdf.embedPng(source));
            images.set(source, image);
          }
          const dimensions = object.kind === "barcode" ? { width: w, height: h } : image.scaleToFit(w, h);
          page.drawImage(image, { x: (w - dimensions.width) / 2, y: -(h + dimensions.height) / 2, ...dimensions });
        } else if (object.kind === "shape") {
          if (object.shape === "ellipse") page.drawEllipse({ x: w / 2, y: -h / 2, xScale: w / 2, yScale: h / 2, borderWidth: pt(180), borderColor: rgb(0,0,0) });
          else {
            page.drawRectangle({ x: 0, y: -h, width: w, height: h, borderWidth: pt(180), borderColor: rgb(0,0,0) });
          }
        } else if (object.kind === "line") {
          page.drawLine({ start: { x: 0, y: 0 }, end: { x: w, y: -h }, thickness: pt(180) });
        } else {
          const font = await getFont(object.fontFamily, object.fontWeight, object.fontStyle);
          const fontSize = pt(object.fontUm);
          for (const [index, line] of object.lines.entries()) {
            try {
              const textWidth = font.widthOfTextAtSize(line, fontSize);
              const x = object.textAlign === "center" ? (w - textWidth) / 2 : object.textAlign === "right" ? w - textWidth : 0;
              page.drawText(line, { x, y: -pt(object.fontUm * (1 + index * 1.2)), size: fontSize, font });
            }
            catch { throw new Error("Un carattere del testo non è disponibile nel font PDF."); }
          }
        }
        page.pushOperators(popGraphicsState());
      }
    }
  }
  return pdf.save();
}
