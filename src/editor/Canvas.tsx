import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { contentBounds, snapAxis } from "./snap";
import { MediaOutline } from "./MediaOutline";
import type { DymoDocument } from "../document/schema";
import { rowWidth, type SceneObject } from "../layout/resolveScene";

type Handle = "nw" | "ne" | "sw" | "se";

type Props = {
  media: DymoDocument["media"];
  rows: (SceneObject[] | null)[];
  selected?: string;
  selectedIds?: string[];
  onSelect?: (id: string) => void;
  onDrag?: (id: string, dx: number, dy: number, column: number, done: boolean) => void;
  onResize?: (id: string, xUm: number, yUm: number, widthUm: number, heightUm: number, done: boolean) => void;
  onCancel?: () => void;
  zoom: number;
};

const fontStacks: Record<string, string> = {
  sans: "Helvetica, Arial, sans-serif",
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", Menlo, monospace',
};

export function Canvas({ media, rows, selected, selectedIds, onSelect, onDrag, onResize, onCancel, zoom }: Props) {
  const clip = useId();
  const svg = useRef<SVGSVGElement>(null);
  const width = rowWidth(media);
  const height = media.heightUm;
  const pitch = media.widthUm + media.columnGapUm;
  const [guides, setGuides] = useState<{ column: number; x?: number; y?: number }>();
  const drag = useRef<{
    object: SceneObject; column: number; x: number; y: number; scale: number; pointer: number;
    bounds: ReturnType<typeof contentBounds>;
    targets: { x: number[]; y: number[] }[];
  } | null>(null);
  const resize = useRef<{
    object: SceneObject; handle: Handle; x: number; y: number; scale: number; pointer: number;
  } | null>(null);
  function clearDrag() {
    drag.current = null;
    resize.current = null;
    setGuides(undefined);
  }
  useEffect(() => {
    function stop(event: KeyboardEvent) {
      if (event.key !== "Escape" || (!drag.current && !resize.current)) return;
      const pointer = drag.current?.pointer ?? resize.current?.pointer;
      clearDrag();
      if (pointer !== undefined && svg.current?.hasPointerCapture(pointer)) svg.current.releasePointerCapture(pointer);
    }
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, []);
  function startResize(event: PointerEvent<SVGRectElement>, object: SceneObject, handle: Handle) {
    if (!onResize || object.locked || event.button !== 0 || drag.current || resize.current) return;
    event.stopPropagation();
    const surface = svg.current;
    const scale = surface?.getScreenCTM()?.a;
    if (!surface || !scale) return;
    resize.current = { object, handle, x: event.clientX, y: event.clientY, scale, pointer: event.pointerId };
    surface.setPointerCapture(event.pointerId);
  }
  function start(event: PointerEvent<SVGGElement>, object: SceneObject, column: number) {
    if (!onSelect || event.button !== 0 || drag.current) return;
    event.stopPropagation();
    onSelect(object.id);
    const surface = svg.current;
    if (object.locked || !onDrag || !surface) return;
    const scale = surface.getScreenCTM()?.a;
    const content = surface.querySelector<SVGGElement>(`[data-content][data-id="${CSS.escape(object.id)}"][data-column="${column}"]`);
    if (!scale || !content) return;
    const targets = rows.map(() => ({ x: [0, media.widthUm / 2, media.widthUm], y: [0, height / 2, height] }));
    for (const element of surface.querySelectorAll<SVGGElement>("[data-content]")) {
      if (element === content) continue;
      const target = targets[Number(element.dataset.column)];
      const bounds = contentBounds(element, Number(element.dataset.rotation));
      target.x.push(...bounds.x.map(anchor => anchor + Number(element.dataset.x)));
      target.y.push(...bounds.y.map(anchor => anchor + Number(element.dataset.y)));
    }
    drag.current = { object, column, x: event.clientX, y: event.clientY, scale, pointer: event.pointerId,
      bounds: contentBounds(content, object.rotationDeg), targets };
    surface.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<SVGSVGElement>, done: boolean) {
    const activeResize = resize.current;
    if (activeResize?.pointer === event.pointerId) {
      const { object, handle, x, y, scale } = activeResize;
      const dx = Math.round((event.clientX - x) / scale);
      const dy = Math.round((event.clientY - y) / scale);
      let nextX = object.xUm;
      let nextY = object.yUm;
      let nextW = object.widthUm;
      let nextH = object.heightUm;
      if (handle.includes("e")) nextW = Math.max(1000, object.widthUm + dx);
      if (handle.includes("s")) nextH = Math.max(1000, object.heightUm + dy);
      if (handle.includes("w")) {
        nextW = Math.max(1000, object.widthUm - dx);
        nextX = object.xUm + (object.widthUm - nextW);
      }
      if (handle.includes("n")) {
        nextH = Math.max(1000, object.heightUm - dy);
        nextY = object.yUm + (object.heightUm - nextH);
      }
      if (done) clearDrag();
      onResize?.(object.id, nextX, nextY, nextW, nextH, done);
      return;
    }
    const active = drag.current;
    if (active?.pointer !== event.pointerId) return;
    const { object, column, x, y, scale, bounds, targets } = active;
    const dx = (event.clientX - x) / scale;
    const dy = (event.clientY - y) / scale;
    if (!dx && !dy) {
      if (done) clearDrag();
      else setGuides(undefined);
      onDrag?.(object.id, 0, 0, column, done);
      return;
    }
    const globalX = object.xUm + column * pitch + dx;
    const center = globalX + bounds.x[1];
    // Choose the stock cell containing the content's center, splitting gaps at their midpoint.
    const destination = Math.max(0, Math.min(media.columns - 1, Math.floor((center + media.columnGapUm / 2) / pitch)));
    const localX = globalX - destination * pitch;
    const localY = object.yUm + dy;
    const tolerance = 5 / scale;
    const snapX = event.altKey ? undefined : snapAxis(localX, bounds.x, targets[destination].x, tolerance);
    const snapY = event.altKey ? undefined : snapAxis(localY, bounds.y, targets[destination].y, tolerance);
    const snappedX = localX + (snapX?.delta ?? 0);
    const snappedY = localY + (snapY?.delta ?? 0);
    const minOverlapX = Math.min(1500, Math.max(200, (bounds.x[2] - bounds.x[0]) / 2));
    const minOverlapY = Math.min(1500, Math.max(200, (bounds.y[2] - bounds.y[0]) / 2));
    const nextX = Math.min(Math.max(snappedX, minOverlapX - bounds.x[2]), media.widthUm - minOverlapX - bounds.x[0]);
    const nextY = Math.min(Math.max(snappedY, minOverlapY - bounds.y[2]), height - minOverlapY - bounds.y[0]);
    if (done) clearDrag();
    else setGuides({ column: destination, x: nextX === snappedX ? snapX?.guide : undefined, y: nextY === snappedY ? snapY?.guide : undefined });
    onDrag?.(object.id, Math.round(nextX - object.xUm),
      Math.round(nextY - object.yUm), destination, done);
  }
  function cancel(event: PointerEvent<SVGSVGElement>) {
    if (drag.current?.pointer !== event.pointerId && resize.current?.pointer !== event.pointerId) return;
    clearDrag();
    onCancel?.();
  }
  const handleSize = Math.max(width, height) / (420 * zoom) * 7;
  const baseScale = 420 * zoom / Math.max(width, height);
  const objMargin = Math.max(width, height) * 0.08;
  let padX = Math.max(width, height) * 0.08;
  let padY = Math.max(width, height) * 0.08;
  for (let col = 0; col < rows.length; col += 1) {
    const scene = rows[col];
    if (!scene) continue;
    const ox = col * pitch;
    for (const obj of scene) {
      padX = Math.max(padX, -(ox + obj.xUm) + objMargin, (ox + obj.xUm + obj.widthUm) - width + objMargin);
      padY = Math.max(padY, -obj.yUm + objMargin, (obj.yUm + obj.heightUm) - height + objMargin);
    }
  }
  const minX = -padX;
  const minY = -padY;
  const vbW = width + padX * 2;
  const vbH = height + padY * 2;
  return <svg ref={svg} aria-label="Anteprima etichetta" className="label" style={{ overflow: "visible" }}
    width={vbW * baseScale} height={vbH * baseScale} viewBox={`${minX} ${minY} ${vbW} ${vbH}`} onPointerDown={() => onSelect?.("")}
    onPointerMove={event => move(event, false)} onPointerUp={event => move(event, true)}
    onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <defs><clipPath id={clip}><MediaOutline media={media}/></clipPath></defs>
    {rows.map((scene, column) => <g key={column} transform={`translate(${column * (media.widthUm + media.columnGapUm)} 0)`}>
      <MediaOutline media={media} className="label-paper" fill="white"/>
      {onSelect && media.widthUm > 3000 && media.heightUm > 4500 && (
        <rect x={1400} y={2400} width={media.widthUm - 2400} height={media.heightUm - 3900}
          fill="none" stroke="#94a3b8" strokeOpacity={0.55} strokeWidth="1"
          vectorEffect="non-scaling-stroke" strokeDasharray="3 3" pointerEvents="none" aria-hidden="true"/>
      )}
      <g clipPath={`url(#${clip})`} pointerEvents="none">
      {scene?.map(object => <g key={object.id} transform={`translate(${object.xUm} ${object.yUm}) rotate(${object.rotationDeg})`}>
        <g data-content="" data-id={object.id} data-column={column} data-x={object.xUm} data-y={object.yUm} data-rotation={object.rotationDeg}>
        {object.image
          ? <image href={object.image} width={object.widthUm} height={object.heightUm} preserveAspectRatio={object.kind === "barcode" ? "none" : "xMidYMid meet"} imageRendering={object.kind === "image" ? "pixelated" : undefined}/>
          : object.kind === "shape"
            ? (object.shape === "ellipse"
              ? <ellipse cx={object.widthUm / 2} cy={object.heightUm / 2} rx={object.widthUm / 2} ry={object.heightUm / 2} fill="none" stroke="black" strokeWidth="180"/>
              : <rect width={object.widthUm} height={object.heightUm} fill="none" stroke="black" strokeWidth="180"/>)
            : object.kind === "line"
              ? <line x2={object.widthUm} y2={object.heightUm} stroke="black" strokeWidth="180"/>
              : <text fontFamily={fontStacks[object.fontFamily ?? "sans"]} fontSize={object.fontUm}
                  fontWeight={object.fontWeight ?? "normal"} fontStyle={object.fontStyle ?? "normal"}
                  textAnchor={object.textAlign === "center" ? "middle" : object.textAlign === "right" ? "end" : "start"}
                  fill={object.issue ? "#a73523" : "black"}>
                {object.lines.map((line, index) => <tspan key={index}
                  x={object.textAlign === "center" ? object.widthUm / 2 : object.textAlign === "right" ? object.widthUm : 0}
                  y={object.fontUm * (1 + index * 1.2)}>{line}</tspan>)}
              </text>}
        </g>
      </g>)}
      </g>
      {scene?.map(object => <g key={object.id} transform={`translate(${object.xUm} ${object.yUm}) rotate(${object.rotationDeg})`}
        onPointerDown={event => start(event, object, column)}
        className={onSelect && !object.locked ? "movable" : undefined}>
        <rect width={object.widthUm} height={object.heightUm} fill="transparent"/>
        {(selected === object.id || selectedIds?.includes(object.id)) && <>
          <rect width={object.widthUm} height={object.heightUm} fill="none" stroke="#1469de" vectorEffect="non-scaling-stroke" strokeWidth="1.5" pointerEvents="none"/>
          {onResize && !object.locked && (!selectedIds || selectedIds.length <= 1) && (([
            ["nw", 0, 0, "nwse-resize"],
            ["ne", object.widthUm, 0, "nesw-resize"],
            ["sw", 0, object.heightUm, "nesw-resize"],
            ["se", object.widthUm, object.heightUm, "nwse-resize"],
          ] as const).map(([handle, hx, hy, cursor]) => (
            <rect key={handle} x={hx - handleSize / 2} y={hy - handleSize / 2} width={handleSize} height={handleSize}
              fill="white" stroke="#1469de" vectorEffect="non-scaling-stroke" strokeWidth="1.5"
              style={{ cursor }} onPointerDown={event => startResize(event, object, handle)}/>
          )))}
        </>}
      </g>)}
    </g>)}
    {media.columns > 1 && <g className="die-seams" pointerEvents="none" aria-hidden="true">
      {Array.from({ length: media.columns - 1 }, (_, index) => {
        const x = (index + 1) * media.widthUm + (index + 0.5) * media.columnGapUm;
        return <line key={index} x1={x} x2={x} y1={0} y2={height} vectorEffect="non-scaling-stroke" strokeDasharray="5 4"/>;
      })}
    </g>}
    {guides && <g transform={`translate(${guides.column * pitch} 0)`} pointerEvents="none"
      stroke="#1469de" data-alignment-guides="">
      {guides.x !== undefined && <line x1={guides.x} x2={guides.x} y2={height} vectorEffect="non-scaling-stroke" strokeDasharray="4 3"/>}
      {guides.y !== undefined && <line y1={guides.y} y2={guides.y} x2={media.widthUm} vectorEffect="non-scaling-stroke" strokeDasharray="4 3"/>}
    </g>}
  </svg>;
}
