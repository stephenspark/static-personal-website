interface CommandEventLike extends Event {
  readonly command: string;
  readonly source: HTMLElement | null;
}

const copyTimers = new WeakMap<HTMLButtonElement, number>();
let lastCopyFeedback = "";
let copyDelegationBound = false;

export function reportCopyFeedback(
  button: HTMLButtonElement,
  ok: boolean,
  successLabel = "Copied",
): void {
  const tip = button.parentElement?.querySelector<HTMLElement>("[data-copy-tip]");
  const prevTimer = copyTimers.get(button);
  if (prevTimer !== undefined) window.clearTimeout(prevTimer);

  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");

  let message = ok ? successLabel : "Copy failed";
  if (message === lastCopyFeedback) message += "\u00A0";
  lastCopyFeedback = message;

  if (tip) {
    tip.textContent = "";
    tip.dataset.visible = "true";
  }
  button.getBoundingClientRect();
  button.setAttribute(ok ? "data-copied" : "data-failed", "");

  if (tip) {
    requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }

  const timer = window.setTimeout(() => {
    button.removeAttribute("data-copied");
    button.removeAttribute("data-failed");
    if (tip) {
      tip.dataset.visible = "false";
      tip.textContent = "";
    }
  }, 2200);
  copyTimers.set(button, timer);
}

export async function copyTextWithFeedback(
  button: HTMLButtonElement,
  text: string,
  successLabel = "Copied",
): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopyFeedback(button, true, successLabel);
  } catch {
    reportCopyFeedback(button, false);
  }
}

async function copyFromTarget(button: HTMLButtonElement, target: HTMLElement): Promise<void> {
  const text =
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target.value
      : (target.innerText || target.textContent || "").trim();
  const label = button.dataset.copyLabel || "Copied";
  await copyTextWithFeedback(button, text, label);
}

/**
 * Bind document-level copy command handling using Invoker Commands (`command="--copy"`)
 * when supported, with a single-path click fallback for older browsers.
 */
export function initCopyButtons(): void {
  if (copyDelegationBound) return;
  copyDelegationBound = true;

  if ("CommandEvent" in window) {
    document.addEventListener(
      "command",
      (event: Event) => {
        const cmdEvent = event as CommandEventLike;
        if (
          cmdEvent.command === "--copy" &&
          cmdEvent.source instanceof HTMLButtonElement &&
          cmdEvent.target instanceof HTMLElement
        ) {
          void copyFromTarget(cmdEvent.source, cmdEvent.target);
        }
      },
      true,
    );
  } else {
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented) return;
      const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        'button[command="--copy"]',
      );
      if (!button) return;
      const targetId = button.getAttribute("commandfor");
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) void copyFromTarget(button, target);
    });
  }
}
