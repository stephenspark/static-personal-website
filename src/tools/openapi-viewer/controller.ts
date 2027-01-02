import { copyTextWithFeedback } from "../shared/copy";
import { renderHighlightedJson } from "../shared/json-highlight";
import { initWorkspaceToggle } from "../shared/workspace";
import {
  buildCurlSnippet,
  type OpenApiOperation,
  type OpenApiParseResult,
  parseOpenApiSpec,
  type ParsedOpenApiDoc,
  type SchemaNode,
  validateSpecFile,
} from "./engine";
import { SAMPLE_OPENAPI_JSON } from "./sample";
import type { OpenApiWorkerRequest, OpenApiWorkerResponse } from "./worker";

const PARSE_DEBOUNCE_MS = 120;
const SVG_NS = "http://www.w3.org/2000/svg";

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

function createChevronSvg(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "oas-chevron shrink-0 text-base-content/65");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "m6 9 6 6 6-6");
  svg.appendChild(path);
  return svg;
}

function createCopyButton(label: string, getText: () => string): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "inline-flex items-center gap-1.5";

  const tip = document.createElement("span");
  tip.dataset.copyTip = "";
  tip.dataset.visible = "false";
  tip.setAttribute("role", "status");
  tip.setAttribute("aria-live", "polite");
  tip.className = "copy-status-tip font-mono text-[11px] text-primary";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className =
    "copy-btn inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-base-content/14 bg-base-100/80 px-2 py-0.5 font-mono text-[11px] text-base-content/75 transition-colors hover:border-base-content/25 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
  btn.textContent = label;
  btn.addEventListener("click", () => {
    void copyTextWithFeedback(btn, getText(), "Copied");
  });

  wrap.append(tip, btn);
  return wrap;
}

function statusClass(code: string): string {
  if (code.startsWith("2")) return "oas-status-2xx";
  if (code.startsWith("3")) return "oas-status-3xx";
  if (code.startsWith("4")) return "oas-status-4xx";
  if (code.startsWith("5")) return "oas-status-5xx";
  return "text-base-content/75";
}

function formatByteLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function renderSchemaNode(node: SchemaNode, depth = 0): HTMLLIElement {
  const li = document.createElement("li");
  li.className = depth === 0 ? "space-y-1.5" : "border-l border-base-content/10 pl-3 space-y-1.5";

  const header = document.createElement("div");
  header.className = "flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-xs";

  if (node.name) {
    const nameEl = document.createElement("span");
    nameEl.className = "font-semibold text-base-content";
    nameEl.textContent = node.name;
    header.appendChild(nameEl);
  }

  const typeEl = document.createElement("span");
  typeEl.className =
    node.externalRef || node.unresolvedRef ? "text-base-content/65 italic" : "text-primary";
  typeEl.textContent = node.typeLabel;
  header.appendChild(typeEl);

  if (node.required) {
    const req = document.createElement("span");
    req.className =
      "rounded bg-base-content/8 px-1.5 py-0.5 text-[10px] font-medium text-base-content/85";
    req.textContent = "required";
    header.appendChild(req);
  }

  if (node.deprecated) {
    const dep = document.createElement("span");
    dep.className =
      "rounded bg-base-content/8 px-1.5 py-0.5 text-[10px] text-base-content/70 line-through";
    dep.textContent = "deprecated";
    header.appendChild(dep);
  }

  li.appendChild(header);

  if (node.description) {
    const desc = document.createElement("p");
    desc.className = "text-xs leading-relaxed text-base-content/70";
    desc.textContent = node.description;
    li.appendChild(desc);
  }

  const metaParts: string[] = [];
  if (node.enumValues.length > 0) metaParts.push(`enum: ${node.enumValues.join(" | ")}`);
  if (node.defaultValue !== null) metaParts.push(`default: ${node.defaultValue}`);
  if (node.exampleValue !== null) metaParts.push(`example: ${node.exampleValue}`);
  if (metaParts.length > 0) {
    const meta = document.createElement("p");
    meta.className = "font-mono text-[11px] break-words text-base-content/65";
    meta.textContent = metaParts.join(" · ");
    li.appendChild(meta);
  }

  if (node.truncated) {
    const trunc = document.createElement("p");
    trunc.className = "font-mono text-[11px] text-base-content/65 italic";
    trunc.textContent = "Schema tree truncated at display node limit.";
    li.appendChild(trunc);
  }

  if (node.properties.length > 0) {
    const ul = document.createElement("ul");
    ul.className = "mt-1.5 space-y-2";
    for (const prop of node.properties) {
      ul.appendChild(renderSchemaNode(prop, depth + 1));
    }
    li.appendChild(ul);
  }

  if (node.items) {
    const itemsLabel = document.createElement("p");
    itemsLabel.className = "font-mono text-[11px] text-base-content/65";
    itemsLabel.textContent = "items:";
    const ul = document.createElement("ul");
    ul.className = "mt-1 space-y-1.5";
    ul.appendChild(renderSchemaNode(node.items, depth + 1));
    li.append(itemsLabel, ul);
  }

  if (node.variantKind && node.variants.length > 0) {
    const varLabel = document.createElement("p");
    varLabel.className = "font-mono text-[11px] text-base-content/65";
    varLabel.textContent = `${node.variantKind}:`;
    const ul = document.createElement("ul");
    ul.className = "mt-1 space-y-2";
    for (const variant of node.variants) {
      ul.appendChild(renderSchemaNode(variant, depth + 1));
    }
    li.append(varLabel, ul);
  }

  return li;
}

