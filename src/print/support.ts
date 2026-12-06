import type { Destination, Roll } from "../platform/commands";
import type { TranslationKey } from "../i18n";

export function printBlockers(roll: Roll, queue?: Destination): TranslationKey[] {
  const blockers: TranslationKey[] = [];
  if (!queue) blockers.push("print.blocker.noPrinter");
  else if (!queue.rolls.includes(roll)) blockers.push("print.blocker.unsupportedRoll");
  if (roll === "none") blockers.push("print.blocker.selectRoll");
  return blockers;
}
