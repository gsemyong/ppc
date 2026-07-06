import { Fragment, h, type UINode } from "framework/ui";

export { Fragment };

export function jsx(type: Parameters<typeof h>[0], props: Record<string, unknown>): UINode {
  return h(type, props);
}

export function jsxs(type: Parameters<typeof h>[0], props: Record<string, unknown>): UINode {
  return h(type, props);
}

export namespace JSX {
  export type Element = UINode;
  export type ElementChildrenAttribute = { children: {} };
  export interface IntrinsicElements {}
}
