import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { AlignCenter, AlignHorizontalJustifyCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, Barcode, Bold, CalendarDays, Circle, ClipboardCopy, ClipboardPaste, Copy, Database, Eraser, Eye, FolderOpen, Hash, Image, Italic, Lock, Maximize2, Minus, Plus, Printer, QrCode, Redo2, Save, Scissors, Settings, Square, Type, Undo2 } from "lucide-react";
import { decodeDocument, encodeDocument } from "./document/codec";
import { barcodeTypes, fontFamilies, imageModes, newDocument, type DymoDocument, type LabelObject } from "./document/schema";
import { exportPdf, resolveScene, rowWidth, type RecordData } from "./layout/resolveScene";
import { processThermalImage } from "./layout/thermalImage";
import { buildPrintRun, layoutCell, usesFixedRow } from "./print/buildPrintRun";
import { errorMessage, getPlatformCapabilities, isTauriRuntime, openDocument, removeImageBackground, saveDocument, savePdf } from "./platform/commands";
import { importDataFile, importRecords } from "./data/importRecords";
import { importDymoDocument } from "./import/dymo";
import { designMedia } from "./layout/mediaGeometry";
import { MediaPicker } from "./editor/MediaPicker";
import templates from "./catalog/templates.json";
import { Canvas } from "./editor/Canvas";
import { PrintSheet } from "./editor/PrintSheet";
import { OffsetConfigDialog } from "./editor/OffsetConfigDialog";
import { useOffsetConfig } from "./config/useOffsetConfig";
import { useI18n } from "./i18n/I18nContext";
import type { TranslationKey } from "./i18n";
import "./App.css";

const tools = [
  ["text", "app.tools.text", Type, "app.tools.textDefault"],
  ["address", "app.tools.address", Type, "app.tools.addressDefault"],
  ["rectangle", "app.tools.rectangle", Square, ""],
  ["ellipse", "app.tools.ellipse", Circle, ""],
  ["line", "app.tools.line", Minus, ""],
  ["barcode", "app.tools.barcode", Barcode, "1234567890"],
  ["qr", "app.tools.qr", QrCode, "https://example.com"],
  ["counter", "app.tools.counter", Hash, "1"],
  ["dateTime", "app.tools.dateTime", CalendarDays, ""],
] as const;
type Tool = typeof tools[number][0];
const toolNameKeys: Record<string, TranslationKey> = {
  ...Object.fromEntries(tools.map(([id, labelKey]) => [id, labelKey])),
  image: "app.tools.image",
  shape: "app.tools.shape",
};
const emptyRecords: RecordData[] = [];
const fieldLabels: readonly ["xUm" | "yUm" | "widthUm" | "heightUm", "X" | "Y" | TranslationKey][] = [
  ["xUm", "X"],
  ["yUm", "Y"],
  ["widthUm", "app.inspector.width"],
  ["heightUm", "app.inspector.height"],
];
const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const barcodeLabels: Record<typeof barcodeTypes[number], string> = {
  code128: "Code 128", code39: "Code 39", ean13: "EAN-13", upca: "UPC-A", datamatrix: "DataMatrix",
};
const fontLabels: Record<typeof fontFamilies[number], string> = {
  sans: "Sans (Helvetica)", serif: "Serif (Times)", mono: "Monospace (Courier)",
};
const imageModeLabelKeys: Record<typeof imageModes[number], TranslationKey> = {
  dither: "app.inspector.imageMode.dither",
  threshold: "app.inspector.imageMode.threshold",
  grayscale: "app.inspector.imageMode.grayscale",
};

