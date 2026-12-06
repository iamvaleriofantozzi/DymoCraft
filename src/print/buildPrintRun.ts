import type { DymoDocument } from "../document/schema";
import { resolveScene, type SceneObject, type RecordData } from "../layout/resolveScene";

export function layoutCell(doc: DymoDocument, scene: SceneObject[], column: number, repeatTemplate = false) {
  return scene.filter(object => object.column === undefined
    ? repeatTemplate || column === 0
    : Math.min(object.column, doc.media.columns - 1) === column);
}

export function usesFixedRow(doc: DymoDocument, records: RecordData[]) {
  return !records.length && doc.objects.some(object => object.column !== undefined);
}

export function buildPrintRun(doc: DymoDocument, records: RecordData[], copies: number, proof = false, first = 0, last = records.length) {
  const source = records.length ? records : [{}];
  const end = records.length ? last : 1;
  if (!Number.isInteger(copies) || copies < 1 || copies > 100 || !Number.isInteger(first) || !Number.isInteger(end) ||
      first < 0 || first >= end || end > source.length || (end - first) * copies > 2000) {
    throw new Error("Controlla copie e intervallo. Il limite è 2.000 etichette.");
  }
  const clock = new Date();
  const scenes = source.slice(first, end).flatMap((record, index) => {
    const scene = resolveScene(doc, record, first + index, clock);
    return Array.from({ length: copies }, () => scene);
  });
  if (usesFixedRow(doc, records)) {
    const row = Array.from({ length: doc.media.columns }, (_, column) => layoutCell(doc, scenes[0], column));
    return Array.from({ length: proof ? 1 : copies }, () => row);
  }
  const columns = doc.media.columns;
  const count = proof ? 1 : Math.ceil(scenes.length / columns);
  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: columns }, (_, column) => {
      const scene = scenes[row * columns + column];
      return scene ? layoutCell(doc, scene, column, true) : null;
    }));
}
