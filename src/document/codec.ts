import { documentSchema, type DymoDocument } from "./schema";

export class DocumentError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}
export function decodeDocument(input: string): DymoDocument {
  let value: unknown;
  try { value = JSON.parse(input); }
  catch { throw new DocumentError("INVALID_DOCUMENT", "Il documento contiene JSON non valido."); }
  if (value && typeof value === "object" && "schemaVersion" in value && typeof value.schemaVersion === "number" && value.schemaVersion > 1) {
    throw new DocumentError("UNSUPPORTED_DOCUMENT_VERSION", "Il progetto richiede una versione più recente di DymoCraft.");
  }
  const parsed = documentSchema.safeParse(value);
  if (!parsed.success) throw new DocumentError("INVALID_DOCUMENT", parsed.error.issues[0]?.message ?? "Documento non valido.");
  return parsed.data;
}
export function encodeDocument(document: DymoDocument): string {
  return JSON.stringify(documentSchema.parse(document), null, 2) + "\n";
}
