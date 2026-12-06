import { expect, it } from "vitest";
import legacy from "../../fixtures/import/address.label?raw";
import twoUp from "../../fixtures/import/two-up.dymo?raw";
import { importDymoDocument } from "./dymo";

const bytes = (source: string) => new TextEncoder().encode(source);

it("preserves text and geometry from a legacy address", () => {
  const result = importDymoDocument(bytes(legacy));
  expect(result.document.objects[0].value).toBe("Anna Rossi\nVia Roma 1");
  expect(result.document.media.widthUm).toBe(89000);
  expect(result.warnings).not.toHaveLength(0);
});
it("imports two named objects and rejects a DTD", () => {
  expect(importDymoDocument(bytes(twoUp)).document.objects.map(x => x.value)).toEqual(["L1", "L2"]);
  expect(() => importDymoDocument(bytes('<!DOCTYPE label SYSTEM "file:///test"><DieCutLabel />'))).toThrow();
});