export default function App() {
  const { bcp47, t } = useI18n();
  const mm = useMemo(() => new Intl.NumberFormat(bcp47, { maximumFractionDigits: 2 }), [bcp47]);
  const [doc, setDoc] = useState(newDocument);
  const editingMedia = designMedia(doc);
  const [saved, setSaved] = useState(doc);
  const [selection, setSelection] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  function select(id: string) {
    setSelection(id);
    setSelectedIds(id ? [id] : []);
  }
  const selected = doc.objects.find(item => item.id === selection);
  const past = useRef<DymoDocument[]>([]);
  const future = useRef<DymoDocument[]>([]);
  const dragStart = useRef<DymoDocument | null>(null);
  const [clipboard, setClipboard] = useState<{ object: LabelObject; asset?: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [zoom, setZoom] = useState(1);
  const [preview, setPreview] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"language" | "offsets" | null>(null);
  const { config: offsetConfig, saveConfig: saveOffsetConfigState, resetConfig: resetOffsetConfigState } = useOffsetConfig();
  const [removingBg, setRemovingBg] = useState(false);
  const [supportsBackgroundRemoval, setSupportsBackgroundRemoval] = useState<boolean>(() => isTauriRuntime());
  useEffect(() => {
    let active = true;
    getPlatformCapabilities().then(caps => {
      if (active) setSupportsBackgroundRemoval(caps.supportsBackgroundRemoval);
    });
    return () => { active = false; };
  }, []);
  const [roll, setRoll] = useState<"left" | "right">("right");
  const [showData, setShowData] = useState(false);
  const records = doc.records ?? emptyRecords;
  function setRecords(records: RecordData[]) {
    if (records.length > 2000) throw new Error(t("app.error.maxRecords"));
    commit({ ...doc, records });
  }
  const [recordIndex, setRecordIndex] = useState(0);
  const [dataText, setDataText] = useState("");
  const imageInput = useRef<HTMLInputElement>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const insertMenu = useRef<HTMLDetailsElement>(null);
  const [thermalImages, setThermalImages] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    const imageObjects = doc.objects.filter(item => item.kind === "image" && item.assetId && doc.assets[item.assetId]);
    if (!imageObjects.length) { setThermalImages({}); return; }
    Promise.all(imageObjects.map(async item => [item.id, await processThermalImage(doc.assets[item.assetId!], item)] as const))
      .then(entries => { if (active) setThermalImages(Object.fromEntries(entries)); });
    return () => { active = false; };
  }, [doc.objects, doc.assets]);
  const scene = useMemo(() => resolveScene(doc, records[recordIndex], recordIndex).map(item =>
    item.kind === "image" && thermalImages[item.id] ? { ...item, image: thermalImages[item.id] } : item
  ), [doc, records, recordIndex, thermalImages]);

  const previewRow = useMemo(() => {
    if (!preview) return Array.from({ length: doc.media.columns }, (_, column) => layoutCell(doc, scene, column));
    if (usesFixedRow(doc, records)) {
      return buildPrintRun(doc, records, 1, true)[0].map(cell =>
        cell ? cell.map(item => item.kind === "image" && thermalImages[item.id] ? { ...item, image: thermalImages[item.id] } : item) : null
      );
    }
    const start = records.length ? Math.floor(recordIndex / doc.media.columns) * doc.media.columns : 0;
    const clock = new Date();
    return Array.from({ length: doc.media.columns }, (_, column) => {
      const index = start + column;
      if (index >= Math.max(records.length, 1)) return null;
      return layoutCell(doc, resolveScene(doc, records[index], index, clock).map(item =>
        item.kind === "image" && thermalImages[item.id] ? { ...item, image: thermalImages[item.id] } : item
      ), column, true);
    });
  }, [doc, records, recordIndex, preview, scene, thermalImages]);
  function commit(next: DymoDocument) {
    past.current = [...past.current.slice(-99), doc];
    future.current = [];
    setDoc(next);
  }
  function undo() {
    const previous = past.current.pop();
    if (previous) { future.current.push(doc); setDoc(previous); }
  }
  function redo() {
    const next = future.current.pop();
    if (next) { past.current.push(doc); setDoc(next); }
  }
  function replace(next: DymoDocument) {
    setDoc(next); setSaved(next); select(""); past.current = []; future.current = [];
    setRecordIndex(0); setDataText(""); setImportWarnings([]); setNotice("");
  }
  function discard() { return doc === saved || window.confirm(t("app.confirm.discard")); }
  function updateObject(change: Partial<LabelObject>) {
    if (!selected) return;
    commit({ ...doc, objects: doc.objects.map(item => item.id === selected.id ? { ...item, ...change } : item) });
  }
  async function action(run: () => Promise<void>) {
    setNotice("");
    try { await run(); } catch (error) { setNotice(errorMessage(error)); }
  }
  function open() {
    if (!discard()) return;
    return action(async () => {
      const opened = await openDocument();
      if (!opened) return;
      const bytes = new Uint8Array(opened.bytes);
      if (opened.extension === "dymo" || opened.extension === "label") {
        const result = importDymoDocument(bytes);
        replace(result.document);
        setImportWarnings(result.warnings);
        setNotice(t("app.notice.dymoImported"));
      } else {
        replace(decodeDocument(new TextDecoder().decode(bytes)));
      }
    });
  }
  function save() {
    return action(async () => { if (await saveDocument(doc.name, encodeDocument(doc))) { setSaved(doc); setNotice(t("app.notice.saved")); } });
  }
  function pdf() {
    return action(async () => {
      const bytes = await exportPdf(doc, buildPrintRun(doc, records, 1));
      if (await savePdf(doc.name, bytes)) setNotice(t("app.notice.pdfExported"));
    });
  }
  function insert(tool: Tool | "image", asset?: string, value?: string) {
    if (insertMenu.current) insertMenu.current.open = false;
    const rectangle = tool === "rectangle" || tool === "ellipse";
    const id = crypto.randomUUID();
    const rawDefault = tools.find(([kind]) => kind === tool)?.[3] ?? "";
    const resolvedDefault = rawDefault === "app.tools.textDefault" || rawDefault === "app.tools.addressDefault"
      ? t(rawDefault)
      : rawDefault;
    const item: LabelObject = {
      id, kind: rectangle ? "shape" : tool, shape: rectangle ? tool : undefined, locked: false, rotationDeg: 0,
      xUm: 2000, yUm: 2000, widthUm: Math.max(100, editingMedia.widthUm - 4000), heightUm: Math.max(100, Math.min(editingMedia.heightUm - 4000, tool === "qr" || asset ? 18000 : 9000)),
      fontUm: 3000, value: value ?? resolvedDefault, assetId: asset ? id : undefined,
    };
    commit({ ...doc, objects: [...doc.objects, item], assets: asset ? { ...doc.assets, [id]: asset } : doc.assets });
    select(id);
  }
  function drag(id: string, dx: number, dy: number, column: number, done: boolean) {
    const original = dragStart.current ?? doc;
    if (!done) dragStart.current = original;
    const originalObject = original.objects.find(item => item.id === id);
    if (!originalObject) return;
    const changedColumn = column !== Math.min(originalObject.column ?? 0, original.media.columns - 1);
    if (!dragStart.current && done && !dx && !dy && !changedColumn) return;
    const next = { ...original, objects: original.objects.map(item => item.id === id ? { ...item, xUm: item.xUm + dx, yUm: item.yUm + dy, column: changedColumn ? column : item.column } : item) };
    if (done) {
      if (dx || dy || changedColumn) { past.current = [...past.current.slice(-99), original]; future.current = []; }
      else { setDoc(original); dragStart.current = null; return; }
      dragStart.current = null;
    }
    setDoc(next);
  }
  function cancelDrag() {
    if (dragStart.current) { setDoc(dragStart.current); dragStart.current = null; }
  }
  function resizeObject(id: string, xUm: number, yUm: number, widthUm: number, heightUm: number, done: boolean) {
    const original = dragStart.current ?? doc;
    if (!done) dragStart.current = original;
    const next = { ...original, objects: original.objects.map(item => item.id === id ? { ...item, xUm, yUm, widthUm, heightUm } : item) };
    if (done) {
      past.current = [...past.current.slice(-99), original];
      future.current = [];
      dragStart.current = null;
    }
    setDoc(next);
  }
  function duplicate() {
    if (!selected) return;
    const id = crypto.randomUUID();
    const copy: LabelObject = { ...selected, id, locked: false, xUm: selected.xUm + 1000, yUm: selected.yUm + 1000 };
    commit({ ...doc, objects: [...doc.objects, copy] });
    select(id);
  }
  function copySelected() {
    if (!selected) return;
    setClipboard({ object: { ...selected }, asset: selected.assetId ? doc.assets[selected.assetId] : undefined });
    setNotice(t("app.notice.copied"));
  }
  function cutSelected() {
    if (!selected || selected.locked) return;
    setClipboard({ object: { ...selected }, asset: selected.assetId ? doc.assets[selected.assetId] : undefined });
    commit({ ...doc, objects: doc.objects.filter(item => item.id !== selected.id) });
    select("");
    setNotice(t("app.notice.cut"));
  }
  function pasteClipboard() {
    if (!clipboard) return;
    const id = crypto.randomUUID();
    const assetId = clipboard.asset ? id : clipboard.object.assetId;
    const pasted: LabelObject = { ...clipboard.object, id, locked: false, assetId, xUm: clipboard.object.xUm + 1000, yUm: clipboard.object.yUm + 1000 };
    const assets = clipboard.asset ? { ...doc.assets, [id]: clipboard.asset } : doc.assets;
    commit({ ...doc, objects: [...doc.objects, pasted], assets });
    select(id);
  }
  function alignSelected(mode: "centerX" | "centerY" | "fit") {
    if (!selected || selected.locked) return;
    if (mode === "centerX") updateObject({ xUm: Math.round((editingMedia.widthUm - selected.widthUm) / 2) });
    else if (mode === "centerY") updateObject({ yUm: Math.round((editingMedia.heightUm - selected.heightUm) / 2) });
    else updateObject({ xUm: 1000, yUm: 1000, widthUm: Math.max(1000, editingMedia.widthUm - 2000), heightUm: Math.max(1000, editingMedia.heightUm - 2000) });
  }
  function remove() {
    const ids = new Set(selectedIds.length ? selectedIds : selected ? [selected.id] : []);
    if (!ids.size) return;
    const remaining = doc.objects.filter(item => !(ids.has(item.id) && !item.locked));
    if (remaining.length !== doc.objects.length) {
      commit({ ...doc, objects: remaining });
      select("");
    }
  }
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (printing || settingsTab) return;
      const key = event.key.toLowerCase();
      if (key === "escape") { cancelDrag(); return; }
      if (event.metaKey || event.ctrlKey) {
        const inInput = event.target instanceof HTMLElement && event.target.matches("input,textarea");
        const commands: Record<string, () => void> = {
          n: () => { if (discard()) replace(newDocument()); },
          o: open,
          s: save,
          p: () => setPrinting(true),
          "0": () => setZoom(1),
          "=": () => setZoom(z => zoomSteps.find(step => step > z) ?? z),
          "+": () => setZoom(z => zoomSteps.find(step => step > z) ?? z),
          "-": () => setZoom(z => [...zoomSteps].reverse().find(step => step < z) ?? z),
        };
        if (key === "a" && !inInput) {
          event.preventDefault();
          if (!preview && doc.objects.length) {
            const all = doc.objects.map(item => item.id);
            setSelectedIds(all);
            setSelection(all[0]);
            setNotice(all.length > 1 ? t("app.notice.selectedMultiple", { count: all.length }) : "");
          }
          return;
        }
        if (key === "e" && event.shiftKey) { event.preventDefault(); pdf(); return; }
        if (key === "c" && !inInput && selected) { event.preventDefault(); copySelected(); return; }
        if (key === "x" && !inInput && selected && !selected.locked) { event.preventDefault(); cutSelected(); return; }
        if (key === "v" && !inInput && clipboard) { event.preventDefault(); pasteClipboard(); return; }
        if (key === "d" && !inInput && selected) { event.preventDefault(); duplicate(); return; }
        if (key === "z" && !inInput) {
          event.preventDefault(); if (event.shiftKey) redo(); else undo();
        } else if (commands[key]) { event.preventDefault(); commands[key](); }
        return;
      }
      if ((!selected && !selectedIds.length) || (event.target instanceof HTMLElement && event.target.matches("input,textarea,select"))) return;
      if (key === "delete" || key === "backspace") { event.preventDefault(); remove(); return; }
      const deltas: Record<string, [number, number]> = { arrowup: [0,-1], arrowdown: [0,1], arrowleft: [-1,0], arrowright: [1,0] };
      if (deltas[key]) {
        event.preventDefault();
        const [x,y] = deltas[key];
        const distance = event.shiftKey ? 1000 : 100;
        const ids = new Set(selectedIds.length ? selectedIds : selected ? [selected.id] : []);
        commit({
          ...doc,
          objects: doc.objects.map(item => ids.has(item.id) && !item.locked
            ? { ...item, xUm: item.xUm + x * distance, yUm: item.yUm + y * distance }
            : item),
        });
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  async function loadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png","image/jpeg"].includes(file.type) || file.size > 5 * 1024 * 1024) { setNotice(t("app.notice.imageLimit")); return; }
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") insert("image", reader.result); };
    reader.onerror = () => setNotice(t("app.notice.imageReadError"));
    reader.readAsDataURL(file);
  }
  function mediaChange(change: Partial<DymoDocument["media"]>) {
    commit({ ...doc, media: { ...doc.media, ...change, id: "custom" } });
  }
  function order(direction: number) {
    const index = doc.objects.findIndex(item => item.id === selection);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= doc.objects.length) return;
    const objects = [...doc.objects];
    [objects[index], objects[target]] = [objects[target], objects[index]];
    commit({ ...doc, objects });
  }

  return <main className="workspace">
    <header className="toolbar">
      <div className="file-tools">
        <button title={t("app.toolbar.newTitle")} aria-label={t("app.toolbar.new")} onClick={() => { if (discard()) replace(newDocument()); }}><Plus size={17}/></button>
        <button title={t("app.toolbar.openTitle")} aria-label={t("app.toolbar.open")} onClick={open}><FolderOpen size={17}/></button>
        <button title={t("app.toolbar.saveTitle")} aria-label={t("app.toolbar.save")} onClick={save}><Save size={17}/></button>
      </div>
      <div className="document-title">
        <input aria-label={t("app.toolbar.projectName")} value={doc.name} maxLength={200} onChange={event => commit({ ...doc, name: event.target.value })}/>
        <span>{doc === saved ? t("app.status.project") : t("app.status.modified")}</span>
      </div>
      <div className="main-tools">
        <button title={t("app.toolbar.undoTitle")} aria-label={t("app.toolbar.undo")} disabled={!past.current.length} onClick={undo}><Undo2 size={17}/></button>
        <button title={t("app.toolbar.redoTitle")} aria-label={t("app.toolbar.redo")} disabled={!future.current.length} onClick={redo}><Redo2 size={17}/></button>
        <details ref={insertMenu} className="insert-menu"><summary><Plus size={16}/> {t("app.toolbar.insert")}</summary>
          <div className="popover">{tools.map(([id, labelKey, Icon]) => <button key={id} onClick={() => insert(id)}><Icon size={16}/>{t(labelKey)}</button>)}
            <button onClick={() => { if (insertMenu.current) insertMenu.current.open = false; imageInput.current?.click(); }}><Image size={16}/>{t("app.tools.image")}</button>
            <div className="popover-divider">{t("app.toolbar.quickTemplates")}</div>
            {templates.map(template => <button key={template.id} onClick={() => insert(template.kind as Tool, undefined, template.text)}>{template.name}</button>)}
          </div>
        </details>
        <button aria-pressed={showData} onClick={() => setShowData(!showData)}><Database size={16}/> {t("app.toolbar.data")}{records.length ? ` (${records.length})` : ""}</button>
        <button aria-pressed={preview} onClick={() => setPreview(!preview)}><Eye size={16}/> {t("app.toolbar.preview")}</button>
        <button title={t("app.toolbar.settings")} aria-label={t("app.toolbar.settings")} onClick={() => setSettingsTab("language")}><Settings size={16}/> {t("app.toolbar.settings")}</button>
        <button className="primary" onClick={() => setPrinting(true)}><Printer size={16}/> {t("app.toolbar.print")}</button>
      </div>
    </header>
    <section className="workarea">
      <div className="board">
        <div className="stage">
          {!doc.objects.length && !preview && <button className="empty-add" onClick={() => insert("text")}><Plus size={15}/> {t("app.stage.addText")}</button>}
          <Canvas media={editingMedia} rows={previewRow}
            selected={preview ? undefined : selection} selectedIds={preview ? undefined : selectedIds} zoom={zoom} onSelect={preview ? undefined : select} onDrag={drag} onResize={resizeObject} onCancel={cancelDrag}/>
        </div>
        <footer className="statusbar"><span>{mm.format(editingMedia.widthUm / 1000)} × {mm.format(editingMedia.heightUm / 1000)} mm{doc.media.columns > 1 && ` · ${t("app.statusbar.multiLabel", { count: doc.media.columns, width: mm.format(rowWidth(editingMedia) / 1000) })}`}</span>
          <span role="status">{notice || scene.find(item => item.issue)?.issue}</span>
          <label>{t("app.statusbar.zoom")} <select value={zoom} onChange={event => setZoom(Number(event.target.value))}>{zoomSteps.map(value => <option key={value} value={value}>{value * 100}%</option>)}</select></label></footer>
      </div>
      <aside className="inspector" aria-label={t("app.inspector.ariaLabel")}>
        <div className="panel-title"><h2>{selected && !preview ? t("app.inspector.object") : t("app.inspector.label")}</h2></div>
        {importWarnings.length > 0 && <section className="properties"><h3>{t("app.inspector.dymoImport")}</h3><ul>{importWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></section>}
        {showData && <section className="properties">
          <div className="section-head"><h3>{t("app.inspector.dataCount", { count: records.length })}</h3>
            {!!records.length && <button type="button" onClick={() => { setRecords([]); setRecordIndex(0); setDataText(""); }}>{t("app.inspector.clear")}</button>}
          </div>
          <label>{t("app.inspector.loadFile")}<input type="file" accept=".csv,.tsv,.xlsx,.vcf,.vcard" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) action(async () => { setRecords(await importDataFile(file)); setRecordIndex(0); });
          }}/></label>
          <details className="inline-details"><summary>{t("app.inspector.pasteCsv")}</summary>
            <textarea rows={3} value={dataText} onChange={event => setDataText(event.target.value)}/>
            <button type="button" onClick={() => action(async () => { setRecords(importRecords(dataText)); setRecordIndex(0); })}>{t("app.inspector.loadText")}</button>
          </details>
          {!!records.length && <label>{t("app.inspector.record")} <select value={recordIndex} onChange={event => setRecordIndex(Number(event.target.value))}>
            {records.map((_, index) => <option key={index} value={index}>{index + 1}</option>)}</select></label>}
          {!!records.length && <small>{Object.keys(records[0]).map(field => `{{${field}}}`).join(" · ")}</small>}
        </section>}
        {selected && !preview ? <section className="properties">
          {!["image","shape","line"].includes(selected.kind) && <label>{t("app.inspector.content")}<textarea rows={3} value={selected.value} disabled={selected.locked} onChange={event => updateObject({ value: event.target.value })}/></label>}
          {selected.kind === "barcode" && <label>{t("app.inspector.symbology")}<select value={selected.barcodeType ?? "code128"} disabled={selected.locked} onChange={event => updateObject({ barcodeType: event.target.value as LabelObject["barcodeType"] })}>
            {barcodeTypes.map(type => <option key={type} value={type}>{barcodeLabels[type]}</option>)}
          </select></label>}
          {selected.kind === "image" && <div className="thermal-controls">
            <div className="section-head"><h3>{t("app.inspector.thermalTitle")}</h3>
              <button type="button" disabled={selected.locked} onClick={() => updateObject({ imageMode: "dither", brightness: 0, contrast: 0, blackLevel: 128, ditherDpi: 300, invert: false })}>{t("app.inspector.reset")}</button>
            </div>
            {supportsBackgroundRemoval && (
            <button type="button" disabled={selected.locked || removingBg || !selected.assetId || !doc.assets[selected.assetId]}
              onClick={async () => {
                const src = selected.assetId ? doc.assets[selected.assetId] : undefined;
                if (!src) return;
                setRemovingBg(true);
                setNotice(t("app.notice.removingBg"));
                try {
                  const comma = src.indexOf(",");
                  if (comma === -1) throw new Error(t("app.notice.invalidImage"));
                  const binary = atob(src.slice(comma + 1));
                  const inputBytes = new Uint8Array(binary.length);
                  for (let i = 0; i < binary.length; i += 1) inputBytes[i] = binary.charCodeAt(i);
                  const outBytes = await removeImageBackground(inputBytes);
                  let outBinary = "";
                  for (let i = 0; i < outBytes.length; i += 0x8000) {
                    outBinary += String.fromCharCode(...outBytes.slice(i, i + 0x8000));
                  }
                  const dataUrl = `data:image/png;base64,${btoa(outBinary)}`;
                  const newAssetId = crypto.randomUUID();
                  commit({
                    ...doc,
                    assets: { ...doc.assets, [newAssetId]: dataUrl },
                    objects: doc.objects.map(item => item.id === selected.id ? { ...item, assetId: newAssetId } : item),
                  });
                  setNotice(t("app.notice.bgRemoved"));
                } catch (error) {
                  setNotice(errorMessage(error));
                } finally {
                  setRemovingBg(false);
                }
              }}><Eraser size={14}/> {removingBg ? t("app.inspector.removingBg") : t("app.inspector.removeBg")}</button>
            )}
            <label>{t("app.inspector.mode")}<select value={selected.imageMode ?? "dither"} disabled={selected.locked} onChange={event => updateObject({ imageMode: event.target.value as LabelObject["imageMode"] })}>
              {imageModes.map(mode => <option key={mode} value={mode}>{t(imageModeLabelKeys[mode])}</option>)}
            </select></label>
            {(selected.imageMode ?? "dither") === "dither" && <label className="slider-label"><span>{t("app.inspector.dotDensity")}</span><small>{selected.ditherDpi ?? 300} DPI</small>
              <input type="range" min={75} max={600} step={25} value={selected.ditherDpi ?? 300} disabled={selected.locked} onChange={event => updateObject({ ditherDpi: Number(event.target.value) })}/>
            </label>}
            <label className="slider-label"><span>{t("app.inspector.brightness")}</span><small>{selected.brightness ?? 0}</small>
              <input type="range" min={-100} max={100} value={selected.brightness ?? 0} disabled={selected.locked} onChange={event => updateObject({ brightness: Number(event.target.value) })}/>
            </label>
            <label className="slider-label"><span>{t("app.inspector.contrast")}</span><small>{selected.contrast ?? 0}</small>
              <input type="range" min={-100} max={100} value={selected.contrast ?? 0} disabled={selected.locked} onChange={event => updateObject({ contrast: Number(event.target.value) })}/>
            </label>
            <label className="slider-label"><span>{t("app.inspector.blackLevel")}</span><small>{selected.blackLevel ?? 128}</small>
              <input type="range" min={0} max={255} value={selected.blackLevel ?? 128} disabled={selected.locked} onChange={event => updateObject({ blackLevel: Number(event.target.value) })}/>
            </label>
            <label className="check"><input type="checkbox" checked={Boolean(selected.invert)} disabled={selected.locked} onChange={event => updateObject({ invert: event.target.checked })}/> {t("app.inspector.invertBw")}</label>
          </div>}
          {["text","address","counter","dateTime"].includes(selected.kind) && <>
            <label>{t("app.inspector.font")}<select value={selected.fontFamily ?? "sans"} disabled={selected.locked} onChange={event => updateObject({ fontFamily: event.target.value as LabelObject["fontFamily"] })}>
              {fontFamilies.map(family => <option key={family} value={family}>{fontLabels[family]}</option>)}
            </select></label>
            <div className="style-row">
              <button type="button" title={t("app.inspector.bold")} aria-label={t("app.inspector.bold")} aria-pressed={selected.fontWeight === "bold"} disabled={selected.locked}
                onClick={() => updateObject({ fontWeight: selected.fontWeight === "bold" ? "normal" : "bold" })}><Bold size={15}/></button>
              <button type="button" title={t("app.inspector.italic")} aria-label={t("app.inspector.italic")} aria-pressed={selected.fontStyle === "italic"} disabled={selected.locked}
                onClick={() => updateObject({ fontStyle: selected.fontStyle === "italic" ? "normal" : "italic" })}><Italic size={15}/></button>
              <button type="button" title={t("app.inspector.alignLeft")} aria-label={t("app.inspector.alignLeft")} aria-pressed={(selected.textAlign ?? "left") === "left"} disabled={selected.locked}
                onClick={() => updateObject({ textAlign: "left" })}><AlignLeft size={15}/></button>
              <button type="button" title={t("app.inspector.alignCenter")} aria-label={t("app.inspector.alignCenter")} aria-pressed={selected.textAlign === "center"} disabled={selected.locked}
                onClick={() => updateObject({ textAlign: "center" })}><AlignCenter size={15}/></button>
              <button type="button" title={t("app.inspector.alignRight")} aria-label={t("app.inspector.alignRight")} aria-pressed={selected.textAlign === "right"} disabled={selected.locked}
                onClick={() => updateObject({ textAlign: "right" })}><AlignRight size={15}/></button>
            </div>
          </>}
          <div className="style-row">
            <button type="button" title={t("app.inspector.centerX")} aria-label={t("app.inspector.centerX")} disabled={selected.locked} onClick={() => alignSelected("centerX")}><AlignHorizontalJustifyCenter size={15}/></button>
            <button type="button" title={t("app.inspector.centerY")} aria-label={t("app.inspector.centerY")} disabled={selected.locked} onClick={() => alignSelected("centerY")}><AlignVerticalJustifyCenter size={15}/></button>
            <button type="button" title={t("app.inspector.fitMedia")} aria-label={t("app.inspector.fitMedia")} disabled={selected.locked} onClick={() => alignSelected("fit")}><Maximize2 size={15}/></button>
            <button type="button" title={t("app.inspector.copyTitle")} aria-label={t("app.inspector.copy")} onClick={copySelected}><ClipboardCopy size={15}/></button>
            <button type="button" title={t("app.inspector.cutTitle")} aria-label={t("app.inspector.cut")} disabled={selected.locked} onClick={cutSelected}><Scissors size={15}/></button>
            <button type="button" title={t("app.inspector.pasteTitle")} aria-label={t("app.inspector.paste")} disabled={!clipboard} onClick={pasteClipboard}><ClipboardPaste size={15}/></button>
            <button type="button" title={t("app.inspector.duplicateTitle")} aria-label={t("app.inspector.duplicate")} onClick={duplicate}><Copy size={15}/></button>
          </div>
          <div className="form-grid">{fieldLabels.map(([key, title]) => <label key={key}>{title === "X" || title === "Y" ? title : t(title)} (mm)<input type="number" step={0.1} min={key.endsWith("Um") && (key === "widthUm" || key === "heightUm") ? 0.1 : -1000} max={1000}
            value={selected[key] / 1000} disabled={selected.locked} onChange={event => {
              const value = event.target.valueAsNumber;
              if (Number.isFinite(value) && value <= 1000 && value >= ((key === "widthUm" || key === "heightUm") ? 0.1 : -1000)) updateObject({ [key]: Math.round(value * 1000) });
            }}/></label>)}
            <label>{t("app.inspector.rotation")}<input type="number" value={selected.rotationDeg} disabled={selected.locked} onChange={event => updateObject({ rotationDeg: Number(event.target.value) })}/></label>
            {["text","address","counter","dateTime"].includes(selected.kind) && <label>{t("app.inspector.textSize")}<input type="number" step={0.1} min={0.1} max={1000} value={selected.fontUm / 1000} disabled={selected.locked} onChange={event => {
              const value = event.target.valueAsNumber;
              if (value >= 0.1 && value <= 1000) updateObject({ fontUm: Math.round(value * 1000) });
            }}/></label>}
          </div>
          <label className="check"><input type="checkbox" checked={selected.locked} onChange={event => updateObject({ locked: event.target.checked })}/> {t("app.inspector.lock")}</label>
          <div className="object-actions"><button disabled={selected.locked} onClick={() => order(-1)}>{t("app.inspector.sendBackward")}</button><button disabled={selected.locked} onClick={() => order(1)}>{t("app.inspector.bringForward")}</button><button disabled={selected.locked} onClick={remove}>{t("app.inspector.delete")}</button></div>
        </section> : <section className="properties">
          <MediaPicker media={doc.media} onChange={media => commit({ ...doc, media })}/>
          <button type="button" aria-pressed={doc.orientation === "rotated"} onClick={() =>
            commit({ ...doc, orientation: doc.orientation === "rotated" ? "native" : "rotated" })}>
            {t("app.inspector.rotateLabel90")}
          </button>
          <div className="form-grid">
            {([["widthUm", "app.inspector.width"], ["heightUm", "app.inspector.height"], ["columnGapUm", "app.inspector.columnGap"]] as const).map(([field, labelKey]) => <label key={field}>{t(labelKey)} (mm)<input type="number" step={0.1} min={field === "columnGapUm" ? 0 : 0.1} max={1000} value={doc.media[field] / 1000} onChange={event => {
              const value = event.target.valueAsNumber;
              if (value >= (field === "columnGapUm" ? 0 : 0.1) && value <= 1000) mediaChange({ [field]: Math.round(value * 1000) });
            }}/></label>)}
            <label>{t("app.inspector.columns")}<select value={doc.media.columns} onChange={event => mediaChange({ columns: Number(event.target.value) })}>
              {[1,2,3,4,5,6,7,8].map(n => <option key={n}>{n}</option>)}</select></label>
          </div>
          <label>{t("app.inspector.shape")}<select value={doc.media.shape} onChange={event => mediaChange({ shape: event.target.value === "ellipse" ? "ellipse" : "rectangle" })}>
            <option value="rectangle">{t("app.inspector.shapeRectangle")}</option><option value="ellipse">{t("app.inspector.shapeEllipse")}</option></select></label>
        </section>}
        <section className="layers"><h3>{t("app.inspector.layers")}</h3>
          {!doc.objects.length && <p>{t("app.inspector.emptyLabel")}</p>}
          {[...doc.objects].reverse().map(object => <button key={object.id} aria-pressed={selection === object.id} onClick={() => { setPreview(false); select(object.id); }}>
            <span>{toolNameKeys[object.kind] ? t(toolNameKeys[object.kind]) : object.kind}{object.locked && <Lock size={12}/>}</span><small>{object.value.split("\n")[0]}</small></button>)}
        </section>
      </aside>
    </section>
    <input ref={imageInput} type="file" accept="image/png,image/jpeg" hidden onChange={loadImage}/>
    {printing && <PrintSheet doc={doc} records={records} preferredRoll={roll} offsetConfig={offsetConfig} onRollChange={setRoll} onOpenOffsetConfig={() => setSettingsTab("offsets")} onClose={() => setPrinting(false)}/>}
    {settingsTab && (
      <OffsetConfigDialog
        initialTab={settingsTab}
        config={offsetConfig}
        currentMediaId={doc.media.id}
        preferredRoll={roll}
        onSave={saveOffsetConfigState}
        onReset={resetOffsetConfigState}
        onClose={() => setSettingsTab(null)}
      />
    )}
  </main>;
}
