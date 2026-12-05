/** Move focus between rendered message buttons, opening the destination in split view. */
export function navigateRows(event: KeyboardEvent, openMessage = false): void {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.target !== event.currentTarget || !(event.currentTarget instanceof HTMLElement)) return;
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;

  const control = event.currentTarget;
  const current = control.matches("[data-message-row]")
    ? control
    : control.closest("li")?.querySelector<HTMLButtonElement>("[data-message-row]");
  if (!current) return;
  const list = current.closest("[data-mail-list]");
  if (!list) return;
  const view = current.ownerDocument.defaultView;
  if (!view) return;

  // Collapsing content may remain mounted during its outro transition.
  const rows = Array.from(list.querySelectorAll<HTMLButtonElement>("[data-message-row]"))
    .filter((row) => {
      if (row.disabled || row.closest("[data-mail-list]") !== list ||
        row.closest('[data-state="closed"], [hidden], [inert], [aria-hidden="true"]') ||
        row.getClientRects().length === 0 || view.getComputedStyle(row).visibility !== "visible") return false;
      for (let ancestor: HTMLElement | null = row; ancestor; ancestor = ancestor.parentElement) {
        const style = view.getComputedStyle(ancestor);
        if (style.contentVisibility === "hidden" || Number(style.opacity) === 0) return false;
      }
      return true;
    });
  const index = rows.findIndex((row) => row === current);
  if (index === -1) return;

  const nextIndex = event.key === "Home" ? 0
    : event.key === "End" ? rows.length - 1
    : event.key === "ArrowUp" ? Math.max(index - 1, 0)
    : Math.min(index + 1, rows.length - 1);
  event.preventDefault();
  if (nextIndex !== index) {
    rows[nextIndex].focus({ preventScroll: true });
    rows[nextIndex].scrollIntoView({ block: "nearest", inline: "nearest" });
    if (openMessage && control === current) rows[nextIndex].click();
  }
}
