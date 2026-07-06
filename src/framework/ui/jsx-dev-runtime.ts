import { Fragment, h, type UINode } from "framework/ui";

export { Fragment };

export function jsxDEV(
  type: Parameters<typeof h>[0],
  props: Record<string, unknown>,
  _key?: unknown,
  _isStaticChildren?: boolean,
  _source?: unknown,
  _self?: unknown,
): UINode {
  return h(type, props);
}

export namespace JSX {
  export type Element = UINode;
  export type ElementChildrenAttribute = { children: {} };
  export interface IntrinsicElements {}
}
