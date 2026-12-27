const SVG_NS = "http://www.w3.org/2000/svg";

interface TooltipLine {
  readonly text: string;
  readonly muted: boolean;
}

function wrapText(value: string, maxChars: number): string[] {
  if (value.length <= maxChars) return [value];
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function getSvgCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): {
  x: number;
  y: number;
  vbW: number;
  vbH: number;
} | null {
  const rect = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  if (rect.width <= 0 || rect.height <= 0 || vb.width <= 0 || vb.height <= 0) return null;
  return {
    x: ((clientX - rect.left) / rect.width) * vb.width,
    y: ((clientY - rect.top) / rect.height) * vb.height,
    vbW: vb.width,
    vbH: vb.height,
  };
}

function renderTooltipCard(
  layer: SVGGElement,
  anchorX: number,
  anchorY: number,
  vbW: number,
  vbH: number,
  title: string,
  note: string,
): void {
  const isCompact = vbW <= 400;
  const maxChars = isCompact ? 30 : 42;
  const fontSize = isCompact ? 10.5 : 11;
  const lineHeight = isCompact ? 14 : 15;
  const padX = isCompact ? 8 : 10;
  const padY = isCompact ? 6 : 7;

  const lines: TooltipLine[] = [
    ...wrapText(title, maxChars).map((text) => ({ text, muted: false })),
    ...(note ? wrapText(note, maxChars).map((text) => ({ text, muted: true })) : []),
  ];

  const rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("rx", "6");
  rect.setAttribute("fill", "var(--color-base-100)");
  rect.setAttribute("stroke", "var(--color-primary)");
  rect.setAttribute("stroke-width", "1.25");
  layer.appendChild(rect);

  const text = document.createElementNS(SVG_NS, "text");
  text.setAttribute("x", "0");
  text.setAttribute("y", "0");
  text.setAttribute("text-anchor", "start");
  text.setAttribute("fill", "var(--color-base-content)");
  text.setAttribute("font-family", "var(--font-mono)");
  text.setAttribute("font-size", String(fontSize));

  lines.forEach((line, idx) => {
    const tspan = document.createElementNS(SVG_NS, "tspan");
    tspan.setAttribute("x", "0");
    if (idx > 0) tspan.setAttribute("dy", String(lineHeight));
    if (line.muted) tspan.setAttribute("fill-opacity", "0.75");
    else tspan.setAttribute("font-weight", "500");
    tspan.textContent = line.text;
    text.appendChild(tspan);
  });
  layer.appendChild(text);

  const bbox = text.getBBox();
  const fallbackW = Math.max(...lines.map((l) => l.text.length)) * (fontSize * 0.64);
  const fallbackH = lines.length * lineHeight;
  const textW = bbox.width > 0 ? bbox.width : fallbackW;
  const textH = bbox.height > 0 ? bbox.height : fallbackH;

  const boxW = Math.ceil(textW + padX * 2);
  const boxH = Math.ceil(textH + padY * 2);
  const margin = 6;
  const placeBelow = anchorY < boxH + 16;
  const boxX = Math.max(margin, Math.min(anchorX - boxW / 2, vbW - boxW - margin));
  const rawY = placeBelow ? anchorY + 12 : anchorY - boxH - 12;
  const boxY = Math.max(margin, Math.min(rawY, vbH - boxH - margin));

  rect.setAttribute("x", String(boxX));
  rect.setAttribute("y", String(boxY));
  rect.setAttribute("width", String(boxW));
  rect.setAttribute("height", String(boxH));

  const offsetX = boxX + padX - (bbox.width > 0 ? bbox.x : 0);
  const offsetY = boxY + padY - (bbox.height > 0 ? bbox.y : -fontSize * 0.85);
  text.setAttribute("transform", `translate(${offsetX}, ${offsetY})`);
}

