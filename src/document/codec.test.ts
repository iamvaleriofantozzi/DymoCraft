import { describe, expect, it } from "vitest";
import { decodeDocument, encodeDocument } from "./codec";
import { newDocument, type LabelObject } from "./schema";

describe("document codec", () => {
  const doc = newDocument();
  const object: LabelObject = { id: "fixture", kind: "text", xUm: 0, yUm: 0, widthUm: 1000, heightUm: 1000, rotationDeg: 0, locked: false, value: "Hello", fontUm: 1000 };
  it("round-trips geometric data", () => expect(decodeDocument(encodeDocument({ ...doc, objects: [object] }))).toEqual({ ...doc, objects: [object] }));
  it("distinguishes a future version", () => expect(() => decodeDocument(JSON.stringify({ ...doc, schemaVersion: 2 }))).toThrow(expect.objectContaining({ code: "UNSUPPORTED_DOCUMENT_VERSION" })));
  it("rejects a truncated document", () => expect(() => decodeDocument("{")).toThrow(expect.objectContaining({ code: "INVALID_DOCUMENT" })));
  it("rejects a zero dimension", () => expect(() => encodeDocument({ ...doc, media: { ...doc.media, widthUm: 0 } })).toThrow());
  it("rejects duplicate IDs", () => expect(() => encodeDocument({ ...doc, objects: [object, object] })).toThrow());
  it("rejects missing resources", () => expect(() => encodeDocument({ ...doc, objects: [{ ...object, kind: "image", assetId: "missing" }] })).toThrow());
});
