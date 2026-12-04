const itemSelector = '[data-sidebar="menu-button"], [data-sidebar="menu-sub-button"]';
const contentSelector = '[data-sidebar="content"]';
const widgetSelector = '[role="menu"], [role="listbox"], [role="dialog"], [role="tree"], [role="grid"]';

function isNavigableItem(element: HTMLElement, content: HTMLElement): boolean {
	const widget = element.closest(widgetSelector);
	if (
		!element.matches("button:not(:disabled), a[href]") ||
		element.tabIndex < 0 ||
		element.closest(contentSelector) !== content ||
		element.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]') ||
		(widget && content.contains(widget)) ||
		element.getClientRects().length === 0
	) return false;

	const view = element.ownerDocument.defaultView;
	if (!view) return false;
	for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
		const style = view.getComputedStyle(ancestor);
		if (style.visibility === "hidden" || style.visibility === "collapse" ||
			style.contentVisibility === "hidden" || Number(style.opacity) === 0) return false;
	}
	return true;
}

/** Adds optional arrow navigation without changing the normal Tab order or activation behavior. */
export function navigateSidebarItems(event: KeyboardEvent, content: HTMLElement): void {
	if (
		event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey ||
		event.metaKey || event.shiftKey || (event.key !== "ArrowDown" && event.key !== "ArrowUp")
	) return;

	const target = event.target;
	const view = content.ownerDocument.defaultView;
	if (!view || !(target instanceof view.HTMLElement) ||
		!target.matches(itemSelector) ||
		(target.hasAttribute("aria-haspopup") && target.getAttribute("aria-haspopup") !== "false")
	) return;

	const items = Array.from(content.querySelectorAll<HTMLElement>(itemSelector))
		.filter((item) => isNavigableItem(item, content));
	const index = items.indexOf(target);
	if (index === -1 || items.length < 2) return;

	const direction = event.key === "ArrowDown" ? 1 : -1;
	const next = items[(index + direction + items.length) % items.length];
	next.focus();
	if (content.ownerDocument.activeElement === next) event.preventDefault();
}
