/**
 * Strictly in-memory full-viewport Focus Mode toggle for split-pane developer tools.
 * Never persists to localStorage or modifies URL/history state.
 */
export function initWorkspaceToggle(
  button: HTMLButtonElement,
  onChange?: (expanded: boolean) => void,
): () => void {
  const root = document.documentElement;

  const apply = (expanded: boolean): void => {
    if (expanded) {
      root.setAttribute("data-workspace", "expanded");
    } else {
      root.removeAttribute("data-workspace");
    }
    button.setAttribute("aria-pressed", expanded ? "true" : "false");
    button.title = expanded ? "Exit full-width workspace" : "Expand to full-width workspace";
    onChange?.(expanded);
  };

  let expanded = false;
  apply(false);

  const onClick = (): void => {
    expanded = !expanded;
    apply(expanded);
  };

  const onPageHide = (): void => {
    if (expanded) {
      expanded = false;
      root.removeAttribute("data-workspace");
    }
  };

  button.addEventListener("click", onClick);
  window.addEventListener("pagehide", onPageHide);

  return () => {
    button.removeEventListener("click", onClick);
    window.removeEventListener("pagehide", onPageHide);
    root.removeAttribute("data-workspace");
  };
}
