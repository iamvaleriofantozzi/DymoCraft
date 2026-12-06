import { useCallback, useEffect, useState } from "react";
import { loadOffsetConfig, saveOffsetConfig } from "../platform/commands";
import { migrateLegacyLocalStorageOffsets } from "./migrateLegacyOffsets";
import {
  getDefaultOffsetConfig,
  parseOffsetConfig,
  serializeOffsetConfig,
  type OffsetConfig,
} from "./offsets";

export interface UseOffsetConfigResult {
  config: OffsetConfig;
  loaded: boolean;
  loadError: string | null;
  saveConfig: (next: OffsetConfig) => Promise<void>;
  resetConfig: () => Promise<OffsetConfig>;
}

export function useOffsetConfig(): UseOffsetConfigResult {
  const [config, setConfig] = useState<OffsetConfig>(() => getDefaultOffsetConfig());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await loadOffsetConfig();
        if (!active) return;
        if (raw === null) {
          const defaults = getDefaultOffsetConfig();
          const { config: migrated } = migrateLegacyLocalStorageOffsets(defaults);
          setConfig(migrated);
          try {
            await saveOffsetConfig(serializeOffsetConfig(migrated));
          } catch {
            // Non-fatal in browser-only preview without Tauri backend
          }
        } else {
          const parsed = parseOffsetConfig(raw);
          setConfig(parsed);
        }
      } catch (error) {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : String(error));
        setConfig(getDefaultOffsetConfig());
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const saveConfig = useCallback(async (next: OffsetConfig) => {
    const serialized = serializeOffsetConfig(next);
    await saveOffsetConfig(serialized);
    setConfig(parseOffsetConfig(serialized));
    setLoadError(null);
  }, []);

  const resetConfig = useCallback(async () => {
    const defaults = getDefaultOffsetConfig();
    const serialized = serializeOffsetConfig(defaults);
    await saveOffsetConfig(serialized);
    setConfig(defaults);
    setLoadError(null);
    return defaults;
  }, []);

  return { config, loaded, loadError, saveConfig, resetConfig };
}
