import { z } from "zod";

const size = z.number().int().positive().max(1_000_000);
const offset = z.number().int().min(-1_000_000).max(1_000_000);
export const kinds = ["text", "address", "shape", "line", "barcode", "qr", "counter", "dateTime", "image"] as const;
export const barcodeTypes = ["code128", "code39", "ean13", "upca", "datamatrix"] as const;
export const fontFamilies = ["sans", "serif", "mono"] as const;
export const textAligns = ["left", "center", "right"] as const;
export const imageModes = ["dither", "threshold", "grayscale"] as const;
const objectSchema = z.object({
  id: z.string().min(1), kind: z.enum(kinds), xUm: offset, yUm: offset,
  column: z.number().int().min(0).max(7).optional(),
  widthUm: size, heightUm: size, rotationDeg: z.number(), locked: z.boolean(),
  value: z.string().max(8000), fontUm: size, assetId: z.string().optional(),
  shape: z.enum(["rectangle", "ellipse"]).optional(),
  fontFamily: z.enum(fontFamilies).optional(),
  fontWeight: z.enum(["normal", "bold"]).optional(),
  fontStyle: z.enum(["normal", "italic"]).optional(),
  textAlign: z.enum(textAligns).optional(),
  barcodeType: z.enum(barcodeTypes).optional(),
  imageMode: z.enum(imageModes).optional(),
  brightness: z.number().int().min(-100).max(100).optional(),
  contrast: z.number().int().min(-100).max(100).optional(),
  blackLevel: z.number().int().min(0).max(255).optional(),
  ditherDpi: z.number().int().min(75).max(600).optional(),
  invert: z.boolean().optional(),
});
export const documentSchema = z.object({
  schemaVersion: z.literal(1), id: z.string().min(1), name: z.string().min(1).max(200),
  orientation: z.enum(["native", "rotated"]).optional(),
  media: z.object({
    id: z.string().min(1), widthUm: size, heightUm: size,
    columns: z.number().int().min(1).max(8), columnGapUm: offset.nonnegative(),
    rowGapUm: offset.nonnegative(), shape: z.enum(["rectangle", "ellipse"]),
  }),
  objects: z.array(objectSchema).max(500),
  assets: z.record(z.string(), z.string().regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)),
  bindings: z.array(z.string()),
  records: z.array(z.record(z.string(), z.string())).max(2000).optional(),
}).superRefine(({ objects, assets }, context) => {
  const seen = new Set<string>();
  for (const [index, object] of objects.entries()) {
    if (seen.has(object.id)) context.addIssue({ code: "custom", path: ["objects", index, "id"], message: "ID duplicato" });
    if ((object.assetId || object.kind === "image") && !Object.hasOwn(assets, object.assetId ?? "")) {
      context.addIssue({ code: "custom", path: ["objects", index, "assetId"], message: "Risorsa mancante" });
    }
    seen.add(object.id);
  }
});
export type DymoDocument = z.infer<typeof documentSchema>;
export type LabelObject = z.infer<typeof objectSchema>;
export const square = { id: "S0929120", widthUm: 25000, heightUm: 25000, columns: 1, columnGapUm: 0, rowGapUm: 0, shape: "rectangle" } as const;
export function newDocument(): DymoDocument {
  return { schemaVersion: 1, id: crypto.randomUUID(), name: "Senza titolo", media: { ...square }, objects: [], assets: {}, bindings: [] };
}
