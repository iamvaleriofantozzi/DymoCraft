type Anchors = [number, number, number];

export function contentBounds(element: SVGGElement, rotation: number) {
  const box = element.getBBox();
  const angle = rotation * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const corners = [box.x, box.x + box.width].flatMap(x =>
    [box.y, box.y + box.height].map(y => [x * cos - y * sin, x * sin + y * cos]));
  function anchors(axis: number): Anchors {
    const values = corners.map(point => point[axis]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    return [min, (min + max) / 2, max];
  }
  return { x: anchors(0), y: anchors(1) };
}

/** Keep the measured content anchored inside a die cut, even when the text is wider than its box. */
export function clampOrigin(origin: number, anchors: Anchors, limit: number) {
  const min = -anchors[0];
  const max = limit - anchors[2];
  if (max < min) return min || 0;
  const clamped = Math.min(Math.max(origin, min), max);
  return clamped || 0;
}

export function snapAxis(origin: number, anchors: Anchors, guides: number[], tolerance: number) {
  let nearest: { delta: number; guide: number } | undefined;
  for (const guide of guides) {
    for (const anchor of anchors) {
      const delta = guide - (origin + anchor);
      if (Math.abs(delta) <= tolerance && (!nearest || Math.abs(delta) < Math.abs(nearest.delta))) {
        nearest = { delta, guide };
      }
    }
  }
  return nearest;
}