function renderMediaBlock(
  mediaType: string,
  schema: SchemaNode | null,
  sampleJson: string | null,
  regionLabel: string,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "space-y-2.5 rounded-xl border border-base-content/10 bg-base-100/55 p-3";

  const mediaHeader = document.createElement("div");
  mediaHeader.className = "flex flex-wrap items-center justify-between gap-2";
  const mediaLabel = document.createElement("span");
  mediaLabel.className = "font-mono text-[11px] font-medium text-base-content/75";
  mediaLabel.textContent = mediaType;
  mediaHeader.appendChild(mediaLabel);
  if (sampleJson) {
    mediaHeader.appendChild(createCopyButton("Copy JSON", () => sampleJson));
  }
  wrap.appendChild(mediaHeader);

  if (schema) {
    const ul = document.createElement("ul");
    ul.className = "space-y-2";
    ul.appendChild(renderSchemaNode(schema, 0));
    wrap.appendChild(ul);
  }

  if (sampleJson) {
    const pre = document.createElement("pre");
    pre.tabIndex = 0;
    pre.setAttribute("role", "region");
    pre.setAttribute("aria-label", regionLabel);
    pre.className =
      "dev-code max-h-64 p-3 text-[11px] leading-relaxed whitespace-pre focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary";
    const code = document.createElement("code");
    renderHighlightedJson(code, sampleJson);
    pre.appendChild(code);
    wrap.appendChild(pre);
  }

  return wrap;
}

