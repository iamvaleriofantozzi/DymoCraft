import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react";
import mediaCatalog from "../catalog/media.json";
import {
  parseOffsetConfig,
  resolveOffset,
  serializeOffsetConfig,
  ZERO_OFFSET,
  type MachineConfig,
  type OffsetConfig,
  type OffsetPair,
} from "../config/offsets";
import {
  errorMessage,
  exportOffsetConfig,
  importOffsetConfig,
  type Roll,
} from "../platform/commands";
import { useI18n } from "../i18n/I18nContext";
import type { TranslationKey } from "../i18n";

interface CatalogMediaEntry {
  id: string;
  names: string[];
  publishedSize?: string;
}

const catalogItems = mediaCatalog as CatalogMediaEntry[];
const ROLLS: readonly { id: Roll; labelKey: TranslationKey }[] = [
  { id: "left", labelKey: "print.rollLeft" },
  { id: "right", labelKey: "print.rollRight" },
  { id: "none", labelKey: "print.rollStandard" },
];

function formatSignedMm(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function clampMm(raw: string): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(-50, Math.min(50, Math.round(parsed * 1000) / 1000));
}

function mediaDisplayName(mediaId: string): string {
  const found = catalogItems.find((item) => item.id === mediaId);
  if (!found) return mediaId;
  const size = found.publishedSize ? ` · ${found.publishedSize}` : "";
  return `${found.id} — ${found.names[0] ?? found.id}${size}`;
}

