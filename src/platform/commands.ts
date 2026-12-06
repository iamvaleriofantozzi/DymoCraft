import { invoke } from "@tauri-apps/api/core";
export type Roll = "left" | "right" | "none";
export interface Destination {
  id: string;
  label: string;
  transport: "local" | "ipp";
  queue: string;
  rolls: Roll[];
  /** Side configured in the CUPS/IPP driver, not a physical roll sensor. */
  defaultRoll?: Roll | null;
  online?: boolean;
}
export interface OpenedDocument {
  extension: string;
  bytes: number[];
}
export const openDocument = () => invoke<OpenedDocument | null>("open_document");
export const saveDocument = (name: string, content: string) => invoke<boolean>("save_document", { name, content });
export const savePdf = (name: string, bytes: Uint8Array) => invoke<boolean>("save_pdf", { name, bytes: Array.from(bytes) });
export const removeImageBackground = (bytes: Uint8Array) => invoke<number[]>("remove_image_background", { bytes: Array.from(bytes) });
export const listDestinations = () => invoke<Destination[]>("list_destinations");
export const discoverDestinations = () => invoke<string[]>("discover_destinations");
export const addDestination = (uri: string) => invoke<Destination>("add_destination", { uri });
export const submitPrintJob = (destinationId: string, roll: Roll, pageWidthUm: number, pageHeightUm: number, bytes: Uint8Array) =>
  invoke<string>("submit_print_job", { request: { requestId: crypto.randomUUID(), destinationId, roll, pageWidthUm, pageHeightUm, pdfBytes: Array.from(bytes) } });
export const advanceLabel = (destinationId: string, roll: Roll) =>
  invoke<string>("advance_label", { destinationId, roll });
export const getPrintJob = (jobId: string) => invoke<string>("get_print_job", { jobId });
export const cancelPrintJob = (jobId: string) => invoke<void>("cancel_print_job", { jobId });
export const loadOffsetConfig = () => invoke<string | null>("load_offset_config");
export const saveOffsetConfig = (content: string) => invoke<void>("save_offset_config", { content });
export const exportOffsetConfig = (content: string) => invoke<boolean>("export_offset_config", { content });
export const importOffsetConfig = () => invoke<string | null>("import_offset_config");
export function errorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error ? String(error.message) : String(error ?? "Operazione non riuscita.");
}
