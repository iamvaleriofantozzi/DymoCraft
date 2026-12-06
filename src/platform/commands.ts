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

export interface PlatformCapabilities {
  platform: "tauri" | "web";
  supportsBackgroundRemoval: boolean;
  webUiEnabled: boolean;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    let message = `Errore HTTP ${response.status}`;
    try {
      const err = (await response.json()) as { message?: string };
      if (err?.message) message = err.message;
    } catch {
      // keep default HTTP error message
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function pickBrowserFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function downloadBlob(filename: string, blob: Blob): boolean {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[/\\:\0]/g, "_");
}

let cachedCapabilities: PlatformCapabilities | null = null;

export function resetCapabilitiesCache(): void {
  cachedCapabilities = null;
}

export async function getPlatformCapabilities(): Promise<PlatformCapabilities> {
  if (isTauriRuntime()) {
    return {
      platform: "tauri",
      supportsBackgroundRemoval: true,
      webUiEnabled: false,
    };
  }
  if (cachedCapabilities) {
    return cachedCapabilities;
  }
  try {
    cachedCapabilities = await apiFetch<PlatformCapabilities>("/api/capabilities");
    return cachedCapabilities;
  } catch {
    return {
      platform: "web",
      supportsBackgroundRemoval: false,
      webUiEnabled: true,
    };
  }
}

export async function openDocument(): Promise<OpenedDocument | null> {
  if (isTauriRuntime()) {
    return invoke<OpenedDocument | null>("open_document");
  }
  const file = await pickBrowserFile(".dymocraft,.dymo,.label");
  if (!file) return null;
  const parts = file.name.split(".");
  const extension = (parts.length > 1 ? parts[parts.length - 1] : "dymocraft").toLowerCase();
  const buffer = await file.arrayBuffer();
  return { extension, bytes: Array.from(new Uint8Array(buffer)) };
}

export async function saveDocument(name: string, content: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("save_document", { name, content });
  }
  return downloadBlob(
    `${sanitizeFilename(name)}.dymocraft`,
    new Blob([content], { type: "application/json;charset=utf-8" }),
  );
}

export async function savePdf(name: string, bytes: Uint8Array): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("save_pdf", { name, bytes: Array.from(bytes) });
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return downloadBlob(`${sanitizeFilename(name)}.pdf`, new Blob([copy], { type: "application/pdf" }));
}

export async function removeImageBackground(bytes: Uint8Array): Promise<number[]> {
  if (isTauriRuntime()) {
    return invoke<number[]>("remove_image_background", { bytes: Array.from(bytes) });
  }
  throw new Error("Rimozione sfondo disponibile solo nell'app desktop macOS.");
}

export async function listDestinations(): Promise<Destination[]> {
  if (isTauriRuntime()) {
    return invoke<Destination[]>("list_destinations");
  }
  return apiFetch<Destination[]>("/api/destinations");
}

export async function discoverDestinations(): Promise<string[]> {
  if (isTauriRuntime()) {
    return invoke<string[]>("discover_destinations");
  }
  return apiFetch<string[]>("/api/destinations/discover", { method: "POST" });
}

export async function addDestination(uri: string): Promise<Destination> {
  if (isTauriRuntime()) {
    return invoke<Destination>("add_destination", { uri });
  }
  return apiFetch<Destination>("/api/destinations", {
    method: "POST",
    body: JSON.stringify({ uri }),
  });
}

export async function submitPrintJob(
  destinationId: string,
  roll: Roll,
  pageWidthUm: number,
  pageHeightUm: number,
  bytes: Uint8Array,
): Promise<string> {
  const request = {
    requestId: crypto.randomUUID(),
    destinationId,
    roll,
    pageWidthUm,
    pageHeightUm,
    pdfBytes: Array.from(bytes),
  };
  if (isTauriRuntime()) {
    return invoke<string>("submit_print_job", { request });
  }
  const res = await apiFetch<{ jobId: string }>("/api/print", {
    method: "POST",
    body: JSON.stringify(request),
  });
  return res.jobId;
}

export async function advanceLabel(destinationId: string, roll: Roll): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("advance_label", { destinationId, roll });
  }
  const res = await apiFetch<{ jobId: string }>("/api/advance", {
    method: "POST",
    body: JSON.stringify({ destinationId, roll }),
  });
  return res.jobId;
}

export async function getPrintJob(jobId: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("get_print_job", { jobId });
  }
  const res = await apiFetch<{ status: string }>(`/api/jobs/${encodeURIComponent(jobId)}`);
  return res.status;
}

export async function cancelPrintJob(jobId: string): Promise<void> {
  if (isTauriRuntime()) {
    return invoke<void>("cancel_print_job", { jobId });
  }
  await apiFetch<void>(`/api/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

export async function loadOffsetConfig(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("load_offset_config");
  }
  const res = await apiFetch<{ content: string | null }>("/api/offsets");
  return res.content;
}

export async function saveOffsetConfig(content: string): Promise<void> {
  if (isTauriRuntime()) {
    return invoke<void>("save_offset_config", { content });
  }
  await apiFetch<void>("/api/offsets", {
    method: "PUT",
    body: JSON.stringify({ content }),
  });
}

export async function exportOffsetConfig(content: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("export_offset_config", { content });
  }
  return downloadBlob(
    "dymocraft-offsets.json",
    new Blob([content], { type: "application/json;charset=utf-8" }),
  );
}

export async function importOffsetConfig(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("import_offset_config");
  }
  const file = await pickBrowserFile(".json,application/json");
  if (!file) return null;
  return file.text();
}

export function errorMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String(error.message)
    : String(error ?? "Operazione non riuscita.");
}
