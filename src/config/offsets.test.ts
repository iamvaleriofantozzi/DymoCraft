import { describe, expect, it } from "vitest";
import { migrateLegacyLocalStorageOffsets } from "./migrateLegacyOffsets";
import {
  getDefaultOffsetConfig,
  parseOffsetConfig,
  resolveOffset,
  serializeOffsetConfig,
  type OffsetConfig,
} from "./offsets";

describe("offset configuration", () => {
  it("resolves migrated macOS local default offsets (-0.5, -2.5 mm)", () => {
    const config = getDefaultOffsetConfig();
    const res = resolveOffset(config, {
      transport: "local",
      printerId: "DYMO_LabelWriter_450_Twin_Turbo",
      roll: "left",
      mediaId: "S0929120",
    });
    expect(res.machineId).toBe("macos-local");
    expect(res.totalMm).toEqual({ xMm: -0.5, yMm: -2.5 });
    expect(res.totalUm).toEqual({ xUm: -500, yUm: -2500 });
  });

  it("resolves migrated Raspberry Pi IPP wildcard roll offsets", () => {
    const config = getDefaultOffsetConfig();
    const left = resolveOffset(config, {
      transport: "ipp",
      printerId: "ipp://raspberrypi.local:631/printers/dymo",
      roll: "left",
      mediaId: "S0929120",
    });
    expect(left.machineId).toBe("rpi-ipp");
    expect(left.printerKey).toBe("*");
    expect(left.totalUm).toEqual({ xUm: 0, yUm: 0 });

    const right = resolveOffset(config, {
      transport: "ipp",
      printerId: "ipp://raspberrypi.local:631/printers/dymo",
      roll: "right",
      mediaId: "S0929120",
    });
    expect(right.totalUm).toEqual({ xUm: 1500, yUm: 0 });

    const none = resolveOffset(config, {
      transport: "ipp",
      printerId: "ipp://raspberrypi.local:631/printers/dymo",
      roll: "none",
      mediaId: "S0929120",
    });
    expect(none.totalUm).toEqual({ xUm: 1500, yUm: 0 });
  });

  it("stacks global + printer + printerRoll + media + mediaRoll additively", () => {
    const config: OffsetConfig = {
      schemaVersion: 1,
      activeMachineId: "custom-mac",
      machines: [
        {
          id: "custom-mac",
          name: "Custom Mac",
          global: { xMm: 1, yMm: -1 },
          printers: {
            "queue-1": {
              offset: { xMm: 0.5, yMm: 0.25 },
              rolls: { right: { xMm: 1.5, yMm: 0 } },
              media: {
                "30252": {
                  offset: { xMm: -0.5, yMm: 0.75 },
                  rolls: { right: { xMm: 0.25, yMm: -0.5 } },
                },
              },
            },
          },
        },
      ],
    };

    const res = resolveOffset(config, {
      transport: "local",
      printerId: "queue-1",
      roll: "right",
      mediaId: "30252",
    });
    expect(res.printerKey).toBe("queue-1");
    expect(res.totalMm).toEqual({ xMm: 2.75, yMm: -0.5 });
    expect(res.totalUm).toEqual({ xUm: 2750, yUm: -500 });
  });

  it("roundtrips serializeOffsetConfig and parseOffsetConfig", () => {
    const defaults = getDefaultOffsetConfig();
    const raw = serializeOffsetConfig(defaults);
    const parsed = parseOffsetConfig(raw);
    expect(parsed).toEqual(defaults);
  });

  it("rejects invalid JSON, wrong schemaVersion, out-of-range mm, and duplicate machine IDs", () => {
    expect(() => parseOffsetConfig("{bad json")).toThrow();
    expect(() =>
      parseOffsetConfig(JSON.stringify({ schemaVersion: 2, activeMachineId: null, machines: [] }))
    ).toThrow();

    const defaults = getDefaultOffsetConfig();
    const outOfRange = structuredClone(defaults);
    outOfRange.machines[0].global.xMm = 99;
    expect(() => parseOffsetConfig(JSON.stringify(outOfRange))).toThrow();

    const duplicateIds = structuredClone(defaults);
    duplicateIds.machines[1].id = duplicateIds.machines[0].id;
    expect(() => parseOffsetConfig(JSON.stringify(duplicateIds))).toThrow();
  });

  it("migrates legacy localStorage keys and removes them", () => {
    const map = new Map<string, string>([
      ["dymocraft:print-offset-v5:ipp://rpi:631/printers/dymo:S0929120", JSON.stringify({ x: 1.25, y: -0.75 })],
      ["dymocraft:print-offset-v5:local-q:30252", JSON.stringify({ x: 0, y: 0 })],
      ["unrelated-key", "keep-me"],
    ]);
    const mockStorage = {
      get length() {
        return map.size;
      },
      key(index: number) {
        return Array.from(map.keys())[index] ?? null;
      },
      getItem(key: string) {
        return map.get(key) ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
    };

    const { config, migratedCount } = migrateLegacyLocalStorageOffsets(
      getDefaultOffsetConfig(),
      mockStorage
    );
    expect(migratedCount).toBe(1);
    expect(map.has("unrelated-key")).toBe(true);
    expect(map.size).toBe(1);
    expect(
      config.machines
        .find((m) => m.id === "rpi-ipp")
        ?.printers["ipp://rpi:631/printers/dymo"]?.media?.["S0929120"]?.offset
    ).toEqual({ xMm: 1.25, yMm: -0.75 });
  });
});
