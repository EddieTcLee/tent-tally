/**
 * Minimal DOM builder. Children that are strings become text nodes, so untrusted text (campsite
 * names, names from share links) can be passed straight in — never build HTML from strings.
 */

export type AttrValue = string | number | boolean | null | undefined;
export type Child = Node | string | null | undefined | false;

type Handlers = { [E in keyof HTMLElementEventMap]?: (ev: HTMLElementEventMap[E]) => void };

export interface Props {
  class?: string;
  attrs?: Record<string, AttrValue>;
  on?: Handlers;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (tag === 'button') el.setAttribute('type', 'button');
  if (props?.class) el.className = props.class;
  for (const [name, value] of Object.entries(props?.attrs ?? {})) setAttr(el, name, value);
  for (const [type, fn] of Object.entries(props?.on ?? {})) el.addEventListener(type, fn as EventListener);
  el.append(...present(children));
  return el;
}

/** Replaces an element's children; accepts the same optional children as `h`. */
export function fill(el: Element, ...children: Child[]): void {
  el.replaceChildren(...present(children));
}

function present(children: Child[]): (Node | string)[] {
  return children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false);
}

/** `true` sets an empty attribute; `false`, null and undefined remove it. Use String(bool) for aria-*. */
export function setAttr(el: Element, name: string, value: AttrValue): void {
  if (value === null || value === undefined || value === false) el.removeAttribute(name);
  else el.setAttribute(name, value === true ? '' : String(value));
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Stroke icon on a 24×24 grid; decorative, so the owning control needs its own label. */
export function icon(paths: readonly string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export const ICONS = {
  undo: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  redo: ['M15 14l5-5-5-5', 'M20 9H9.5a5.5 5.5 0 0 0 0 11H13'],
  chevronUp: ['M6 15l6-6 6 6'],
} as const;

export function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))
  );
}
