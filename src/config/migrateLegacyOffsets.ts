import { ZERO_OFFSET, type OffsetConfig } from "./offsets";

const LEGACY_PREFIX = "dymocraft:print-offset-v5:";

/**
 * Migrates any legacy `dymocraft:print-offset-v5:{printerId}:{mediaId}` entries
 * from `localStorage` into the given config (cloned) and removes the migrated keys.
 * Returns `{ config, migratedCount }`.
 */
export function migrateLegacyLocalStorageOffsets(
  baseConfig: OffsetConfig,
  storage: Pick<Storage, "length" | "key" | "getItem" | "removeItem"> = window.localStorage
): { config: OffsetConfig; migratedCount: number } {
  const next: OffsetConfig = structuredClone(baseConfig);
  const keysToRemove: string[] = [];
  let migratedCount = 0;

  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !key.startsWith(LEGACY_PREFIX)) continue;
      keysToRemove.push(key);

      const rest = key.slice(LEGACY_PREFIX.length);
      const lastColon = rest.lastIndexOf(":");
      if (lastColon <= 0 || lastColon === rest.length - 1) continue;

      const printerId = rest.slice(0, lastColon);
      const mediaId = rest.slice(lastColon + 1);
      const raw = storage.getItem(key);
      if (!raw) continue;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== "object") continue;
      const x = "x" in parsed && typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : 0;
      const y = "y" in parsed && typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : 0;
      if (x === 0 && y === 0) continue;

      const clampedX = Math.max(-50, Math.min(50, x));
      const clampedY = Math.max(-50, Math.min(50, y));
      const transport: "local" | "ipp" = printerId.startsWith("ipp") ? "ipp" : "local";
      const machine =
        next.machines.find((m) => m.match?.transport === transport) ?? next.machines[0];
      if (!machine) continue;

      if (!machine.printers[printerId]) {
        machine.printers[printerId] = {
          offset: { ...ZERO_OFFSET },
          media: {},
        };
      }
      if (!machine.printers[printerId].media) {
        machine.printers[printerId].media = {};
      }
      machine.printers[printerId].media![mediaId] = {
        offset: { xMm: clampedX, yMm: clampedY },
      };
      migratedCount += 1;
    }

    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }

  return { config: next, migratedCount };
}
