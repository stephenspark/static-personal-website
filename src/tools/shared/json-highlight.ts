/**
 * Safe, zero-innerHTML JSON syntax highlighter that builds DOM nodes directly from
 * a formatted JSON string so user-supplied payloads can never inject HTML/XSS.
 */
const JSON_TOKEN_RE =
  /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

const MAX_HIGHLIGHT_CHARS = 120_000;
const MAX_HIGHLIGHT_TOKENS = 4_000;

export interface HighlightBudget {
  remainingTokens: number;
}

export function renderHighlightedJson(
  container: HTMLElement,
  formattedJson: string,
  budget?: HighlightBudget,
): void {
  if (!formattedJson) {
    container.textContent = "";
    return;
  }

  // For massive payloads, exhausted per-operation token budgets, or truncated JSON
  // (which may cut inside a string literal), fall back to raw textContent to stay
  // responsive and avoid token-explosion DOM trees.
  if (
    formattedJson.length > MAX_HIGHLIGHT_CHARS ||
    formattedJson.endsWith("\n... (truncated)") ||
    (budget !== undefined && budget.remainingTokens <= 0)
  ) {
    container.textContent = formattedJson;
    return;
  }

  const limit = budget
    ? Math.min(MAX_HIGHLIGHT_TOKENS, budget.remainingTokens)
    : MAX_HIGHLIGHT_TOKENS;
  const frag = document.createDocumentFragment();
  let lastIndex = 0;
  let tokenCount = 0;

  for (const match of formattedJson.matchAll(JSON_TOKEN_RE)) {
    tokenCount += 1;
    if (tokenCount > limit) {
      if (budget) budget.remainingTokens = 0;
      container.textContent = formattedJson;
      return;
    }
    const start = match.index;
    if (start > lastIndex) {
      frag.append(document.createTextNode(formattedJson.slice(lastIndex, start)));
    }

    const token = match[0];
    const colonSuffix = match[2];

    if (colonSuffix) {
      const keyPart = token.slice(0, token.length - colonSuffix.length);
      const span = document.createElement("span");
      span.className = "tok-key";
      span.textContent = keyPart;
      frag.append(span, document.createTextNode(colonSuffix));
    } else {
      const span = document.createElement("span");
      if (token.startsWith('"')) {
        span.className = "tok-str";
      } else if (token === "true" || token === "false") {
        span.className = "tok-bool";
      } else if (token === "null") {
        span.className = "tok-null";
      } else {
        span.className = "tok-num";
      }
      span.textContent = token;
      frag.append(span);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < formattedJson.length) {
    frag.append(document.createTextNode(formattedJson.slice(lastIndex)));
  }

  if (budget) {
    budget.remainingTokens = Math.max(0, budget.remainingTokens - tokenCount);
  }
  container.replaceChildren(frag);
}
