import { expect, it } from "vitest";
import { importRecords } from "./importRecords";

it("keeps literal values including leading zeros and quoted separators", () => {
  expect(importRecords('SKU,Nome\n0123,"Rossi, Anna"')).toEqual([{ SKU: "0123", Nome: "Rossi, Anna" }]);
  expect(importRecords('SKU\tNome\n0123\tAnna')).toEqual([{ SKU: "0123", Nome: "Anna" }]);
});
it("rejects duplicate headers and short rows", () => {
  expect(() => importRecords("Nome,Nome\nA,B")).toThrow();
  expect(() => importRecords("Nome,Codice\nA")).toThrow();
});
