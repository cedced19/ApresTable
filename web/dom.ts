type Child = Node | string | null | undefined | false;
type Attribute = string | number | boolean | undefined | ((event: Event) => void);

/**
 * Creates an element. Texts are always added as text, never read as HTML.
 * Functions become event listeners: { onclick: … }.
 */
export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  attributes: Record<string, Attribute> = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (typeof value === "function") element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : String(value));
  }
  element.append(...children.filter((child): child is Node | string => typeof child === "string" || child instanceof Node));
  return element;
}

/** Replaces the content, keeping the keyboard focus on the same `data-key`. */
export function fill(container: HTMLElement, ...children: Child[]) {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && container.contains(active) ? active.dataset.key : undefined;
  container.replaceChildren(...children.filter((child): child is Node | string => typeof child === "string" || child instanceof Node));
  if (key) container.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });
}

/** A panel sliding over the screen. It is removed from the page once closed. */
export function openPanel(title: string, closeLabel: string, closeIcon: Node, ...children: Child[]): HTMLDialogElement {
  const panel = h(
    "dialog",
    { class: "panel", "aria-label": title },
    h(
      "header",
      { class: "panel-head" },
      h("h2", {}, title),
      h("button", { type: "button", class: "round", "aria-label": closeLabel, onclick: () => panel.close() }, closeIcon),
    ),
    ...children,
  );
  panel.addEventListener("close", () => panel.remove());
  panel.addEventListener("click", (event) => {
    if (event.target === panel) panel.close(); // a tap outside the panel
  });
  document.body.append(panel);
  panel.showModal();
  return panel;
}