export function OffsetConfigDialog({
  config,
  currentMediaId,
  preferredRoll,
  onSave,
  onReset,
  onClose,
}: {
  config: OffsetConfig;
  currentMediaId: string;
  preferredRoll: Roll;
  onSave: (next: OffsetConfig) => Promise<void>;
  onReset: () => Promise<OffsetConfig>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<OffsetConfig>(() => structuredClone(config));
  const [selectedMachineId, setSelectedMachineId] = useState<string>(
    () => config.activeMachineId ?? config.machines[0]?.id ?? ""
  );
  const [selectedPrinterKey, setSelectedPrinterKey] = useState<string>("*");
  const [newPrinterId, setNewPrinterId] = useState("");
  const [mediaQuery, setMediaQuery] = useState("");
  const [selectedMediaId, setSelectedMediaId] = useState<string>(currentMediaId);
  const [previewRoll, setPreviewRoll] = useState<Roll>(preferredRoll);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "status" | "error"; text: string } | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const machine = useMemo<MachineConfig>(
    () => draft.machines.find((m) => m.id === selectedMachineId) ?? draft.machines[0],
    [draft.machines, selectedMachineId]
  );

  const printerKeys = useMemo(() => {
    const keys = Object.keys(machine.printers);
    return keys.includes("*") ? ["*", ...keys.filter((k) => k !== "*").sort()] : keys.sort();
  }, [machine.printers]);

  useEffect(() => {
    if (printerKeys.length > 0 && !printerKeys.includes(selectedPrinterKey)) {
      setSelectedPrinterKey(printerKeys[0]);
    }
  }, [printerKeys, selectedPrinterKey]);

  const activePrinter = machine.printers[selectedPrinterKey];
  const configuredMediaIds = useMemo(
    () => Object.keys(activePrinter?.media ?? {}).sort(),
    [activePrinter]
  );

  const filteredCatalog = useMemo(() => {
    const q = mediaQuery.trim().toLowerCase();
    const list = q
      ? catalogItems.filter(
          (item) =>
            item.id.toLowerCase().includes(q) ||
            item.names.some((n) => n.toLowerCase().includes(q)) ||
            (item.publishedSize ?? "").toLowerCase().includes(q)
        )
      : catalogItems;
    return list.slice(0, 40);
  }, [mediaQuery]);

  function updateMachine(updater: (current: MachineConfig) => MachineConfig) {
    setDraft((prev) => ({
      ...prev,
      machines: prev.machines.map((m) => (m.id === machine.id ? updater(structuredClone(m)) : m)),
    }));
  }

  function addMachine() {
    const baseId = `machine-${draft.machines.length + 1}`;
    let id = baseId;
    let suffix = 1;
    while (draft.machines.some((m) => m.id === id)) {
      suffix += 1;
      id = `${baseId}-${suffix}`;
    }
    const created: MachineConfig = {
      id,
      name: t("offset.newMachineName", { index: draft.machines.length + 1 }),
      global: { ...ZERO_OFFSET },
      printers: {
        "*": { offset: { ...ZERO_OFFSET }, media: {} },
      },
    };
    setDraft((prev) => ({ ...prev, machines: [...prev.machines, created] }));
    setSelectedMachineId(id);
    setSelectedPrinterKey("*");
    setFeedback({ kind: "status", text: t("offset.machineAdded", { name: created.name }) });
  }

  function removeMachine(id: string) {
    if (draft.machines.length <= 1) return;
    const remaining = draft.machines.filter((m) => m.id !== id);
    setDraft((prev) => ({
      ...prev,
      activeMachineId: prev.activeMachineId === id ? null : prev.activeMachineId,
      machines: remaining,
    }));
    if (selectedMachineId === id) {
      setSelectedMachineId(remaining[0].id);
    }
  }

  function ensurePrinter(key: string) {
    const trimmed = key.trim();
    if (!trimmed) return;
    updateMachine((m) => {
      if (!m.printers[trimmed]) {
        m.printers[trimmed] = { offset: { ...ZERO_OFFSET }, media: {} };
      }
      return m;
    });
    setSelectedPrinterKey(trimmed);
    setNewPrinterId("");
  }

  function removePrinter(key: string) {
    updateMachine((m) => {
      delete m.printers[key];
      return m;
    });
  }

  function updatePrinterOffset(pair: OffsetPair) {
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey] ?? { offset: { ...ZERO_OFFSET }, media: {} };
      target.offset = pair;
      m.printers[selectedPrinterKey] = target;
      return m;
    });
  }

  function updatePrinterRoll(roll: Roll, pair: OffsetPair) {
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey] ?? { offset: { ...ZERO_OFFSET }, media: {} };
      target.rolls = { ...(target.rolls ?? {}), [roll]: pair };
      m.printers[selectedPrinterKey] = target;
      return m;
    });
  }

  function ensureMedia(mediaId: string) {
    const trimmed = mediaId.trim();
    if (!trimmed) return;
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey] ?? { offset: { ...ZERO_OFFSET }, media: {} };
      target.media = target.media ?? {};
      if (!target.media[trimmed]) {
        target.media[trimmed] = { offset: { ...ZERO_OFFSET } };
      }
      m.printers[selectedPrinterKey] = target;
      return m;
    });
    setSelectedMediaId(trimmed);
  }

  function removeMedia(mediaId: string) {
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey];
      if (target?.media) {
        delete target.media[mediaId];
      }
      return m;
    });
  }

  function updateMediaOffset(mediaId: string, pair: OffsetPair) {
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey] ?? { offset: { ...ZERO_OFFSET }, media: {} };
      target.media = target.media ?? {};
      const entry = target.media[mediaId] ?? { offset: { ...ZERO_OFFSET } };
      entry.offset = pair;
      target.media[mediaId] = entry;
      m.printers[selectedPrinterKey] = target;
      return m;
    });
  }

  function updateMediaRoll(mediaId: string, roll: Roll, pair: OffsetPair) {
    updateMachine((m) => {
      const target = m.printers[selectedPrinterKey] ?? { offset: { ...ZERO_OFFSET }, media: {} };
      target.media = target.media ?? {};
      const entry = target.media[mediaId] ?? { offset: { ...ZERO_OFFSET } };
      entry.rolls = { ...(entry.rolls ?? {}), [roll]: pair };
      target.media[mediaId] = entry;
      m.printers[selectedPrinterKey] = target;
      return m;
    });
  }

  const breakdown = useMemo(
    () =>
      resolveOffset(draft, {
        machineIdOverride: machine.id,
        printerId: selectedPrinterKey === "*" ? undefined : selectedPrinterKey,
        roll: previewRoll,
        mediaId: selectedMediaId,
      }),
    [draft, machine.id, selectedPrinterKey, previewRoll, selectedMediaId]
  );

  async function handleSave() {
    setBusy(true);
    setFeedback(null);
    try {
      await onSave(draft);
      onClose();
    } catch (error) {
      setFeedback({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setBusy(true);
    setFeedback(null);
    try {
      const saved = await exportOffsetConfig(serializeOffsetConfig(draft));
      if (saved) {
        setFeedback({ kind: "status", text: t("offset.exported") });
      }
    } catch (error) {
      setFeedback({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    setBusy(true);
    setFeedback(null);
    try {
      const raw = await importOffsetConfig();
      if (raw === null) return;
      const imported = parseOffsetConfig(raw);
      setDraft(imported);
      setSelectedMachineId(imported.activeMachineId ?? imported.machines[0].id);
      setFeedback({ kind: "status", text: t("offset.imported") });
    } catch (error) {
      setFeedback({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function handleReset() {
    if (!window.confirm(t("offset.confirmReset"))) return;
    setBusy(true);
    setFeedback(null);
    try {
      const defaults = await onReset();
      setDraft(structuredClone(defaults));
      setSelectedMachineId(defaults.machines[0].id);
      setSelectedPrinterKey("*");
      setFeedback({ kind: "status", text: t("offset.resetDone") });
    } catch (error) {
      setFeedback({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  const activeMediaEntry = activePrinter?.media?.[selectedMediaId];

  return (
    <dialog
      ref={dialogRef}
      className="offset-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className="offset-header">
        <div className="offset-header-title">
          <h2>{t("offset.title")}</h2>
          <span className="offset-subtitle">{t("offset.subtitle")}</span>
        </div>
        <div className="offset-header-controls">
          <label className="offset-active-select">
            <span>{t("offset.activeProfile")}</span>
            <select
              value={draft.activeMachineId ?? ""}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  activeMachineId: event.target.value || null,
                }))
              }
            >
              <option value="">{t("offset.autoByTransport")}</option>
              {draft.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="offset-close-btn"
            aria-label={t("offset.closeAria")}
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      <div className="offset-body">
        <aside className="offset-sidebar" aria-label={t("offset.machines")}>
          <div className="offset-sidebar-head">
            <span>{t("offset.machines")}</span>
            <button type="button" className="offset-icon-btn" title={t("offset.newMachineTitle")} onClick={addMachine}>
              <Plus size={14} /> {t("offset.new")}
            </button>
          </div>
          <ul className="offset-machine-list">
            {draft.machines.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={item.id === machine.id ? "active" : undefined}
                  onClick={() => setSelectedMachineId(item.id)}
                >
                  <span className="offset-machine-name">{item.name}</span>
                  <span className="offset-machine-meta">
                    {item.match?.transport === "local"
                      ? "USB"
                      : item.match?.transport === "ipp"
                      ? "IPP"
                      : t("offset.transportManual")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="offset-content">
          <section className="offset-card">
            <div className="offset-card-head">
              <h3>{t("offset.machine")}</h3>
              {draft.machines.length > 1 && (
                <button
                  type="button"
                  className="offset-danger-btn"
                  onClick={() => removeMachine(machine.id)}
                >
                  <Trash2 size={13} /> {t("offset.delete")}
                </button>
              )}
            </div>
            <div className="offset-card-rows">
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.profileName")}</span>
                <input
                  value={machine.name}
                  maxLength={120}
                  onChange={(event) =>
                    updateMachine((m) => ({ ...m, name: event.target.value || m.id }))
                  }
                />
              </div>
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.autoMatch")}</span>
                <select
                  value={machine.match?.transport ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    updateMachine((m) => ({
                      ...m,
                      match: value === "local" || value === "ipp" ? { transport: value } : undefined,
                    }));
                  }}
                >
                  <option value="">{t("offset.autoMatchNone")}</option>
                  <option value="local">{t("offset.autoMatchLocal")}</option>
                  <option value="ipp">{t("offset.autoMatchIpp")}</option>
                </select>
              </div>
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.globalOffset")}</span>
                <div className="offset-xy">
                  <label>
                    <span>X</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={machine.global.xMm}
                      onChange={(event) =>
                        updateMachine((m) => ({
                          ...m,
                          global: { ...m.global, xMm: clampMm(event.target.value) },
                        }))
                      }
                    />
                  </label>
                  <label>
                    <span>Y</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={machine.global.yMm}
                      onChange={(event) =>
                        updateMachine((m) => ({
                          ...m,
                          global: { ...m.global, yMm: clampMm(event.target.value) },
                        }))
                      }
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>

          <section className="offset-card">
            <div className="offset-card-head">
              <h3>{t("offset.printerAndRolls")}</h3>
              <div className="offset-inline-add">
                <input
                  placeholder={t("offset.printerIdPlaceholder")}
                  value={newPrinterId}
                  onChange={(event) => setNewPrinterId(event.target.value)}
                />
                <button
                  type="button"
                  disabled={!newPrinterId.trim()}
                  onClick={() => ensurePrinter(newPrinterId)}
                >
                  <Plus size={13} /> {t("offset.add")}
                </button>
              </div>
            </div>
            <div className="offset-card-rows">
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.printer")}</span>
                <div className="offset-row-inline">
                  <select
                    value={selectedPrinterKey}
                    onChange={(event) => setSelectedPrinterKey(event.target.value)}
                  >
                    {!printerKeys.includes("*") && <option value="*">{t("offset.printerDefault")}</option>}
                    {printerKeys.map((key) => (
                      <option key={key} value={key}>
                        {key === "*" ? t("offset.printerAll") : key}
                      </option>
                    ))}
                  </select>
                  {activePrinter && (
                    <button
                      type="button"
                      className="offset-danger-btn"
                      onClick={() => removePrinter(selectedPrinterKey)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="offset-row">
                <span className="offset-row-label">{t("offset.printerBaseOffset")}</span>
                <div className="offset-xy">
                  <label>
                    <span>X</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={activePrinter?.offset.xMm ?? 0}
                      onChange={(event) =>
                        updatePrinterOffset({
                          xMm: clampMm(event.target.value),
                          yMm: activePrinter?.offset.yMm ?? 0,
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>Y</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={activePrinter?.offset.yMm ?? 0}
                      onChange={(event) =>
                        updatePrinterOffset({
                          xMm: activePrinter?.offset.xMm ?? 0,
                          yMm: clampMm(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              {ROLLS.map((r) => {
                const pair = activePrinter?.rolls?.[r.id] ?? ZERO_OFFSET;
                return (
                  <div className="offset-row" key={r.id}>
                    <span className="offset-row-label">{t("offset.rollOffset", { roll: t(r.labelKey) })}</span>
                    <div className="offset-xy">
                      <label>
                        <span>X</span>
                        <input
                          type="number"
                          step={0.5}
                          min={-50}
                          max={50}
                          value={pair.xMm}
                          onChange={(event) =>
                            updatePrinterRoll(r.id, { xMm: clampMm(event.target.value), yMm: pair.yMm })
                          }
                        />
                      </label>
                      <label>
                        <span>Y</span>
                        <input
                          type="number"
                          step={0.5}
                          min={-50}
                          max={50}
                          value={pair.yMm}
                          onChange={(event) =>
                            updatePrinterRoll(r.id, { xMm: pair.xMm, yMm: clampMm(event.target.value) })
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="offset-card">
            <div className="offset-card-head">
              <h3>{t("offset.mediaSection")}</h3>
              <button type="button" onClick={() => ensureMedia(selectedMediaId)}>
                <Plus size={13} /> {t("offset.configureCurrent", { id: selectedMediaId })}
              </button>
            </div>
            <div className="offset-card-rows">
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.searchCatalog")}</span>
                <input
                  placeholder={t("offset.searchCatalogPlaceholder")}
                  value={mediaQuery}
                  onChange={(event) => setMediaQuery(event.target.value)}
                />
              </div>
              <div className="offset-row">
                <span className="offset-row-label">{t("offset.selectMedia")}</span>
                <div className="offset-row-inline">
                  <select
                    value={selectedMediaId}
                    onChange={(event) => setSelectedMediaId(event.target.value)}
                  >
                    {!filteredCatalog.some((c) => c.id === selectedMediaId) && (
                      <option value={selectedMediaId}>{mediaDisplayName(selectedMediaId)}</option>
                    )}
                    {filteredCatalog.map((item) => (
                      <option key={item.id} value={item.id}>
                        {mediaDisplayName(item.id)}
                      </option>
                    ))}
                  </select>
                  {activeMediaEntry && (
                    <button
                      type="button"
                      className="offset-danger-btn"
                      onClick={() => removeMedia(selectedMediaId)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              {configuredMediaIds.length > 0 && (
                <div className="offset-media-chips">
                  {configuredMediaIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={id === selectedMediaId ? "offset-chip active" : "offset-chip"}
                      onClick={() => setSelectedMediaId(id)}
                    >
                      {id}
                    </button>
                  ))}
                </div>
              )}

              <div className="offset-row">
                <span className="offset-row-label">{t("offset.mediaOffset")}</span>
                <div className="offset-xy">
                  <label>
                    <span>X</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={activeMediaEntry?.offset.xMm ?? 0}
                      onChange={(event) =>
                        updateMediaOffset(selectedMediaId, {
                          xMm: clampMm(event.target.value),
                          yMm: activeMediaEntry?.offset.yMm ?? 0,
                        })
                      }
                    />
                  </label>
                  <label>
                    <span>Y</span>
                    <input
                      type="number"
                      step={0.5}
                      min={-50}
                      max={50}
                      value={activeMediaEntry?.offset.yMm ?? 0}
                      onChange={(event) =>
                        updateMediaOffset(selectedMediaId, {
                          xMm: activeMediaEntry?.offset.xMm ?? 0,
                          yMm: clampMm(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              {ROLLS.map((r) => {
                const pair = activeMediaEntry?.rolls?.[r.id] ?? ZERO_OFFSET;
                return (
                  <div className="offset-row" key={r.id}>
                    <span className="offset-row-label">{t("offset.mediaRollOffset", { roll: t(r.labelKey) })}</span>
                    <div className="offset-xy">
                      <label>
                        <span>X</span>
                        <input
                          type="number"
                          step={0.5}
                          min={-50}
                          max={50}
                          value={pair.xMm}
                          onChange={(event) =>
                            updateMediaRoll(selectedMediaId, r.id, {
                              xMm: clampMm(event.target.value),
                              yMm: pair.yMm,
                            })
                          }
                        />
                      </label>
                      <label>
                        <span>Y</span>
                        <input
                          type="number"
                          step={0.5}
                          min={-50}
                          max={50}
                          value={pair.yMm}
                          onChange={(event) =>
                            updateMediaRoll(selectedMediaId, r.id, {
                              xMm: pair.xMm,
                              yMm: clampMm(event.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      <section className="offset-breakdown" aria-label={t("offset.breakdownAria")}>
        <div className="offset-breakdown-top">
          <span className="offset-breakdown-label">
            {t("offset.totalPreview", { id: selectedMediaId })}
          </span>
          <div className="segmented-control offset-roll-switch" role="radiogroup" aria-label={t("offset.previewRollAria")}>
            {ROLLS.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={previewRoll === r.id}
                className={previewRoll === r.id ? "active" : undefined}
                onClick={() => setPreviewRoll(r.id)}
              >
                {t(r.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <div className="offset-breakdown-formula">
          <span>{t("offset.breakdownGlobal")} ({formatSignedMm(breakdown.global.xMm)}, {formatSignedMm(breakdown.global.yMm)})</span>
          <span>+ {t("offset.breakdownPrinter")} ({formatSignedMm(breakdown.printer.xMm)}, {formatSignedMm(breakdown.printer.yMm)})</span>
          <span>+ {t("offset.breakdownRoll")} ({formatSignedMm(breakdown.printerRoll.xMm)}, {formatSignedMm(breakdown.printerRoll.yMm)})</span>
          <span>+ {t("offset.breakdownMedia")} ({formatSignedMm(breakdown.media.xMm + breakdown.mediaRoll.xMm)}, {formatSignedMm(breakdown.media.yMm + breakdown.mediaRoll.yMm)})</span>
          <strong>
            = X {formatSignedMm(breakdown.totalMm.xMm)} mm · Y {formatSignedMm(breakdown.totalMm.yMm)} mm
          </strong>
        </div>
      </section>

      {feedback && (
        <p role="status" className={`offset-feedback ${feedback.kind}`}>
          {feedback.text}
        </p>
      )}

      <footer className="offset-footer">
        <div className="offset-footer-left">
          <button type="button" disabled={busy} onClick={handleImport}>
            <Upload size={14} /> {t("offset.importJson")}
          </button>
          <button type="button" disabled={busy} onClick={handleExport}>
            <Download size={14} /> {t("offset.exportJson")}
          </button>
          <button type="button" disabled={busy} onClick={handleReset}>
            <RotateCcw size={14} /> {t("offset.reset")}
          </button>
        </div>
        <div className="offset-footer-right">
          <button type="button" disabled={busy} onClick={onClose}>
            {t("offset.cancel")}
          </button>
          <button type="button" className="primary" disabled={busy} onClick={handleSave}>
            {t("offset.save")}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