function bindLineChartSvg(svg: SVGSVGElement): void {
  const tipLayer = svg.querySelector<SVGGElement>("[data-tip-layer]");
  if (!tipLayer) return;

  const plotTop = Number(svg.dataset.plotTop ?? "16");
  const plotBottom = Number(svg.dataset.plotBottom ?? "288");
  const points = Array.from(svg.querySelectorAll<SVGCircleElement>("circle[data-pt-t]")).map(
    (el) => ({
      cx: Number(el.getAttribute("cx")),
      cy: Number(el.getAttribute("cy")),
      title: el.dataset.ptT ?? "",
      note: el.dataset.ptN ?? "",
    }),
  );
  if (points.length === 0) return;

  let activeIdx = -1;

  const showAt = (clientX: number, clientY: number): void => {
    const pos = getSvgCoords(svg, clientX, clientY);
    if (!pos) return;

    let bestIdx = 0;
    let bestDx = Number.POSITIVE_INFINITY;
    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i];
      if (!pt) continue;
      const dx = Math.abs(pt.cx - pos.x);
      if (dx < bestDx) {
        bestDx = dx;
        bestIdx = i;
      }
    }

    if (bestIdx === activeIdx) return;
    activeIdx = bestIdx;
    const pt = points[bestIdx];
    if (!pt) return;

    tipLayer.replaceChildren();

    const guide = document.createElementNS(SVG_NS, "line");
    guide.setAttribute("x1", String(pt.cx));
    guide.setAttribute("y1", String(plotTop));
    guide.setAttribute("x2", String(pt.cx));
    guide.setAttribute("y2", String(plotBottom));
    guide.setAttribute("stroke", "var(--color-primary)");
    guide.setAttribute("stroke-opacity", "0.35");
    guide.setAttribute("stroke-dasharray", "2,3");
    tipLayer.appendChild(guide);

    const halo = document.createElementNS(SVG_NS, "circle");
    halo.setAttribute("cx", String(pt.cx));
    halo.setAttribute("cy", String(pt.cy));
    halo.setAttribute("r", "9");
    halo.setAttribute("fill", "var(--color-primary)");
    halo.setAttribute("fill-opacity", "0.2");
    tipLayer.appendChild(halo);

    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", String(pt.cx));
    dot.setAttribute("cy", String(pt.cy));
    dot.setAttribute("r", "5.5");
    dot.setAttribute("fill", "var(--color-primary)");
    dot.setAttribute("stroke", "var(--color-base-100)");
    dot.setAttribute("stroke-width", "2");
    tipLayer.appendChild(dot);

    renderTooltipCard(tipLayer, pt.cx, pt.cy, pos.vbW, pos.vbH, pt.title, pt.note);
  };

  const clear = (): void => {
    activeIdx = -1;
    tipLayer.replaceChildren();
  };

  svg.addEventListener("pointermove", (e) => showAt(e.clientX, e.clientY));
  svg.addEventListener("pointerdown", (e) => showAt(e.clientX, e.clientY));
  svg.addEventListener("pointerleave", clear);
}

function bindBarChartSvg(svg: SVGSVGElement): void {
  const tipLayer = svg.querySelector<SVGGElement>("[data-tip-layer]");
  if (!tipLayer) return;

  const rows = Array.from(svg.querySelectorAll<SVGGElement>("g[data-bar-t]")).map((el) => ({
    x: Number(el.dataset.barX ?? "0"),
    y: Number(el.dataset.barY ?? "0"),
    barX: Number(el.dataset.barLeft ?? "0"),
    barY: Number(el.dataset.barTop ?? "0"),
    barW: Number(el.dataset.barW ?? "0"),
    barH: Number(el.dataset.barH ?? "0"),
    title: el.dataset.barT ?? "",
    note: el.dataset.barN ?? "",
  }));
  if (rows.length === 0) return;

  let activeIdx = -1;

  const showAt = (clientX: number, clientY: number): void => {
    const pos = getSvgCoords(svg, clientX, clientY);
    if (!pos) return;

    let bestIdx = -1;
    let bestDy = 36;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row) continue;
      const dy = Math.abs(row.y - pos.y);
      if (dy < bestDy) {
        bestDy = dy;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) {
      if (activeIdx !== -1) {
        activeIdx = -1;
        tipLayer.replaceChildren();
      }
      return;
    }

    if (bestIdx === activeIdx) return;
    activeIdx = bestIdx;
    const row = rows[bestIdx];
    if (!row) return;

    tipLayer.replaceChildren();

    const outline = document.createElementNS(SVG_NS, "rect");
    outline.setAttribute("x", String(row.barX));
    outline.setAttribute("y", String(row.barY));
    outline.setAttribute("width", String(row.barW));
    outline.setAttribute("height", String(row.barH));
    outline.setAttribute("rx", "4");
    outline.setAttribute("fill", "none");
    outline.setAttribute("stroke", "var(--color-primary)");
    outline.setAttribute("stroke-width", "1.75");
    tipLayer.appendChild(outline);

    renderTooltipCard(tipLayer, row.x, row.y, pos.vbW, pos.vbH, row.title, row.note);
  };

  const clear = (): void => {
    activeIdx = -1;
    tipLayer.replaceChildren();
  };

  svg.addEventListener("pointermove", (e) => showAt(e.clientX, e.clientY));
  svg.addEventListener("pointerdown", (e) => showAt(e.clientX, e.clientY));
  svg.addEventListener("pointerleave", clear);
}

/** Attach lightweight interactive pointer/tap tooltips to static build-time BarChart and LineChart SVGs. */
export function initStaticChartTooltips(): void {
  for (const svg of document.querySelectorAll<SVGSVGElement>(
    "[data-line-chart] svg[data-plot-top]",
  )) {
    if (svg.dataset.tipBound) continue;
    svg.dataset.tipBound = "1";
    bindLineChartSvg(svg);
  }
  for (const svg of document.querySelectorAll<SVGSVGElement>(
    "[data-bar-chart] svg[data-bar-svg]",
  )) {
    if (svg.dataset.tipBound) continue;
    svg.dataset.tipBound = "1";
    bindBarChartSvg(svg);
  }
}
