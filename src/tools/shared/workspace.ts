/**
 * Strictly in-memory full-viewport Focus Mode toggle for split-pane developer tools.
 * Never persists to localStorage or modifies URL/history state.
 */
export function initWorkspaceToggle(
  button: HTMLButtonElement,
  onChange?: (expanded: boolean) => void,
): () => void {
  const root = document.documentElement;
  let expanded = false;

  const apply = (next: boolean): void => {
    expanded = next;
    if (next) {
      root.setAttribute("data-workspace", "expanded");
    } else {
      root.removeAttribute("data-workspace");
    }
    button.setAttribute("aria-pressed", next ? "true" : "false");
    button.title = next ? "Exit full-width workspace" : "Expand to full-width workspace";
    onChange?.(next);
  };

  apply(false);

  const onClick = (): void => {
    apply(!expanded);
  };

  const onPageHide = (): void => {
    if (expanded) {
      apply(false);
    }
  };

  button.addEventListener("click", onClick);
  window.addEventListener("pagehide", onPageHide);

  return () => {
    button.removeEventListener("click", onClick);
    window.removeEventListener("pagehide", onPageHide);
    apply(false);
  };
}
