import { DOMParser, type Element } from "@xmldom/xmldom";
import { documentSchema, newDocument, type DymoDocument, type LabelObject } from "../document/schema";

function child(parent: Element, name: string) {
  return Array.from(parent.childNodes).find(node => node.nodeType === 1 && (node as Element).localName === name) as Element | undefined;
}

function contents(parent: Element | undefined, name: string) {
  return parent ? child(parent, name)?.textContent?.trim() ?? "" : "";
}

export interface ImportResult { document: DymoDocument; warnings: string[] }

export function importDymoDocument(bytes: Uint8Array): ImportResult {
  const unsupported = () => Object.assign(new Error("Struttura del documento DYMO non riconosciuta."), { code: "UNSUPPORTED_DYMO_FORMAT" });
  if (bytes.length > 10 * 1024 * 1024) throw unsupported();
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw unsupported();
  const parsed = new DOMParser({ onError(level) { if (level !== "warning") throw unsupported(); } }).parseFromString(xml, "text/xml");
  const root = parsed.documentElement;
  if (!root || !["DieCutLabel", "ContinuousLabel"].includes(root.localName ?? "")) throw unsupported();
  const paper = contents(root, "PaperName") || contents(root, "Id");
  const doc = newDocument();
  const warnings: string[] = [];
  doc.name = "Importazione DYMO";
  const paperSize = (paper.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*mm/i)?.slice(1) ?? []).map(Number);
  const known: Record<string, [number, number]> = { "30252 Address": [89,28], "30333 2-up": [13,26], "30332 Square": [25,25] };
  const geometry = paperSize.length === 2 ? paperSize : known[paper];
  if (geometry) {
    doc.media = { ...doc.media, id: "custom", widthUm: Math.round(geometry[0] * 1000), heightUm: Math.round(geometry[1] * 1000) };
    if (paper === "30333 2-up") doc.media.columns = 2;
  } else warnings.push(`Supporto da impostare: ${paper || "codice assente"}.`);
  const twips = (value: string | null | undefined, fallback: number) => value && Number.isFinite(Number(value)) ? Math.round(Number(value) * 25400 / 1440) : fallback;
  for (const element of Array.from(root.getElementsByTagName("ObjectInfo"))) {
    const object = Array.from(element.childNodes).find(node => node.nodeType === 1 && (node as Element) .localName?.endsWith("Object")) as Element | undefined;
    if (!object) continue;
    const source = contents(object, "Name") || String(doc.objects.length + 1);
    const kind = ({ TextObject: "text", AddressObject: "address", BarcodeObject: "barcode", ShapeObject: "shape" } as const)[object.localName as "TextObject" | "AddressObject" | "BarcodeObject" | "ShapeObject"];
    if (!kind) {
      warnings.push(`${source} (${object.localName}): oggetto da ricreare.`);
      continue;
    }
    const bounds = child(element, "Bounds");
    const font = object.getElementsByTagName("Font")[0];
    const fontSize = Number(font?.getAttribute("Size"));
    const pieces = Array.from(object.getElementsByTagName("String")).map(piece => piece.textContent ?? "");
    const value = pieces.length ? pieces.join("") : contents(object, "Text") || contents(object, "Data");
    const rotation = Number(contents(object, "Rotation").match(/-?\d+(\.\d+)?/)?.[0] ?? 0);
    const item: LabelObject = { id: crypto.randomUUID(), kind, value, rotationDeg: rotation, locked: false,
      xUm: twips(bounds?.getAttribute("X"), 0), yUm: twips(bounds?.getAttribute("Y"), 0),
      widthUm: Math.max(100, twips(bounds?.getAttribute("Width"), 10000)),
      heightUm: Math.max(100, twips(bounds?.getAttribute("Height"), 5000)),
      fontUm: fontSize > 0 ? Math.round(fontSize * 25400 / 72) : 3000,
      shape: kind === "shape" ? (contents(object, "ShapeType").toLowerCase().includes("ellip") ? "ellipse" : "rectangle") : undefined };
    if (font || kind === "barcode" || kind === "shape") warnings.push(`${source}: verifica font, stile o simbologia dopo l’importazione.`);
    doc.objects.push(item);
  }
  return { document: documentSchema.parse(doc), warnings };
}
