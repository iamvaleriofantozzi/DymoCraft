import { expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { newDocument } from "../document/schema";
import { exportPdf } from "./resolveScene";
import { buildPrintRun } from "../print/buildPrintRun";

it("exports 25 mm without changing physical units", async () => {
  const doc = newDocument();
  const pdf = await PDFDocument.load(await exportPdf(doc, buildPrintRun(doc, [], 1)));
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(70.866, 3);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(70.866, 3);
});
it("imposes rows with empty last cell and a one-row proof", () => {
  const doc = newDocument();
  doc.media.columns = 2;
  const records = Array.from({ length: 5 }, (_, id) => ({ id: String(id) }));
  const rows = buildPrintRun(doc, records, 1);
  expect(rows).toHaveLength(3);
  expect(rows[2][1]).toBeNull();
  expect(buildPrintRun(doc, records, 1, true)).toHaveLength(1);
});

it("chooses corner geometry for each format and handles small custom media", async () => {
  const { cornerRadius } = await import("./mediaGeometry");
  const { media } = newDocument();
  expect(cornerRadius(media)).toBe(2000);
  expect(cornerRadius({ ...media, id: "30333" })).toBe(1000);
  expect(cornerRadius({ ...media, id: "custom", widthUm: 3000 })).toBe(240);
  expect(cornerRadius({ ...media, shape: "ellipse" })).toBe(0);
});

it("keeps the physical two-up PDF sheet while rotating each design cell", async () => {
  const { designMedia } = await import("./mediaGeometry");
  const { decodeDocument, encodeDocument } = await import("../document/codec");
  const doc = newDocument();
  doc.media = { ...doc.media, id: "S0722530", widthUm: 13000, heightUm: 25000, columns: 2 };
  doc.orientation = "rotated";
  doc.objects.push({ id: "test", kind: "text", xUm: 2000, yUm: 3000, widthUm: 9000, heightUm: 5000,
    rotationDeg: 0, locked: false, value: "A", fontUm: 2000 });
  const loaded = decodeDocument(encodeDocument(doc));
  expect(designMedia(loaded)).toMatchObject({ widthUm: 25000, heightUm: 13000 });
  const pdf = await PDFDocument.load(await exportPdf(loaded, buildPrintRun(loaded, [{}, {}], 1)));
  expect(pdf.getPages()).toHaveLength(1);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(26 * 72 / 25.4, 3);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(25 * 72 / 25.4, 3);
});

it("imposes each explicitly positioned object in its own column for every copy", () => {
  const doc = newDocument();
  doc.media.columns = 2;
  const left = { id: "left", kind: "text" as const, xUm: 2000, yUm: 3000, widthUm: 9000, heightUm: 5000,
    rotationDeg: 0, locked: false, value: "A", fontUm: 2000 };
  doc.objects.push(left, { ...left, id: "right", column: 1 });
  const rows = buildPrintRun(doc, [], 2);
  expect(rows.map(row => row.map(cell => cell?.map(object => object.id)))).toEqual([
    [["left"], ["right"]], [["left"], ["right"]],
  ]);
});