function renderOperationCard(
  op: OpenApiOperation,
  getBaseUrl: () => string,
  doc: ParsedOpenApiDoc,
): HTMLDetailsElement {
  const details = document.createElement("details");
  details.className =
    "oas-disclosure oas-op rounded-xl border border-base-content/12 bg-base-100/65 transition-colors open:border-base-content/22";

  const summary = document.createElement("summary");
  summary.className =
    "flex cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl px-3.5 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

  summary.appendChild(createChevronSvg());

  const methodBadge = document.createElement("span");
  methodBadge.dataset.method = op.method;
  methodBadge.className =
    "oas-method inline-flex w-16 shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide";
  methodBadge.textContent = op.method;
  summary.appendChild(methodBadge);

  const pathEl = document.createElement("code");
  pathEl.className = op.deprecated
    ? "min-w-0 font-mono text-xs font-medium break-all text-base-content/65 line-through sm:text-[13px]"
    : "min-w-0 font-mono text-xs font-medium break-all text-base-content sm:text-[13px]";
  pathEl.textContent = op.path;
  summary.appendChild(pathEl);

  if (op.summary) {
    const sumText = document.createElement("span");
    sumText.className = "min-w-0 truncate text-xs text-base-content/70";
    sumText.textContent = op.summary;
    summary.appendChild(sumText);
  }

  if (op.deprecated) {
    const dep = document.createElement("span");
    dep.className =
      "rounded-md border border-base-content/15 bg-base-200/70 px-1.5 py-0.5 font-mono text-[10px] text-base-content/70";
    dep.textContent = "deprecated";
    summary.appendChild(dep);
  }

  details.appendChild(summary);

  const body = document.createElement("div");
  body.className = "space-y-4 border-t border-base-content/10 px-4 py-4";

  if (op.description || op.operationId || op.securityRequirements.length > 0) {
    const metaBox = document.createElement("div");
    metaBox.className = "space-y-2";
    if (op.description) {
      const desc = document.createElement("p");
      desc.className = "max-w-3xl text-sm leading-relaxed whitespace-pre-wrap text-base-content/75";
      desc.textContent = op.description;
      metaBox.appendChild(desc);
    }
    const metaRow = document.createElement("div");
    metaRow.className =
      "flex flex-wrap items-center gap-2 font-mono text-[11px] text-base-content/65";
    if (op.operationId) {
      const idChip = document.createElement("span");
      idChip.className = "rounded-md border border-base-content/10 bg-base-200/50 px-2 py-0.5";
      idChip.textContent = `operationId: ${op.operationId}`;
      metaRow.appendChild(idChip);
    }
    if (!op.hasExplicitEmptySecurity && op.securityRequirements.length > 0) {
      const secChip = document.createElement("span");
      secChip.className =
        "rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-primary";
      secChip.textContent = `auth: ${op.securityRequirements.join(", ")}`;
      metaRow.appendChild(secChip);
    }
    if (metaRow.childNodes.length > 0) metaBox.appendChild(metaRow);
    body.appendChild(metaBox);
  }

  // Parameters table
  if (op.parameters.length > 0) {
    const paramSection = document.createElement("div");
    paramSection.className = "space-y-2";
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold tracking-wider text-base-content/75 uppercase";
    heading.textContent = "Parameters";
    paramSection.appendChild(heading);

    const scroll = document.createElement("div");
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", `Parameters for ${op.method} ${op.path}`);
    scroll.className =
      "overflow-x-auto rounded-xl border border-base-content/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary";
    const table = document.createElement("table");
    table.className = "w-full min-w-[26rem] text-left text-xs";

    const caption = document.createElement("caption");
    caption.className = "sr-only";
    caption.textContent = `Parameters for ${op.method} ${op.path}`;
    table.appendChild(caption);

    const thead = document.createElement("thead");
    thead.className =
      "border-b border-base-content/10 bg-base-200/50 font-mono text-[11px] text-base-content/70";
    const headRow = document.createElement("tr");
    for (const label of ["Name", "In", "Type", "Description"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.className = "px-3 py-2 font-medium";
      th.textContent = label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    tbody.className = "divide-y divide-base-content/8";
    for (const param of op.parameters) {
      const tr = document.createElement("tr");

      const nameTd = document.createElement("td");
      nameTd.className = "px-3 py-2 font-mono font-medium whitespace-nowrap text-base-content";
      nameTd.textContent = param.required ? `${param.name} *` : param.name;

      const inTd = document.createElement("td");
      inTd.className = "px-3 py-2 font-mono whitespace-nowrap text-base-content/70";
      inTd.textContent = param.inLocation;

      const typeTd = document.createElement("td");
      typeTd.className = "px-3 py-2 font-mono whitespace-nowrap text-primary";
      typeTd.textContent = param.typeLabel;

      const descTd = document.createElement("td");
      descTd.className = "px-3 py-2 text-base-content/75";
      const parts: string[] = [];
      if (param.description) parts.push(param.description);
      if (param.enumValues.length > 0) parts.push(`Enum: ${param.enumValues.join(" | ")}`);
      if (param.exampleValue !== null) parts.push(`Example: ${param.exampleValue}`);
      descTd.textContent = parts.join(" · ") || "—";

      tr.append(nameTd, inTd, typeTd, descTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    scroll.appendChild(table);
    paramSection.appendChild(scroll);
    body.appendChild(paramSection);
  }

  // Request body
  if (op.requestBody && op.requestBody.contents.length > 0) {
    const reqSection = document.createElement("div");
    reqSection.className = "space-y-2";
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold tracking-wider text-base-content/75 uppercase";
    heading.textContent = op.requestBody.required ? "Request Body (required)" : "Request Body";
    reqSection.appendChild(heading);

    if (op.requestBody.description) {
      const desc = document.createElement("p");
      desc.className = "text-xs text-base-content/70";
      desc.textContent = op.requestBody.description;
      reqSection.appendChild(desc);
    }
    for (const content of op.requestBody.contents) {
      reqSection.appendChild(
        renderMediaBlock(
          content.mediaType,
          content.schema,
          content.sampleJson,
          `${op.method} ${op.path} request body sample (${content.mediaType})`,
        ),
      );
    }
    body.appendChild(reqSection);
  }

  // Responses
  if (op.responses.length > 0) {
    const resSection = document.createElement("div");
    resSection.className = "space-y-2";
    const heading = document.createElement("h3");
    heading.className = "text-xs font-semibold tracking-wider text-base-content/75 uppercase";
    heading.textContent = "Responses";
    resSection.appendChild(heading);

    const list = document.createElement("div");
    list.className = "space-y-2.5";
    for (const resp of op.responses) {
      const card = document.createElement("div");
      card.className = "space-y-2 rounded-xl border border-base-content/10 bg-base-200/35 p-3";
      const line = document.createElement("div");
      line.className = "flex flex-wrap items-baseline gap-2";
      const codeEl = document.createElement("span");
      codeEl.className = `font-mono text-xs font-semibold tabular-nums ${statusClass(resp.statusCode)}`;
      codeEl.textContent = resp.statusCode;
      const descEl = document.createElement("span");
      descEl.className = "text-xs text-base-content/75";
      descEl.textContent = resp.description || "Response";
      line.append(codeEl, descEl);
      card.appendChild(line);

      for (const content of resp.contents) {
        card.appendChild(
          renderMediaBlock(
            content.mediaType,
            content.schema,
            content.sampleJson,
            `${op.method} ${op.path} ${resp.statusCode} response sample (${content.mediaType})`,
          ),
        );
      }
      list.appendChild(card);
    }
    resSection.appendChild(list);
    body.appendChild(resSection);
  }

  // Copyable curl snippet
  const curlSection = document.createElement("div");
  curlSection.className = "space-y-2";
  const curlHead = document.createElement("div");
  curlHead.className = "flex flex-wrap items-center justify-between gap-2";
  const curlHeading = document.createElement("h3");
  curlHeading.className = "text-xs font-semibold tracking-wider text-base-content/75 uppercase";
  curlHeading.textContent = "curl";
  const curlCode = document.createElement("code");
  curlCode.dataset.oasCurl = "";
  curlCode.textContent = buildCurlSnippet(op, getBaseUrl(), doc.securitySchemes);
  curlHead.append(
    curlHeading,
    createCopyButton("Copy curl", () => curlCode.textContent ?? ""),
  );

  const curlPre = document.createElement("pre");
  curlPre.tabIndex = 0;
  curlPre.setAttribute("role", "region");
  curlPre.setAttribute("aria-label", `curl command for ${op.method} ${op.path}`);
  curlPre.className =
    "dev-code p-3 text-[11px] leading-relaxed whitespace-pre-wrap break-all focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary";
  curlPre.appendChild(curlCode);
  curlSection.append(curlHead, curlPre);
  body.appendChild(curlSection);

  details.appendChild(body);
  return details;
}

export function initOpenApiViewer(): void {
  const root = document.getElementById("openapi-viewer-app");
  if (!root) return;

  const grid = byId<HTMLElement>("oas-workspace-grid");
  const inputPane = byId<HTMLElement>("oas-input-pane");
  const inputToggleBtn = byId<HTMLButtonElement>("oas-input-toggle");
  const workspaceToggleBtn = document.getElementById(
    "oas-workspace-toggle",
  ) as HTMLButtonElement | null;
  const loadSampleBtn = byId<HTMLButtonElement>("oas-load-sample");
  const clearBtn = byId<HTMLButtonElement>("oas-clear-btn");
  const liveRegion = byId<HTMLElement>("oas-live-region");
  const mobileTabBtns = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-oas-tab]"),
  );

  const fileInput = byId<HTMLInputElement>("oas-file-input");
  const filenameChip = byId<HTMLElement>("oas-filename");
  const jsonInput = byId<HTMLTextAreaElement>("oas-json-input");
  const errorEl = byId<HTMLElement>("oas-error");

  const emptyState = byId<HTMLElement>("oas-empty-state");
  const docsEl = byId<HTMLElement>("oas-docs");
  const apiTitleEl = byId<HTMLElement>("oas-api-title");
  const apiVersionEl = byId<HTMLElement>("oas-api-version");
  const specVersionEl = byId<HTMLElement>("oas-spec-version");
  const apiDescEl = byId<HTMLElement>("oas-api-desc");
  const parsingBadge = byId<HTMLElement>("oas-parsing-badge");
  const statsEl = byId<HTMLElement>("oas-stats");
  const serverWrap = byId<HTMLElement>("oas-server-wrap");
  const serverSelect = byId<HTMLSelectElement>("oas-server-select");

  const diagDetails = byId<HTMLDetailsElement>("oas-diagnostics-details");
  const diagSummary = byId<HTMLElement>("oas-diagnostics-summary");
  const diagList = byId<HTMLUListElement>("oas-diagnostics-list");

  const secDetails = byId<HTMLDetailsElement>("oas-security-details");
  const secSummary = byId<HTMLElement>("oas-security-summary");
  const secList = byId<HTMLElement>("oas-security-list");

  const searchInput = byId<HTMLInputElement>("oas-search");
  const toggleAllBtn = byId<HTMLButtonElement>("oas-toggle-all");
  const tagFiltersEl = byId<HTMLElement>("oas-tag-filters");
  const filterEmptyEl = byId<HTMLElement>("oas-filter-empty");
  const groupsEl = byId<HTMLElement>("oas-groups");

  let activeDoc: ParsedOpenApiDoc | null = null;
  let activeTag = "all";
  let inputCollapsed = false;
  let requestSeq = 0;
  let debounceTimer: number | null = null;
  let worker: Worker | null = null;

  const announce = (msg: string): void => {
    liveRegion.textContent = "";
    requestAnimationFrame(() => {
      liveRegion.textContent = msg;
    });
  };

  const getBaseUrl = (): string => {
    if (serverSelect.value) return serverSelect.value;
    return activeDoc?.servers[0]?.url ?? "https://api.example.com";
  };

  const setMobileTab = (tab: "input" | "preview"): void => {
    grid.dataset.oasMobileTab = tab;
    for (const btn of mobileTabBtns) {
      btn.setAttribute("aria-pressed", btn.dataset.oasTab === tab ? "true" : "false");
    }
  };

  const syncToggleAllButton = (): void => {
    const visibleOps = Array.from(groupsEl.querySelectorAll<HTMLDetailsElement>("details.oas-op"));
    const allOpen = visibleOps.length > 0 && visibleOps.every((d) => d.open);
    toggleAllBtn.setAttribute("aria-expanded", allOpen ? "true" : "false");
    toggleAllBtn.textContent = allOpen ? "Collapse all" : "Expand all";
    toggleAllBtn.disabled = visibleOps.length === 0;
  };

  const renderOperationGroups = (): void => {
    if (!activeDoc) return;
    const query = searchInput.value.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    let totalRendered = 0;

    for (const [groupIdx, group] of activeDoc.tags.entries()) {
      if (activeTag !== "all" && group.name !== activeTag) continue;

      const matching = group.operations.filter((op) => {
        if (!query) return true;
        const haystack = [
          op.method,
          op.path,
          op.summary ?? "",
          op.description ?? "",
          op.operationId ?? "",
          ...op.tags,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      });

      if (matching.length === 0) continue;
      totalRendered += matching.length;

      const section = document.createElement("section");
      const headingId = `oas-tag-heading-${groupIdx}`;
      section.setAttribute("aria-labelledby", headingId);
      section.className = "space-y-2.5";

      const headWrap = document.createElement("div");
      headWrap.className = "flex flex-wrap items-baseline gap-2";
      const h2 = document.createElement("h2");
      h2.id = headingId;
      h2.className = "text-base font-semibold tracking-tight text-base-content";
      h2.textContent = group.name;
      const count = document.createElement("span");
      count.className = "font-mono text-[11px] text-base-content/65 tabular-nums";
      count.textContent = `${matching.length} ${matching.length === 1 ? "endpoint" : "endpoints"}`;
      headWrap.append(h2, count);
      section.appendChild(headWrap);

      if (group.description) {
        const desc = document.createElement("p");
        desc.className = "text-xs text-base-content/70";
        desc.textContent = group.description;
        section.appendChild(desc);
      }

      const opsList = document.createElement("div");
      opsList.className = "space-y-2";
      for (const op of matching) {
        opsList.appendChild(renderOperationCard(op, getBaseUrl, activeDoc));
      }
      section.appendChild(opsList);
      frag.appendChild(section);
    }

    groupsEl.replaceChildren(frag);
    filterEmptyEl.hidden = totalRendered > 0;
    syncToggleAllButton();
  };

  const renderTagFilters = (doc: ParsedOpenApiDoc): void => {
    if (doc.tags.length <= 1) {
      tagFiltersEl.replaceChildren();
      tagFiltersEl.hidden = true;
      return;
    }

    tagFiltersEl.hidden = false;
    const frag = document.createDocumentFragment();
    const entries: Array<{ name: string; label: string; count: number }> = [
      { name: "all", label: "All", count: doc.operations.length },
      ...doc.tags.map((t) => ({ name: t.name, label: t.name, count: t.operations.length })),
    ];

    for (const entry of entries) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.oasTag = entry.name;
      btn.setAttribute("aria-pressed", entry.name === activeTag ? "true" : "false");
      btn.className =
        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:bg-primary/14 aria-pressed:font-medium aria-pressed:text-primary aria-[pressed=false]:border aria-[pressed=false]:border-base-content/12 aria-[pressed=false]:bg-base-100/60 aria-[pressed=false]:text-base-content/70 aria-[pressed=false]:hover:text-base-content";
      const labelSpan = document.createElement("span");
      labelSpan.textContent = entry.label;
      const countSpan = document.createElement("span");
      countSpan.className = "text-[11px] font-normal tabular-nums";
      countSpan.textContent = String(entry.count);
      btn.append(labelSpan, countSpan);

      btn.addEventListener("click", () => {
        if (activeTag === entry.name) return;
        activeTag = entry.name;
        for (const other of tagFiltersEl.querySelectorAll<HTMLButtonElement>(
          "button[data-oas-tag]",
        )) {
          other.setAttribute("aria-pressed", other.dataset.oasTag === activeTag ? "true" : "false");
        }
        renderOperationGroups();
      });

      frag.appendChild(btn);
    }

    tagFiltersEl.replaceChildren(frag);
  };

  const renderDoc = (doc: ParsedOpenApiDoc): void => {
    activeDoc = doc;
    if (activeTag !== "all" && !doc.tags.some((t) => t.name === activeTag)) {
      activeTag = "all";
    }

    errorEl.hidden = true;
    errorEl.textContent = "";
    jsonInput.removeAttribute("aria-invalid");

    emptyState.hidden = true;
    docsEl.hidden = false;

    apiTitleEl.textContent = doc.title;
    apiVersionEl.textContent = `v${doc.version}`;
    specVersionEl.textContent = `OAS ${doc.openapiVersion}`;

    if (doc.description) {
      apiDescEl.textContent = doc.description;
      apiDescEl.hidden = false;
    } else {
      apiDescEl.textContent = "";
      apiDescEl.hidden = true;
    }

    const statsFrag = document.createDocumentFragment();
    const statLabels = [
      `${doc.operations.length}${doc.operationsTruncated ? "+" : ""} ${doc.operations.length === 1 ? "endpoint" : "endpoints"}`,
      `${doc.schemaCount} ${doc.schemaCount === 1 ? "schema" : "schemas"}`,
      formatByteLabel(doc.byteSize),
    ];
    for (const text of statLabels) {
      const chip = document.createElement("span");
      chip.className =
        "rounded-md border border-base-content/10 bg-base-100/65 px-2 py-0.5 tabular-nums";
      chip.textContent = text;
      statsFrag.appendChild(chip);
    }
    statsEl.replaceChildren(statsFrag);

    if (doc.servers.length > 0) {
      const selFrag = document.createDocumentFragment();
      for (const server of doc.servers) {
        const option = document.createElement("option");
        option.value = server.url;
        option.textContent = server.description
          ? `${server.url} (${server.description})`
          : server.url;
        selFrag.appendChild(option);
      }
      serverSelect.replaceChildren(selFrag);
      serverWrap.hidden = false;
    } else {
      serverSelect.replaceChildren();
      serverWrap.hidden = true;
    }

    if (doc.diagnostics.length > 0) {
      const errCount = doc.diagnostics.filter((d) => d.severity === "error").length;
      const warnCount = doc.diagnostics.length - errCount;
      const parts: string[] = [];
      if (errCount > 0) parts.push(`${errCount} ${errCount === 1 ? "error" : "errors"}`);
      if (warnCount > 0) parts.push(`${warnCount} ${warnCount === 1 ? "warning" : "warnings"}`);
      diagSummary.textContent = `Validation: ${parts.join(", ")}${doc.diagnosticsTruncated ? " (truncated)" : ""}`;

      const listFrag = document.createDocumentFragment();
      for (const diag of doc.diagnostics) {
        const li = document.createElement("li");
        li.className = "flex flex-wrap items-baseline gap-x-2 gap-y-0.5";
        const sev = document.createElement("span");
        sev.className =
          diag.severity === "error"
            ? "dev-status-err font-semibold uppercase"
            : "text-primary font-semibold uppercase";
        sev.textContent = diag.severity;
        const path = document.createElement("code");
        path.className = "text-base-content/80";
        path.textContent = diag.path;
        const msg = document.createElement("span");
        msg.className = "text-base-content/70";
        msg.textContent = diag.message;
        li.append(sev, path, msg);
        listFrag.appendChild(li);
      }
      diagList.replaceChildren(listFrag);
      diagDetails.hidden = false;
    } else {
      diagDetails.hidden = true;
      diagDetails.open = false;
      diagList.replaceChildren();
    }

    if (doc.securitySchemes.length > 0) {
      secSummary.textContent = `Security schemes (${doc.securitySchemes.length})`;
      const secFrag = document.createDocumentFragment();
      for (const scheme of doc.securitySchemes) {
        const card = document.createElement("div");
        card.className = "rounded-lg border border-base-content/10 bg-base-200/45 p-2.5 text-xs";
        const title = document.createElement("p");
        title.className = "font-mono font-semibold text-base-content";
        title.textContent = scheme.name;
        const detail = document.createElement("p");
        detail.className = "mt-0.5 font-mono text-[11px] text-base-content/70";
        const meta = [
          scheme.type,
          scheme.scheme,
          scheme.bearerFormat,
          scheme.inLocation && scheme.headerName
            ? `${scheme.inLocation}: ${scheme.headerName}`
            : null,
        ].filter(Boolean);
        detail.textContent = meta.join(" · ");
        card.append(title, detail);
        if (scheme.description) {
          const desc = document.createElement("p");
          desc.className = "mt-1 text-[11px] text-base-content/65";
          desc.textContent = scheme.description;
          card.appendChild(desc);
        }
        secFrag.appendChild(card);
      }
      secList.replaceChildren(secFrag);
      secDetails.hidden = false;
    } else {
      secDetails.hidden = true;
      secDetails.open = false;
      secList.replaceChildren();
    }

    renderTagFilters(doc);
    renderOperationGroups();
    announce(
      `Loaded ${doc.title} with ${doc.operations.length} ${doc.operations.length === 1 ? "endpoint" : "endpoints"}.`,
    );
  };

  const applyResult = (result: OpenApiParseResult): void => {
    parsingBadge.hidden = true;
    if (!result.ok) {
      activeDoc = null;
      docsEl.hidden = true;
      emptyState.hidden = false;
      errorEl.textContent = result.error;
      errorEl.hidden = false;
      jsonInput.setAttribute("aria-invalid", "true");
      announce(result.error);
      return;
    }
    renderDoc(result.doc);
  };

  const ensureWorker = (): Worker | null => {
    if (worker) return worker;
    if (typeof Worker === "undefined") return null;
    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", (event: MessageEvent<OpenApiWorkerResponse>) => {
        if (event.data.id !== requestSeq) return;
        applyResult(event.data.result);
      });
      worker.addEventListener("error", () => {
        parsingBadge.hidden = true;
        errorEl.textContent = "Failed to parse specification in background worker.";
        errorEl.hidden = false;
      });
      return worker;
    } catch {
      return null;
    }
  };

  const scheduleParse = (immediate = false): void => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    const rawText = jsonInput.value;
    if (rawText.trim().length === 0) {
      requestSeq += 1;
      activeDoc = null;
      parsingBadge.hidden = true;
      errorEl.hidden = true;
      errorEl.textContent = "";
      jsonInput.removeAttribute("aria-invalid");
      docsEl.hidden = true;
      emptyState.hidden = false;
      return;
    }

    const dispatch = (): void => {
      const id = ++requestSeq;
      parsingBadge.hidden = false;
      const w = ensureWorker();
      if (w) {
        const msg: OpenApiWorkerRequest = { id, rawText };
        w.postMessage(msg);
        return;
      }
      // Fallback for rare environments without Web Workers
      applyResult(parseOpenApiSpec(rawText));
    };

    if (immediate) {
      dispatch();
    } else {
      debounceTimer = window.setTimeout(dispatch, PARSE_DEBOUNCE_MS);
    }
  };

  const setFilename = (name: string): void => {
    if (name) {
      filenameChip.textContent = name;
      filenameChip.hidden = false;
    } else {
      filenameChip.textContent = "";
      filenameChip.hidden = true;
    }
  };

  const handleFile = async (file: File): Promise<void> => {
    const fileError = validateSpecFile(file);
    if (fileError) {
      errorEl.textContent = fileError;
      errorEl.hidden = false;
      jsonInput.setAttribute("aria-invalid", "true");
      announce(fileError);
      return;
    }
    try {
      const text = await file.text();
      setFilename(file.name);
      jsonInput.value = text;
      scheduleParse(true);
      setMobileTab("preview");
    } catch {
      const msg = "Could not read the selected file.";
      errorEl.textContent = msg;
      errorEl.hidden = false;
      announce(msg);
    }
  };

  // Event wiring
  jsonInput.addEventListener("input", () => {
    setFilename("");
    scheduleParse(false);
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) void handleFile(file);
    fileInput.value = "";
  });

  inputPane.addEventListener("dragover", (event) => {
    event.preventDefault();
    inputPane.classList.add("dropzone-active");
  });

  inputPane.addEventListener("dragleave", (event) => {
    if (event.relatedTarget instanceof Node && inputPane.contains(event.relatedTarget)) return;
    inputPane.classList.remove("dropzone-active");
  });

  inputPane.addEventListener("drop", (event) => {
    event.preventDefault();
    inputPane.classList.remove("dropzone-active");
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  });

  loadSampleBtn.addEventListener("click", () => {
    setFilename("trail-notes-openapi.json");
    jsonInput.value = SAMPLE_OPENAPI_JSON;
    searchInput.value = "";
    activeTag = "all";
    scheduleParse(true);
    setMobileTab("preview");
  });

  clearBtn.addEventListener("click", () => {
    requestSeq += 1;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    setFilename("");
    jsonInput.value = "";
    searchInput.value = "";
    activeTag = "all";
    activeDoc = null;
    parsingBadge.hidden = true;
    errorEl.hidden = true;
    errorEl.textContent = "";
    jsonInput.removeAttribute("aria-invalid");
    docsEl.hidden = true;
    emptyState.hidden = false;
    groupsEl.replaceChildren();
    tagFiltersEl.replaceChildren();
    if (inputCollapsed) {
      inputCollapsed = false;
      grid.dataset.oasInputCollapsed = "false";
      inputToggleBtn.setAttribute("aria-expanded", "true");
      inputToggleBtn.textContent = "Hide input";
    }
    setMobileTab("input");
    jsonInput.focus();
    announce("Cleared specification.");
  });

  inputToggleBtn.addEventListener("click", () => {
    inputCollapsed = !inputCollapsed;
    grid.dataset.oasInputCollapsed = inputCollapsed ? "true" : "false";
    inputToggleBtn.setAttribute("aria-expanded", inputCollapsed ? "false" : "true");
    inputToggleBtn.textContent = inputCollapsed ? "Show input" : "Hide input";
  });

  for (const btn of mobileTabBtns) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.oasTab === "preview" ? "preview" : "input";
      setMobileTab(next);
    });
  }

  searchInput.addEventListener("input", () => {
    renderOperationGroups();
  });

  serverSelect.addEventListener("change", () => {
    if (!activeDoc) return;
    const baseUrl = getBaseUrl();
    const cards = groupsEl.querySelectorAll<HTMLDetailsElement>("details.oas-op");
    let idx = 0;
    for (const group of activeDoc.tags) {
      if (activeTag !== "all" && group.name !== activeTag) continue;
      const query = searchInput.value.trim().toLowerCase();
      for (const op of group.operations) {
        if (query) {
          const hay = [
            op.method,
            op.path,
            op.summary ?? "",
            op.description ?? "",
            op.operationId ?? "",
            ...op.tags,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(query)) continue;
        }
        const curlEl = cards[idx]?.querySelector<HTMLElement>("[data-oas-curl]");
        if (curlEl) {
          curlEl.textContent = buildCurlSnippet(op, baseUrl, activeDoc.securitySchemes);
        }
        idx += 1;
      }
    }
  });

  toggleAllBtn.addEventListener("click", () => {
    const ops = Array.from(groupsEl.querySelectorAll<HTMLDetailsElement>("details.oas-op"));
    const expand = toggleAllBtn.getAttribute("aria-expanded") !== "true";
    for (const details of ops) {
      details.open = expand;
    }
    syncToggleAllButton();
  });

  groupsEl.addEventListener(
    "toggle",
    (event) => {
      if (event.target instanceof HTMLDetailsElement && event.target.classList.contains("oas-op")) {
        syncToggleAllButton();
      }
    },
    { capture: true },
  );

  const disposeWorkspace = workspaceToggleBtn ? initWorkspaceToggle(workspaceToggleBtn) : null;

  window.addEventListener("pagehide", () => {
    if (debounceTimer !== null) window.clearTimeout(debounceTimer);
    disposeWorkspace?.();
    worker?.terminate();
    worker = null;
  });

  // Avoid redundant DOM rewrites on initial empty hydration (LCP protection)
  if (jsonInput.value.trim().length > 0) {
    scheduleParse(true);
  }
}
