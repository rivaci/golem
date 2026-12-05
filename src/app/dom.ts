/** A new element with the given properties and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A tooltip, followed by its shortcut when it has one: "Undo (Ctrl+Z)". */
export function withShortcut(text: string, shortcut: string): string {
  return shortcut ? `${text} (${shortcut})` : text;
}
