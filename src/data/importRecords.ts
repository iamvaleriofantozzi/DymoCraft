import Papa from "papaparse";
import type { RecordData } from "../layout/resolveScene";

export function importRecords(text: string): RecordData[] {
  const { data, errors } = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  const headers = data.shift()?.map(header => header.trim()) ?? [];
  if (errors.some(error => error.code !== "UndetectableDelimiter")) throw new Error(errors[0].message);
  if (!headers.length || headers.some(header => !header) || new Set(headers).size !== headers.length) {
    throw new Error("Le intestazioni devono essere compilate e univoche.");
  }
  return data.map((row, index) => {
    if (row.length !== headers.length) throw new Error(`Numero di colonne errato alla riga ${index + 2}.`);
    return Object.fromEntries(headers.map((field, column) => [field, row[column]]));
  });
}

export function importVCard(text: string): RecordData[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const records: RecordData[] = [];
  let record: RecordData | undefined;
  const fields: Record<string, string> = { FN: "Nome", EMAIL: "Email", TEL: "Telefono", ADR: "Indirizzo", ORG: "Organizzazione" };
  for (const line of lines) {
    if (line.toUpperCase() === "BEGIN:VCARD") { record = {}; continue; }
    if (line.toUpperCase() === "END:VCARD" && record) { records.push(record); record = undefined; continue; }
    const separator = line.indexOf(":");
    const name = fields[line.slice(0, separator).split(";")[0].toUpperCase()];
    if (record && name && separator >= 0) record[name] ??= line.slice(separator + 1).replace(/\\[nN]/g, "\n").replace(/\\([,;\\])/g, "$1");
  }
  if (record || !records.length) throw new Error("Nessuna vCard completa trovata.");
  return records;
}

export async function importDataFile(file: File): Promise<RecordData[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error("Il file dati supera 10 MiB.");
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (extension === "vcf" || extension === "vcard") return importVCard(await file.text());
  if (extension !== "xlsx") return importRecords(await file.text());
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > 2001 || sheet.columnCount > 100) throw new Error("Il foglio richiede da 1 a 2.001 righe e al massimo 100 colonne.");
  const headers = Array.from({ length: sheet.columnCount }, (_, column) => sheet.getRow(1).getCell(column + 1).text.trim());
  if (!headers.length || headers.some(header => !header) || new Set(headers).size !== headers.length) throw new Error("Le intestazioni devono essere compilate e univoche.");
  const records: RecordData[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    records.push(Object.fromEntries(headers.map((header, column) => [header, row.getCell(column + 1).text])));
  });
  return records;
}
