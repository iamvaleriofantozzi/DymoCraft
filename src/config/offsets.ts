import { z } from "zod";
import type { Roll } from "../platform/commands";
import defaultConfigJson from "./offsets.default.json";

const mmValue = z.number().finite().min(-50).max(50);

export const offsetPairSchema = z.object({
  xMm: mmValue,
  yMm: mmValue,
});

export const rollOffsetsSchema = z.object({
  left: offsetPairSchema.optional(),
  right: offsetPairSchema.optional(),
  none: offsetPairSchema.optional(),
});

export const mediaOffsetSchema = z.object({
  offset: offsetPairSchema,
  rolls: rollOffsetsSchema.optional(),
});

export const printerOffsetSchema = z.object({
  offset: offsetPairSchema,
  rolls: rollOffsetsSchema.optional(),
  media: z.record(z.string().min(1), mediaOffsetSchema).optional(),
});

export const machineMatchSchema = z.object({
  transport: z.enum(["local", "ipp"]).optional(),
});

export const machineConfigSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  match: machineMatchSchema.optional(),
  global: offsetPairSchema,
  printers: z.record(z.string().min(1), printerOffsetSchema),
});

export const offsetConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    activeMachineId: z.string().min(1).nullable(),
    machines: z.array(machineConfigSchema).min(1).max(50),
  })
  .superRefine((config, ctx) => {
    const seen = new Set<string>();
    for (const [index, machine] of config.machines.entries()) {
      if (seen.has(machine.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["machines", index, "id"],
          message: `ID macchina duplicato: ${machine.id}`,
        });
      }
      seen.add(machine.id);
    }
    if (config.activeMachineId !== null && !seen.has(config.activeMachineId)) {
      ctx.addIssue({
        code: "custom",
        path: ["activeMachineId"],
        message: `Macchina attiva non trovata: ${config.activeMachineId}`,
      });
    }
  });

export type OffsetPair = z.infer<typeof offsetPairSchema>;
export type RollOffsets = z.infer<typeof rollOffsetsSchema>;
export type MediaOffsetConfig = z.infer<typeof mediaOffsetSchema>;
export type PrinterOffsetConfig = z.infer<typeof printerOffsetSchema>;
export type MachineConfig = z.infer<typeof machineConfigSchema>;
export type OffsetConfig = z.infer<typeof offsetConfigSchema>;

export const ZERO_OFFSET: OffsetPair = { xMm: 0, yMm: 0 };

export interface ResolvedOffsetBreakdown {
  machineId: string;
  machineName: string;
  printerKey: string | null;
  global: OffsetPair;
  printer: OffsetPair;
  printerRoll: OffsetPair;
  media: OffsetPair;
  mediaRoll: OffsetPair;
  totalMm: OffsetPair;
  totalUm: { xUm: number; yUm: number };
}

export function getDefaultOffsetConfig(): OffsetConfig {
  return offsetConfigSchema.parse(structuredClone(defaultConfigJson));
}

export function parseOffsetConfig(rawJson: string): OffsetConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Il file di configurazione offset non è un JSON valido.");
  }
  const result = offsetConfigSchema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path?.join(".") || "radice";
    throw new Error(`Configurazione offset non valida (${path}): ${firstIssue?.message ?? "schema errato"}`);
  }
  return result.data;
}

export function serializeOffsetConfig(config: OffsetConfig): string {
  const validated = offsetConfigSchema.parse(config);
  return `${JSON.stringify(validated, null, 2)}\n`;
}

export function selectMachineForTransport(
  config: OffsetConfig,
  transport?: "local" | "ipp"
): MachineConfig {
  if (config.activeMachineId) {
    const active = config.machines.find((m) => m.id === config.activeMachineId);
    if (active) return active;
  }
  if (transport) {
    const matched = config.machines.find((m) => m.match?.transport === transport);
    if (matched) return matched;
  }
  return config.machines[0];
}

function roundMm(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function resolveOffset(
  config: OffsetConfig,
  params: {
    transport?: "local" | "ipp";
    printerId?: string;
    roll: Roll;
    mediaId: string;
    machineIdOverride?: string;
  }
): ResolvedOffsetBreakdown {
  const machine =
    (params.machineIdOverride
      ? config.machines.find((m) => m.id === params.machineIdOverride)
      : undefined) ?? selectMachineForTransport(config, params.transport);

  const exactPrinter = params.printerId ? machine.printers[params.printerId] : undefined;
  const wildcardPrinter = machine.printers["*"];
  const printerEntry = exactPrinter ?? wildcardPrinter;
  const printerKey = exactPrinter ? (params.printerId ?? null) : wildcardPrinter ? "*" : null;

  const global = machine.global;
  const printer = printerEntry?.offset ?? ZERO_OFFSET;
  const printerRoll = printerEntry?.rolls?.[params.roll] ?? ZERO_OFFSET;

  const mediaEntry = printerEntry?.media?.[params.mediaId];
  const media = mediaEntry?.offset ?? ZERO_OFFSET;
  const mediaRoll = mediaEntry?.rolls?.[params.roll] ?? ZERO_OFFSET;

  const xMm = roundMm(global.xMm + printer.xMm + printerRoll.xMm + media.xMm + mediaRoll.xMm);
  const yMm = roundMm(global.yMm + printer.yMm + printerRoll.yMm + media.yMm + mediaRoll.yMm);

  return {
    machineId: machine.id,
    machineName: machine.name,
    printerKey,
    global,
    printer,
    printerRoll,
    media,
    mediaRoll,
    totalMm: { xMm, yMm },
    totalUm: {
      xUm: Math.round(xMm * 1000),
      yUm: Math.round(yMm * 1000),
    },
  };
}
