import { useEffect, useRef, useState } from "react";
import { addDestination, advanceLabel, discoverDestinations, cancelPrintJob, errorMessage, getPrintJob, isTauriRuntime, listDestinations, savePdf, submitPrintJob, type Destination, type Roll } from "../platform/commands";
import { buildPrintRun } from "../print/buildPrintRun";
import { exportPdf, rowWidth, type RecordData } from "../layout/resolveScene";
import type { DymoDocument } from "../document/schema";
import { printBlockers } from "../print/support";
import { resolveOffset, type OffsetConfig } from "../config/offsets";
import { useI18n } from "../i18n/I18nContext";

type TwinRoll = Exclude<Roll, "none">;

export function PrintSheet({ doc, records, preferredRoll, offsetConfig, onRollChange, onOpenOffsetConfig, onClose }: {
  doc: DymoDocument;
  records: RecordData[];
  preferredRoll: TwinRoll;
  offsetConfig: OffsetConfig;
  onRollChange: (roll: TwinRoll) => void;
  onOpenOffsetConfig: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [queues, setQueues] = useState<Destination[]>([]);
  const [printerMenuOpen, setPrinterMenuOpen] = useState(false);
  const [uri, setUri] = useState("");
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [id, setId] = useState("");
  const [copies, setCopies] = useState(1);
  const [first, setFirst] = useState(1);
  const [last, setLast] = useState(records.length || 1);
  const [busy, setBusy] = useState(true);
  const locked = useRef(false);
  const [job, setJob] = useState("");
  const [status, setStatus] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const queue = queues.find(item => item.id === id);
  const roll = queue?.rolls.includes(preferredRoll) ? preferredRoll : queue?.rolls[0] ?? "none";
  const blockers = printBlockers(roll, queue);
  const compatible = blockers.length === 0;
  const effectiveTransport = !isTauriRuntime() && queue?.transport === "local" ? "ipp" : queue?.transport;
  const resolvedOffset = resolveOffset(offsetConfig, {
    transport: effectiveTransport,
    printerId: queue?.id,
    roll,
    mediaId: doc.media.id,
  });

  useEffect(() => {
    let active = true;
    dialog.current?.showModal();
    listDestinations().then(found => {
      if (!active) return;
      setQueues(found);
      const initial = found[0];
      setId(initial?.id ?? "");
      keepRollFor(initial);
    }).catch(error => {
      if (active) setStatus(errorMessage(error));
    }).finally(() => {
      if (active) setBusy(false);
    });

    discoverDestinations().then(uris => {
      if (!active || !uris.length) return;
      uris.forEach(discoveredUri => {
        addDestination(discoveredUri).then(dest => {
          if (!active) return;
          setQueues(prev => {
            if (prev.some(existing => existing.id === dest.id)) return prev;
            const next = [...prev, dest].sort((a, b) => Number(b.online !== false) - Number(a.online !== false));
            return next;
          });
          setId(current => {
            if (current) return current;
            keepRollFor(dest);
            return dest.id;
          });
        }).catch(() => {
          // Ignore unreachable LAN printers during background discovery
        });
      });
    }).catch(() => {
      // Ignore mDNS errors during background discovery
    });

    return () => { active = false; };
  }, [doc.media.id]);

  // The roll chosen in the editor is the one printed. Only change it when the queue cannot feed it.
  function keepRollFor(destination: Destination | undefined) {
    if (destination && destination.rolls.length > 0 && !destination.rolls.includes(preferredRoll)) {
      const next = destination.defaultRoll ?? destination.rolls[0];
      if (next === "left" || next === "right") onRollChange(next);
    }
  }

  function selectQueue(destination: Destination | undefined) {
    setId(destination?.id ?? "");
    keepRollFor(destination);
  }

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setStatus("");
    try { await action(); }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "SUBMISSION_UNKNOWN") setUncertain(true);
      setStatus(errorMessage(error));
    } finally { locked.current = false; setBusy(false); }
  }
  const rowCount = records.length ? Math.max(0, Math.min(last, records.length) - Math.max(first, 1) + 1) : 1;
  const totalLabels = rowCount * Math.max(1, copies);
  function print(proof: boolean) {
    return run(async () => {
      const pdf = await exportPdf(
        doc,
        buildPrintRun(doc, records, copies, proof, first - 1, last),
        resolvedOffset.totalUm
      );
      const submitted = await submitPrintJob(id, roll, rowWidth(doc.media), doc.media.heightUm, pdf);
      setJob(submitted);
      setStatus(t("print.acceptedByCups", { job: submitted }));
    });
  }
  function exportRunPdf() {
    return run(async () => {
      const pdf = await exportPdf(doc, buildPrintRun(doc, records, copies, false, first - 1, last));
      if (await savePdf(doc.name, pdf)) setStatus(t("print.pdfExported"));
    });
  }
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} className="print-dialog">
    <div className="print-header">
      <h2>{t("print.title")}</h2>
      <span className="print-badge">{rowWidth(doc.media) / 1000} × {doc.media.heightUm / 1000} mm</span>
    </div>

    <div className="print-section">
      <div className="field-group">
        <span className="field-label">{t("print.printer")}</span>
        <div className="printer-dropdown">
          <button
            type="button"
            className="printer-trigger"
            aria-haspopup="listbox"
            aria-expanded={printerMenuOpen}
            disabled={!queues.length}
            onClick={() => setPrinterMenuOpen(open => !open)}
          >
            {queue && <span className={`status-dot ${queue.online === false ? "offline" : "online"}`} aria-hidden="true"/>}
            <span className="printer-trigger-text">
              {queue ? queue.label : (busy ? t("print.searchingQueues") : t("print.noQueues"))}
            </span>
            <span className="printer-chevron" aria-hidden="true">▾</span>
          </button>
          {printerMenuOpen && queues.length > 0 && (
            <ul className="printer-menu" role="listbox">
              {queues.map(item => (
                <li key={item.id} role="option" aria-selected={item.id === id}>
                  <button
                    type="button"
                    className={item.id === id ? "active" : undefined}
                    onClick={() => { selectQueue(item); setPrinterMenuOpen(false); }}
                  >
                    <span className={`status-dot ${item.online === false ? "offline" : "online"}`} aria-hidden="true"/>
                    <span className="printer-option-label">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="print-row-2">
        <div className="field-group">
          <span className="field-label">{t("print.roll")}</span>
          {queue && queue.rolls.includes("left") && queue.rolls.includes("right") ? (
            <div className="segmented-control" role="radiogroup" aria-label={t("print.roll")}>
              <button type="button" role="radio" aria-checked={roll === "left"} className={roll === "left" ? "active" : undefined} onClick={() => onRollChange("left")}>{t("print.rollLeft")}</button>
              <button type="button" role="radio" aria-checked={roll === "right"} className={roll === "right" ? "active" : undefined} onClick={() => onRollChange("right")}>{t("print.rollRight")}</button>
            </div>
          ) : (
            <select value={roll} disabled className="print-control">
              <option value={roll}>{roll === "left" ? t("print.rollLeft") : roll === "right" ? t("print.rollRight") : t("print.rollStandard")}</option>
            </select>
          )}
        </div>
        <label className="field-group">
          <span className="field-label">{t("print.copies")}</span>
          <input className="print-control" type="number" min={1} max={100} value={copies} onChange={event => setCopies(Number(event.target.value))}/>
        </label>
      </div>

      {!!records.length && (
        <div className="print-row-2">
          <label className="field-group">
            <span className="field-label">{t("print.firstRow")}</span>
            <input className="print-control" type="number" min={1} max={records.length} value={first} onChange={event => setFirst(Number(event.target.value))}/>
          </label>
          <label className="field-group">
            <span className="field-label">{t("print.lastRow")}</span>
            <input className="print-control" type="number" min={1} max={records.length} value={last} onChange={event => setLast(Number(event.target.value))}/>
          </label>
        </div>
      )}
    </div>

    <div className="print-disclosures">
      <div className="print-offset-card">
        <div className="print-offset-info">
          <span className="print-offset-title">{t("print.offsetTitle", { machine: resolvedOffset.machineName })}</span>
          <span className="print-offset-values">
            X {resolvedOffset.totalMm.xMm >= 0 ? `+${resolvedOffset.totalMm.xMm}` : resolvedOffset.totalMm.xMm} mm · Y {resolvedOffset.totalMm.yMm >= 0 ? `+${resolvedOffset.totalMm.yMm}` : resolvedOffset.totalMm.yMm} mm
          </span>
        </div>
        <button type="button" className="print-offset-btn" disabled={busy} onClick={onOpenOffsetConfig}>
          {t("print.configureOffsets")}
        </button>
      </div>

      <details className="print-disclosure">
        <summary><span>{t("print.addNetworkPrinter")}</span></summary>
        <form className="network-form disclosure-body" onSubmit={event => {
          event.preventDefault();
          run(async () => {
            const destination = await addDestination(uri);
            setQueues(current => [...current.filter(item => item.id !== destination.id), destination].sort((a, b) => Number(b.online !== false) - Number(a.online !== false)));
            selectQueue(destination);
          });
        }}>
          <label className="field-group">
            <span className="field-label">{t("print.ippAddress")}</span>
            <input className="print-control" value={uri} onChange={event => setUri(event.target.value)} list="network-printers" placeholder="ipp://raspberrypi.local:631/printers/..."/>
          </label>
          <datalist id="network-printers">{discovered.map(address => <option key={address} value={address}/>)}</datalist>
          <div className="object-actions"><button type="submit" disabled={busy || !uri.trim()}>{t("print.connect")}</button>
          <button type="button" disabled={busy} onClick={() => run(async () => {
            const addresses = await discoverDestinations();
            setDiscovered(addresses);
            if (!addresses.length) setStatus(t("print.noNetworkPrinters"));
            else { setUri(addresses[0]); setStatus(t("print.discoveredCount", { count: addresses.length })); }
          })}>{t("print.discover")}</button></div>
        </form>
      </details>
    </div>

    {!!blockers.length && !busy && <ul className="print-blockers" role="note">
      {blockers.map(blocker => <li key={blocker}>{t(blocker)}</li>)}
    </ul>}
    {status && <p role="status" className="notice">{status}</p>}
    {queue?.transport === "local" && queue.rolls.includes("left") && queue.rolls.includes("right") && <div className="print-utility-row">
      <button disabled={busy || uncertain} onClick={() => run(async () => {
        setJob(await advanceLabel(queue.id, roll));
        setStatus(t("print.advanceSent"));
      })}>{t("print.advanceLabel")}</button>
    </div>}
    {job && <div className="print-utility-row">
      <button disabled={busy} onClick={() => run(async () => setStatus(await getPrintJob(job)))}>{t("print.refreshStatus")}</button>
      <button disabled={busy} onClick={() => run(async () => { await cancelPrintJob(job); setStatus(t("print.cancelAccepted")); setJob(""); })}>{t("print.cancelJob")}</button>
    </div>}

    <div className="print-footer">
      <button className="print-btn-ghost" disabled={busy} onClick={exportRunPdf}>{t("print.exportPdf")}</button>
      <div className="print-footer-right">
        <button disabled={busy} onClick={onClose}>{t("print.close")}</button>
        <button disabled={busy || uncertain || !compatible} onClick={() => print(true)}>{t("print.printProof")}</button>
        <button className="primary" disabled={busy || uncertain || !compatible} onClick={() => print(false)}>
          {totalLabels > 1 ? t("print.printCount", { count: totalLabels }) : t("print.print")}
        </button>
      </div>
    </div>
  </dialog>;
}
