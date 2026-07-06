import { isModel, model, type Model, type Readable, type Unsubscribe } from "framework/ui/state";

export type UINode = UIElement | string | number | boolean | null | undefined | UINode[];

export type UIComponent<Props = {}> = (props: Props & { children?: UINode }) => UINode;

export type UIElement = {
  kind: "ui.element";
  type: string | typeof Fragment | UIComponent<any>;
  props: Record<string, unknown>;
  children: UINode[];
};

export type SizeToken = "xs" | "sm" | "md" | "lg" | "xl";
export type ToneToken = "neutral" | "assistive" | "accent" | "danger" | "muted";

export type UITokens = {
  color: {
    page: string;
    surface: string;
    surfaceRaised: string;
    text: string;
    muted: string;
    border: string;
    accent: string;
    accentText: string;
    assistiveSurface: string;
    assistiveBorder: string;
    danger: string;
  };
  space: Record<SizeToken, string>;
  radius: Record<Exclude<SizeToken, "xl">, string>;
  font: {
    body: string;
    sizeSm: string;
    sizeMd: string;
    sizeLg: string;
    headingSm: string;
    headingMd: string;
    headingLg: string;
  };
  density: {
    controlHeight: string;
    compactControlHeight: string;
    rowPadding: string;
  };
  motion: {
    duration: string;
    easing: string;
  };
};

export type TokenOverrides = Partial<{
  color: Partial<UITokens["color"]>;
  space: Partial<UITokens["space"]>;
  radius: Partial<UITokens["radius"]>;
  font: Partial<UITokens["font"]>;
  density: Partial<UITokens["density"]>;
  motion: Partial<UITokens["motion"]>;
}>;

export type RouteRenderCtx<App = unknown> = {
  App: App;
  Resources: unknown;
  Navigation: unknown;
  Params: Record<string, string>;
};

export type RouteDef<Ctx = RouteRenderCtx> = {
  path: string;
  guard?: (ctx: Ctx) => true | false | UINode | { route: string; params?: unknown; query?: unknown };
  redirect?: (ctx: Ctx) => { route: string; params?: unknown; query?: unknown } | null | undefined;
  render: (ctx: Ctx) => UINode;
};

export type ComponentState = {
  value<T>(name: string, initial: T): Model<T>;
  text(name: string, initial?: string): Model<string>;
  boolean(name: string, initial?: boolean): Model<boolean>;
  list<T>(name: string, initial?: T[]): Model<T[]>;
};

type RenderScope = {
  invalidate(): void;
  addCleanup(cleanup: Unsubscribe): void;
};

type ElementTagMap = {
  a: HTMLAnchorElement;
  article: HTMLElement;
  aside: HTMLElement;
  button: HTMLButtonElement;
  canvas: HTMLCanvasElement;
  dialog: HTMLDialogElement;
  div: HTMLDivElement;
  form: HTMLFormElement;
  h1: HTMLHeadingElement;
  h2: HTMLHeadingElement;
  h3: HTMLHeadingElement;
  img: HTMLImageElement;
  input: HTMLInputElement;
  label: HTMLLabelElement;
  li: HTMLLIElement;
  main: HTMLElement;
  ol: HTMLOListElement;
  option: HTMLOptionElement;
  p: HTMLParagraphElement;
  progress: HTMLProgressElement;
  section: HTMLElement;
  select: HTMLSelectElement;
  span: HTMLSpanElement;
  table: HTMLTableElement;
  tbody: HTMLTableSectionElement;
  td: HTMLTableCellElement;
  th: HTMLTableCellElement;
  thead: HTMLTableSectionElement;
  tr: HTMLTableRowElement;
  ul: HTMLUListElement;
  video: HTMLVideoElement;
};

export type ChoiceOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type TabOption = {
  id: string;
  label: string;
  panel?: UINode;
  disabled?: boolean;
};

export type TableColumn = {
  key: string;
  label: string;
};

export type TableRow = Record<string, UINode>;

let currentScope: RenderScope | null = null;
const componentState = new Map<string, Model<unknown>>();

export const Fragment = Symbol("Fragment");

export const defaultTokens: UITokens = {
  color: {
    page: "#f5f7fb",
    surface: "#ffffff",
    surfaceRaised: "#ffffff",
    text: "#1f2933",
    muted: "#5f6b7a",
    border: "#d8dee8",
    accent: "#226f54",
    accentText: "#ffffff",
    assistiveSurface: "#eef7f1",
    assistiveBorder: "#cfe7d6",
    danger: "#b42318",
  },
  space: {
    xs: "4px",
    sm: "8px",
    md: "12px",
    lg: "16px",
    xl: "24px",
  },
  radius: {
    xs: "3px",
    sm: "5px",
    md: "8px",
    lg: "10px",
  },
  font: {
    body: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    sizeSm: "13px",
    sizeMd: "15px",
    sizeLg: "18px",
    headingSm: "15px",
    headingMd: "18px",
    headingLg: "32px",
  },
  density: {
    controlHeight: "40px",
    compactControlHeight: "36px",
    rowPadding: "8px",
  },
  motion: {
    duration: "140ms",
    easing: "ease",
  },
};

export function mergeTokens(base: UITokens, overrides: TokenOverrides = {}): UITokens {
  return {
    color: { ...base.color, ...overrides.color },
    space: { ...base.space, ...overrides.space },
    radius: { ...base.radius, ...overrides.radius },
    font: { ...base.font, ...overrides.font },
    density: { ...base.density, ...overrides.density },
    motion: { ...base.motion, ...overrides.motion },
  };
}

export function h(
  type: UIElement["type"],
  props: Record<string, unknown> | null,
  ...children: UINode[]
): UIElement {
  const { children: propChildren, ...rest } = props ?? {};
  const nextChildren =
    children.length > 0 ? children : propChildren === undefined ? [] : [propChildren];
  return {
    kind: "ui.element",
    type,
    props: rest,
    children: normalizeChildren(nextChildren),
  };
}

export function AppShell(props: { title: string; subtitle?: string; children?: UINode }): UINode {
  return h(
    "AppShell",
    props,
    h("Heading", { level: 1 }, props.title),
    props.subtitle ? h("Text", { tone: "muted" }, props.subtitle) : null,
    props.children,
  );
}

export function RouteView(props: { children?: UINode }): UINode {
  return h("RouteView", props, props.children);
}

export function Stack(props: {
  children?: UINode;
  direction?: "row" | "column";
  gap?: SizeToken;
  page?: boolean;
  align?: "start" | "center" | "end" | "stretch";
}): UINode {
  return h("Stack", props, props.children);
}

export function Grid(props: {
  children?: UINode;
  columns?: string;
  gap?: SizeToken;
  responsive?: boolean;
}): UINode {
  return h("Grid", props, props.children);
}

export function View(props: {
  children?: UINode;
  tone?: ToneToken;
  padding?: SizeToken;
  radius?: Exclude<SizeToken, "xl">;
  border?: boolean;
  minHeight?: string;
  as?: "div" | "article" | "aside" | "section";
}): UINode {
  return h("View", props, props.children);
}

export function Text(props: {
  children?: UINode;
  tone?: ToneToken;
  weight?: "regular" | "strong";
  size?: "sm" | "md" | "lg";
}): UINode {
  return h("Text", props, props.children);
}

export function Heading(props: { children?: UINode; level?: 1 | 2 | 3 }): UINode {
  return h("Heading", props, props.children);
}

export function Button(props: {
  children?: UINode;
  onPress?: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean | Readable<boolean>;
  command?: string;
}): UINode {
  return h("Button", props, props.children);
}

export function Link(props: { children?: UINode; href: string }): UINode {
  return h("Link", props, props.children);
}

export function Tabs(props: {
  tabs: readonly TabOption[];
  active?: Model<string> | string;
  onChange?: (id: string) => void;
}): UINode {
  return h("Tabs", props);
}

export function Dialog(props: {
  children?: UINode;
  open: boolean | Readable<boolean>;
  title?: string;
  onClose?: () => void;
}): UINode {
  return h("Dialog", props, props.children);
}

export function Menu(props: {
  label?: string;
  items: readonly ChoiceOption[];
  onSelect?: (value: string) => void;
}): UINode {
  return h("Menu", props);
}

export function Field(props: {
  value: Model<string>;
  placeholder?: string;
  label?: string;
  description?: string;
  error?: string | Readable<string | null | undefined>;
  required?: boolean;
  submitLabel?: string;
}): UINode {
  return h("Field", props);
}

export function Select(props: {
  value: Model<string>;
  options: readonly ChoiceOption[];
  label?: string;
}): UINode {
  return h("Select", props);
}

export function Checkbox(props: { checked: Model<boolean>; label?: string }): UINode {
  return h("Checkbox", props);
}

export function Radio(props: {
  value: Model<string>;
  options: readonly ChoiceOption[];
  name?: string;
  label?: string;
}): UINode {
  return h("Radio", props);
}

export function Switch(props: { checked: Model<boolean>; label?: string }): UINode {
  return h("Switch", props);
}

export function Slider(props: {
  value: Model<number>;
  min?: number;
  max?: number;
  step?: number;
  label?: string;
}): UINode {
  return h("Slider", props);
}

export function Form(props: { children?: UINode; onSubmit?: () => void }): UINode {
  return h("Form", props, props.children);
}

export function List<T>(props: {
  each: readonly T[];
  page?: { offset?: number; size: number };
  empty?: UINode;
  children: (item: T, index: number) => UINode;
}): UINode {
  return h("List", props);
}

export function For<T>(props: {
  each: readonly T[];
  page?: { offset?: number; size: number };
  empty?: UINode;
  children: (item: T, index: number) => UINode;
}): UINode {
  return List(props);
}

export function Show(props: { when: unknown; children?: UINode; fallback?: UINode }): UINode {
  return props.when ? props.children : props.fallback;
}

export function Slot(props: { children?: UINode }): UINode {
  return h("Slot", props, props.children);
}

export function Table(props: {
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
}): UINode {
  return h("Table", props);
}

export function Toast(props: { children?: UINode; tone?: ToneToken }): UINode {
  return h("Toast", props, props.children);
}

export function Status(props: {
  children?: UINode;
  kind: "loading" | "error" | "empty" | "success";
  title?: string;
  action?: UINode;
}): UINode {
  return h("Status", props, props.children);
}

export function Progress(props: { value?: number; max?: number; label?: string }): UINode {
  return h("Progress", props);
}

export function Skeleton(props: { label?: string }): UINode {
  return h("Skeleton", props);
}

export function Media(props: {
  src: string;
  alt?: string;
  kind?: "image" | "video";
  controls?: boolean;
}): UINode {
  return h("Media", props);
}

export function Canvas(props: { label?: string }): UINode {
  return h("Canvas", props);
}

export function createComponentState(scope: string): ComponentState {
  const stateFor = <T>(name: string, initial: T, create: (initial: T) => Model<T>) => {
    const key = `${scope}:${name}`;
    const existing = componentState.get(key);
    if (existing) return existing as Model<T>;
    const next = create(initial);
    componentState.set(key, next as Model<unknown>);
    return next;
  };

  return {
    value(name, initial) {
      return stateFor(name, initial, model.value);
    },
    text(name, initial = "") {
      return stateFor(name, initial, model.text);
    },
    boolean(name, initial = false) {
      return stateFor(name, initial, model.boolean);
    },
    list(name, initial = []) {
      return stateFor(name, initial, model.list);
    },
  };
}

export function useResource<T extends { subscribe(fn: (scope: any) => void): Unsubscribe }>(
  scope: T,
): T {
  const renderScope = currentScope;
  if (renderScope) {
    let initialized = false;
    renderScope.addCleanup(
      scope.subscribe(() => {
        if (!initialized) {
          initialized = true;
          return;
        }
        renderScope.invalidate();
      }),
    );
  }
  return scope;
}

export function renderUI(
  render: UINode | (() => UINode),
  target: HTMLElement,
  opts: { tokens?: TokenOverrides } = {},
): Unsubscribe {
  const tokens = mergeTokens(defaultTokens, opts.tokens);
  let disposed = false;
  let queued = false;
  let cleanups: Unsubscribe[] = [];

  const scope: RenderScope = {
    invalidate() {
      if (queued || disposed) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        rerender();
      });
    },
    addCleanup(cleanup) {
      cleanups.push(cleanup);
    },
  };

  const rerender = () => {
    if (disposed) return;
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
    applyTokens(target.ownerDocument, tokens);
    installBaseStyles(target.ownerDocument);
    const previousScope = currentScope;
    currentScope = scope;
    try {
      const node = typeof render === "function" ? render() : render;
      target.replaceChildren(renderNode(node, tokens, scope));
    } finally {
      currentScope = previousScope;
    }
  };

  rerender();

  return () => {
    disposed = true;
    for (const cleanup of cleanups) cleanup();
    cleanups = [];
  };
}

function renderNode(node: UINode, tokens: UITokens, scope: RenderScope): Node {
  const document = globalThis.document;
  if (node === null || node === undefined || node === false || node === true) {
    return document.createTextNode("");
  }
  if (typeof node === "string" || typeof node === "number") {
    return document.createTextNode(String(node));
  }
  if (Array.isArray(node)) {
    const fragment = document.createDocumentFragment();
    for (const child of node) fragment.append(renderNode(child, tokens, scope));
    return fragment;
  }
  if (node.type === Fragment) {
    return renderNode(node.children, tokens, scope);
  }
  if (typeof node.type === "function") {
    const previousScope = currentScope;
    currentScope = scope;
    try {
      return renderNode(node.type({ ...node.props, children: node.children }), tokens, scope);
    } finally {
      currentScope = previousScope;
    }
  }
  return renderPrimitive(node, tokens, scope);
}

function renderPrimitive(node: UIElement, tokens: UITokens, scope: RenderScope): Node {
  switch (node.type) {
    case "AppShell": {
      const main = element("main", "ui-app-shell");
      appendChildren(main, node.children, tokens, scope);
      return main;
    }
    case "RouteView": {
      const section = element("section", "ui-route-view");
      section.setAttribute("aria-live", "polite");
      appendChildren(section, node.children, tokens, scope);
      return section;
    }
    case "Stack": {
      const stack = element("div", "ui-stack");
      setData(stack, "direction", stringProp(node, "direction", "column"));
      setData(stack, "gap", stringProp(node, "gap", "md"));
      if (node.props.page) stack.dataset.page = "true";
      setData(stack, "align", stringProp(node, "align", "stretch"));
      appendChildren(stack, node.children, tokens, scope);
      return stack;
    }
    case "Grid": {
      const grid = element("div", "ui-grid");
      setStyle(grid, "gridTemplateColumns", stringProp(node, "columns", "minmax(0, 1fr)"));
      setData(grid, "gap", stringProp(node, "gap", "md"));
      if (node.props.responsive !== false) grid.dataset.responsive = "true";
      appendChildren(grid, node.children, tokens, scope);
      return grid;
    }
    case "View": {
      const tag = stringProp(node, "as", "div") as "div";
      const view = element(tag, "ui-view");
      setData(view, "tone", stringProp(node, "tone", "neutral"));
      setData(view, "padding", stringProp(node, "padding", "md"));
      setData(view, "radius", stringProp(node, "radius", "md"));
      if (node.props.border !== false) view.dataset.border = "true";
      if (typeof node.props.minHeight === "string")
        setStyle(view, "minHeight", node.props.minHeight);
      appendChildren(view, node.children, tokens, scope);
      return view;
    }
    case "Text": {
      const text = element("p", "ui-text");
      setData(text, "tone", stringProp(node, "tone", "neutral"));
      setData(text, "weight", stringProp(node, "weight", "regular"));
      setData(text, "size", stringProp(node, "size", "md"));
      appendChildren(text, node.children, tokens, scope);
      return text;
    }
    case "Heading": {
      const level = numberProp(node, "level", 2);
      const heading = element(level === 1 ? "h1" : level === 3 ? "h3" : "h2", "ui-heading");
      appendChildren(heading, node.children, tokens, scope);
      return heading;
    }
    case "Button": {
      const button = element("button", "ui-button");
      button.type = "button";
      setData(button, "variant", stringProp(node, "variant", "primary"));
      button.dataset.command = typeof node.props.command === "string" ? node.props.command : "";
      const disabled = node.props.disabled;
      if (isReadable(disabled)) {
        button.disabled = Boolean(disabled.value);
        scope.addCleanup(
          disabled.subscribe((value) => {
            button.disabled = Boolean(value);
          }),
        );
      } else {
        button.disabled = Boolean(disabled);
      }
      const onPress = node.props.onPress;
      if (typeof onPress === "function") {
        button.addEventListener("click", () => onPress());
      }
      appendChildren(button, node.children, tokens, scope);
      return button;
    }
    case "Link": {
      const link = element("a", "ui-link");
      const href = node.props.href;
      link.href = typeof href === "string" ? href : "#";
      appendChildren(link, node.children, tokens, scope);
      return link;
    }
    case "Tabs": {
      const tabs = arrayProp<TabOption>(node, "tabs");
      const activeProp = node.props.active;
      const activeId = activeTabId(tabs, activeProp);
      const root = element("div", "ui-tabs");
      const tablist = element("div", "ui-tab-list");
      tablist.setAttribute("role", "tablist");
      const panelRoot = element("div", "ui-tab-panels");

      if (isReadable(activeProp)) {
        scope.addCleanup(activeProp.subscribe(() => scope.invalidate()));
      }

      tabs.forEach((tab, index) => {
        const id = tab.id || String(index);
        const selected = id === activeId;
        const button = element("button", "ui-tab");
        button.type = "button";
        button.textContent = tab.label;
        button.disabled = Boolean(tab.disabled);
        button.id = `ui-tab-${id}`;
        button.tabIndex = selected ? 0 : -1;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", selected ? "true" : "false");
        button.setAttribute("aria-controls", `ui-tab-panel-${id}`);
        button.dataset.active = selected ? "true" : "false";
        button.addEventListener("click", () => {
          if (isModel<string>(activeProp)) activeProp.set(id);
          const onChange = node.props.onChange;
          if (typeof onChange === "function") onChange(id);
        });
        button.addEventListener("keydown", (event) => {
          const key = (event as KeyboardEvent).key;
          if (key !== "ArrowRight" && key !== "ArrowLeft") return;
          const direction = key === "ArrowRight" ? 1 : -1;
          const nextTab = enabledTab(tabs, index, direction);
          if (!nextTab) return;
          event.preventDefault();
          if (isModel<string>(activeProp)) activeProp.set(nextTab.id);
          const onChange = node.props.onChange;
          if (typeof onChange === "function") onChange(nextTab.id);
          queueMicrotask(() => {
            document.getElementById(`ui-tab-${nextTab.id}`)?.focus();
          });
        });
        tablist.append(button);

        if (selected) {
          const panel = element("div", "ui-tab-panel");
          panel.id = `ui-tab-panel-${id}`;
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", `ui-tab-${id}`);
          panel.append(renderNode(tab.panel, tokens, scope));
          panelRoot.append(panel);
        }
      });

      root.append(tablist, panelRoot);
      return root;
    }
    case "Dialog": {
      const dialog = element("dialog", "ui-dialog");
      const open = node.props.open;
      dialog.open = isReadable(open) ? Boolean(open.value) : Boolean(open);
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      if (isReadable(open)) {
        scope.addCleanup(
          open.subscribe((value) => {
            dialog.open = Boolean(value);
          }),
        );
      }
      if (typeof node.props.title === "string") {
        const heading = element("h2", "ui-dialog-title");
        heading.id = "ui-dialog-title";
        heading.textContent = node.props.title;
        dialog.setAttribute("aria-labelledby", heading.id);
        dialog.append(heading);
      }
      const onClose = node.props.onClose;
      if (typeof onClose === "function") {
        const close = element("button", "ui-dialog-close");
        close.type = "button";
        close.textContent = "Close";
        close.addEventListener("click", () => onClose());
        dialog.addEventListener("close", () => onClose());
        dialog.append(close);
        if (dialog.open) queueMicrotask(() => close.focus());
      }
      appendChildren(dialog, node.children, tokens, scope);
      return dialog;
    }
    case "Menu": {
      const root = element("div", "ui-menu");
      const trigger = element("button", "ui-menu-trigger");
      trigger.type = "button";
      trigger.textContent = stringProp(node, "label", "Menu");
      trigger.setAttribute("aria-haspopup", "menu");
      trigger.setAttribute("aria-expanded", "true");
      const items = element("ul", "ui-menu-items");
      items.setAttribute("role", "menu");
      const onSelect = node.props.onSelect;
      const menuButtons: HTMLButtonElement[] = [];
      for (const item of arrayProp<ChoiceOption>(node, "items")) {
        const li = element("li", "ui-menu-item");
        li.setAttribute("role", "none");
        const button = element("button", "ui-menu-command");
        button.type = "button";
        button.textContent = item.label;
        button.disabled = Boolean(item.disabled);
        button.setAttribute("role", "menuitem");
        button.addEventListener("click", () => {
          if (typeof onSelect === "function") onSelect(item.value);
        });
        button.addEventListener("keydown", (event) => {
          const key = (event as KeyboardEvent).key;
          if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Escape") return;
          event.preventDefault();
          if (key === "Escape") {
            trigger.focus();
            return;
          }
          const index = menuButtons.indexOf(button);
          const direction = key === "ArrowDown" ? 1 : -1;
          menuButtons[(index + direction + menuButtons.length) % menuButtons.length]?.focus();
        });
        menuButtons.push(button);
        li.append(button);
        items.append(li);
      }
      trigger.addEventListener("keydown", (event) => {
        const key = (event as KeyboardEvent).key;
        if (key !== "ArrowDown" && key !== "Enter" && key !== " ") return;
        event.preventDefault();
        menuButtons[0]?.focus();
      });
      root.append(trigger, items);
      return root;
    }
    case "Field": {
      const label = element("label", "ui-field");
      if (typeof node.props.label === "string") {
        const labelText = element("span", "ui-field-label");
        labelText.textContent = node.props.label;
        label.append(labelText);
      }
      const input = element("input", "ui-input");
      const value = node.props.value;
      if (!isModel<string>(value)) throw new Error("Field requires an framework state model");
      input.value = value.value;
      const placeholder = node.props.placeholder;
      if (typeof placeholder === "string") input.placeholder = placeholder;
      input.setAttribute("autocomplete", "off");
      if (node.props.required) {
        input.required = true;
        input.setAttribute("aria-required", "true");
      }
      if (typeof node.props.description === "string") {
        const description = element("span", "ui-field-description");
        description.textContent = node.props.description;
        label.append(description);
      }
      input.addEventListener("input", () => value.set(input.value));
      scope.addCleanup(
        value.subscribe((nextValue) => {
          if (input.value !== nextValue) input.value = nextValue;
        }),
      );
      label.append(input);
      appendFieldError(label, input, node.props.error, scope);
      return label;
    }
    case "Select": {
      const label = element("label", "ui-field");
      appendLabelText(label, node.props.label);
      const select = element("select", "ui-select");
      const value = node.props.value;
      if (!isModel<string>(value)) throw new Error("Select requires an framework state model");
      select.value = value.value;
      for (const item of arrayProp<ChoiceOption>(node, "options")) {
        const option = element("option", "ui-select-option");
        option.value = item.value;
        option.textContent = item.label;
        option.disabled = Boolean(item.disabled);
        select.append(option);
      }
      select.addEventListener("change", () => value.set(select.value));
      scope.addCleanup(
        value.subscribe((nextValue) => {
          if (select.value !== nextValue) select.value = nextValue;
        }),
      );
      label.append(select);
      return label;
    }
    case "Checkbox": {
      const label = element("label", "ui-choice");
      const input = element("input", "ui-choice-input");
      const checked = node.props.checked;
      if (!isModel<boolean>(checked)) throw new Error("Checkbox requires an framework state model");
      input.type = "checkbox";
      input.checked = checked.value;
      input.addEventListener("change", () => checked.set(input.checked));
      scope.addCleanup(
        checked.subscribe((value) => {
          input.checked = value;
        }),
      );
      label.append(input, textNode(String(node.props.label ?? "")));
      return label;
    }
    case "Radio": {
      const fieldset = element("div", "ui-radio-group");
      fieldset.setAttribute("role", "radiogroup");
      if (typeof node.props.label === "string") fieldset.setAttribute("aria-label", node.props.label);
      const value = node.props.value;
      if (!isModel<string>(value)) throw new Error("Radio requires an framework state model");
      const name = stringProp(node, "name", "ui-radio");
      for (const item of arrayProp<ChoiceOption>(node, "options")) {
        const label = element("label", "ui-choice");
        const input = element("input", "ui-choice-input");
        input.type = "radio";
        input.name = name;
        input.value = item.value;
        input.checked = value.value === item.value;
        input.disabled = Boolean(item.disabled);
        input.addEventListener("change", () => {
          if (input.checked) value.set(item.value);
        });
        scope.addCleanup(
          value.subscribe((nextValue) => {
            input.checked = nextValue === item.value;
          }),
        );
        label.append(input, textNode(item.label));
        fieldset.append(label);
      }
      return fieldset;
    }
    case "Switch": {
      const label = element("label", "ui-choice ui-switch");
      const input = element("input", "ui-choice-input");
      const checked = node.props.checked;
      if (!isModel<boolean>(checked)) throw new Error("Switch requires an framework state model");
      input.type = "checkbox";
      input.checked = checked.value;
      input.setAttribute("role", "switch");
      input.addEventListener("change", () => checked.set(input.checked));
      scope.addCleanup(
        checked.subscribe((value) => {
          input.checked = value;
        }),
      );
      label.append(input, textNode(String(node.props.label ?? "")));
      return label;
    }
    case "Slider": {
      const label = element("label", "ui-field");
      appendLabelText(label, node.props.label);
      const input = element("input", "ui-slider");
      const value = node.props.value;
      if (!isModel<number>(value)) throw new Error("Slider requires an framework state model");
      input.type = "range";
      input.value = String(value.value);
      setNumberAttribute(input, "min", node.props.min);
      setNumberAttribute(input, "max", node.props.max);
      setNumberAttribute(input, "step", node.props.step);
      input.addEventListener("input", () => value.set(Number(input.value)));
      scope.addCleanup(
        value.subscribe((nextValue) => {
          const next = String(nextValue);
          if (input.value !== next) input.value = next;
        }),
      );
      label.append(input);
      return label;
    }
    case "Form": {
      const form = element("form", "ui-form");
      const onSubmit = node.props.onSubmit;
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (typeof onSubmit === "function") onSubmit();
      });
      appendChildren(form, node.children, tokens, scope);
      return form;
    }
    case "List": {
      const list = element("ol", "ui-list");
      const each = Array.isArray(node.props.each) ? node.props.each : [];
      const items = pagedItems(each, node.props.page);
      const renderItem = node.props.children ?? node.children[0];
      if (items.length === 0 && node.props.empty !== undefined) {
        const li = element("li", "ui-list-item");
        li.append(renderNode(node.props.empty as UINode, tokens, scope));
        list.append(li);
      } else if (typeof renderItem === "function") {
        items.forEach((item, index) => {
          const li = element("li", "ui-list-item");
          li.append(renderNode(renderItem(item, index), tokens, scope));
          list.append(li);
        });
      }
      return list;
    }
    case "Slot": {
      const fragment = document.createDocumentFragment();
      appendChildren(fragment, node.children, tokens, scope);
      return fragment;
    }
    case "Table": {
      const table = element("table", "ui-table");
      const thead = element("thead", "ui-table-head");
      const headRow = element("tr", "ui-table-row");
      const columns = arrayProp<TableColumn>(node, "columns");
      for (const column of columns) {
        const th = element("th", "ui-table-heading");
        th.scope = "col";
        th.textContent = column.label;
        headRow.append(th);
      }
      thead.append(headRow);
      const tbody = element("tbody", "ui-table-body");
      for (const row of arrayProp<TableRow>(node, "rows")) {
        const tr = element("tr", "ui-table-row");
        for (const column of columns) {
          const td = element("td", "ui-table-cell");
          td.append(renderNode(row[column.key], tokens, scope));
          tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      return table;
    }
    case "Toast": {
      const toast = element("div", "ui-toast");
      toast.setAttribute("role", "status");
      setData(toast, "tone", stringProp(node, "tone", "neutral"));
      appendChildren(toast, node.children, tokens, scope);
      return toast;
    }
    case "Status": {
      const status = element("div", "ui-status");
      const kind = stringProp(node, "kind", "empty");
      setData(status, "kind", kind);
      status.setAttribute("role", kind === "error" ? "alert" : "status");
      if (kind === "loading") status.setAttribute("aria-busy", "true");
      if (typeof node.props.title === "string") {
        const title = element("h2", "ui-status-title");
        title.textContent = node.props.title;
        status.append(title);
      }
      appendChildren(status, node.children, tokens, scope);
      const action = node.props.action as UINode | undefined;
      if (action !== undefined) status.append(renderNode(action, tokens, scope));
      return status;
    }
    case "Progress": {
      const wrapper = element("div", "ui-progress-field");
      appendLabelText(wrapper, node.props.label);
      const progress = element("progress", "ui-progress");
      setNumberAttribute(progress, "max", node.props.max ?? 100);
      setNumberAttribute(progress, "value", node.props.value);
      wrapper.append(progress);
      return wrapper;
    }
    case "Skeleton": {
      const skeleton = element("div", "ui-skeleton");
      skeleton.setAttribute("aria-busy", "true");
      skeleton.setAttribute("aria-label", stringProp(node, "label", "Loading"));
      return skeleton;
    }
    case "Media": {
      const kind = stringProp(node, "kind", "image");
      if (kind === "video") {
        const video = element("video", "ui-media");
        video.src = stringProp(node, "src", "");
        video.controls = node.props.controls !== false;
        if (typeof node.props.alt === "string") video.setAttribute("aria-label", node.props.alt);
        return video;
      }
      const img = element("img", "ui-media");
      img.src = stringProp(node, "src", "");
      img.alt = stringProp(node, "alt", "");
      return img;
    }
    case "Canvas": {
      const canvas = element("canvas", "ui-canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", stringProp(node, "label", "Canvas"));
      return canvas;
    }
    default: {
      const div = element("div", "ui-unknown");
      appendChildren(div, node.children, tokens, scope);
      return div;
    }
  }
}

function appendChildren(target: Node, children: UINode[], tokens: UITokens, scope: RenderScope) {
  for (const child of children) {
    target.appendChild(renderNode(child, tokens, scope));
  }
}

function appendLabelText(target: Node, label: unknown) {
  if (typeof label !== "string") return;
  const labelText = element("span", "ui-field-label");
  labelText.textContent = label;
  target.appendChild(labelText);
}

function appendFieldError(
  label: Node,
  input: HTMLInputElement,
  error: unknown,
  scope: RenderScope,
) {
  if (error === undefined) {
    input.setAttribute("aria-invalid", "false");
    return;
  }
  const errorText = element("span", "ui-field-error");
  errorText.setAttribute("role", "alert");
  const applyError = (value: unknown) => {
    const message = typeof value === "string" ? value : "";
    errorText.textContent = message;
    input.setAttribute("aria-invalid", message ? "true" : "false");
  };
  applyError(isReadable(error) ? error.value : error);
  if (isReadable(error)) {
    scope.addCleanup(error.subscribe(applyError));
  }
  label.appendChild(errorText);
}

function normalizeChildren(children: unknown[]): UINode[] {
  return children
    .flat(Infinity)
    .filter((child) => child !== null && child !== undefined && child !== false) as UINode[];
}

function textNode(text: string): Text {
  return document.createTextNode(text);
}

function arrayProp<T>(node: UIElement, prop: string): readonly T[] {
  const value = node.props[prop];
  return Array.isArray(value) ? (value as readonly T[]) : [];
}

function pagedItems<T>(items: readonly T[], page: unknown): readonly T[] {
  if (!page || typeof page !== "object") return items;
  const { offset = 0, size } = page as { offset?: unknown; size?: unknown };
  if (typeof size !== "number" || size < 0) return items;
  const start = typeof offset === "number" && offset > 0 ? offset : 0;
  return items.slice(start, start + size);
}

function activeTabId(tabs: readonly TabOption[], active: unknown): string {
  if (isReadable(active)) return String(active.value);
  if (typeof active === "string") return active;
  return tabs[0]?.id ?? "";
}

function enabledTab(tabs: readonly TabOption[], index: number, direction: 1 | -1): TabOption | undefined {
  for (let step = 1; step <= tabs.length; step++) {
    const next = tabs[(index + step * direction + tabs.length) % tabs.length];
    if (next && !next.disabled) return next;
  }
  return undefined;
}

function element(tag: "a", className: string): HTMLAnchorElement;
function element(tag: "article", className: string): HTMLElement;
function element(tag: "aside", className: string): HTMLElement;
function element(tag: "button", className: string): HTMLButtonElement;
function element(tag: "canvas", className: string): HTMLCanvasElement;
function element(tag: "dialog", className: string): HTMLDialogElement;
function element(tag: "div", className: string): HTMLDivElement;
function element(tag: "form", className: string): HTMLFormElement;
function element(tag: "h1", className: string): HTMLHeadingElement;
function element(tag: "h2", className: string): HTMLHeadingElement;
function element(tag: "h3", className: string): HTMLHeadingElement;
function element(tag: "h1" | "h2" | "h3", className: string): HTMLHeadingElement;
function element(tag: "img", className: string): HTMLImageElement;
function element(tag: "input", className: string): HTMLInputElement;
function element(tag: "label", className: string): HTMLLabelElement;
function element(tag: "li", className: string): HTMLLIElement;
function element(tag: "main", className: string): HTMLElement;
function element(tag: "ol", className: string): HTMLOListElement;
function element(tag: "option", className: string): HTMLOptionElement;
function element(tag: "p", className: string): HTMLParagraphElement;
function element(tag: "progress", className: string): HTMLProgressElement;
function element(tag: "section", className: string): HTMLElement;
function element(tag: "select", className: string): HTMLSelectElement;
function element(tag: "span", className: string): HTMLSpanElement;
function element(tag: "table", className: string): HTMLTableElement;
function element(tag: "tbody", className: string): HTMLTableSectionElement;
function element(tag: "td", className: string): HTMLTableCellElement;
function element(tag: "th", className: string): HTMLTableCellElement;
function element(tag: "thead", className: string): HTMLTableSectionElement;
function element(tag: "tr", className: string): HTMLTableRowElement;
function element(tag: "ul", className: string): HTMLUListElement;
function element(tag: "video", className: string): HTMLVideoElement;
function element(tag: keyof ElementTagMap, className: string): ElementTagMap[keyof ElementTagMap] {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

function stringProp(node: UIElement, prop: string, fallback: string): string {
  const value = node.props[prop];
  return typeof value === "string" ? value : fallback;
}

function numberProp(node: UIElement, prop: string, fallback: number): number {
  const value = node.props[prop];
  return typeof value === "number" ? value : fallback;
}

function setData(el: HTMLElement, key: string, value: string) {
  el.dataset[key] = value;
}

function setStyle(el: HTMLElement, key: string, value: string) {
  (el.style as any)[key] = value;
}

function setNumberAttribute(el: Element, name: string, value: unknown) {
  if (typeof value === "number") el.setAttribute(name, String(value));
}

function isReadable(value: unknown): value is Readable<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Readable<unknown>).subscribe === "function"
  );
}

function applyTokens(document: Document, tokens: UITokens) {
  const root = document.documentElement;
  root.style.setProperty("--ui-color-page", tokens.color.page);
  root.style.setProperty("--ui-color-surface", tokens.color.surface);
  root.style.setProperty("--ui-color-surface-raised", tokens.color.surfaceRaised);
  root.style.setProperty("--ui-color-text", tokens.color.text);
  root.style.setProperty("--ui-color-muted", tokens.color.muted);
  root.style.setProperty("--ui-color-border", tokens.color.border);
  root.style.setProperty("--ui-color-accent", tokens.color.accent);
  root.style.setProperty("--ui-color-accent-text", tokens.color.accentText);
  root.style.setProperty("--ui-color-assistive-surface", tokens.color.assistiveSurface);
  root.style.setProperty("--ui-color-assistive-border", tokens.color.assistiveBorder);
  root.style.setProperty("--ui-color-danger", tokens.color.danger);
  root.style.setProperty("--ui-font-body", tokens.font.body);
  root.style.setProperty("--ui-font-size-sm", tokens.font.sizeSm);
  root.style.setProperty("--ui-font-size-md", tokens.font.sizeMd);
  root.style.setProperty("--ui-font-size-lg", tokens.font.sizeLg);
  root.style.setProperty("--ui-heading-sm", tokens.font.headingSm);
  root.style.setProperty("--ui-heading-md", tokens.font.headingMd);
  root.style.setProperty("--ui-heading-lg", tokens.font.headingLg);
  root.style.setProperty("--ui-density-control-height", tokens.density.controlHeight);
  root.style.setProperty("--ui-density-compact-control-height", tokens.density.compactControlHeight);
  root.style.setProperty("--ui-density-row-padding", tokens.density.rowPadding);
  root.style.setProperty("--ui-motion-duration", tokens.motion.duration);
  root.style.setProperty("--ui-motion-easing", tokens.motion.easing);
  for (const [key, value] of Object.entries(tokens.space)) {
    root.style.setProperty(`--ui-space-${key}`, value);
  }
  for (const [key, value] of Object.entries(tokens.radius)) {
    root.style.setProperty(`--ui-radius-${key}`, value);
  }
}

function installBaseStyles(document: Document) {
  if (document.getElementById("framework-ui-styles")) return;
  const style = document.createElement("style");
  style.id = "framework-ui-styles";
  style.textContent = `
    :root {
      color: var(--ui-color-text);
      background: var(--ui-color-page);
      font-family: var(--ui-font-body);
    }
    body {
      margin: 0;
    }
    .ui-app-shell {
      min-height: 100vh;
      box-sizing: border-box;
      padding: 32px;
      display: grid;
      gap: var(--ui-space-lg);
      align-content: start;
    }
    .ui-route-view {
      width: min(1040px, 100%);
      margin: 0 auto;
    }
    .ui-stack {
      display: flex;
      flex-direction: column;
      gap: var(--ui-space-md);
      align-items: stretch;
    }
    .ui-stack[data-direction="row"] {
      flex-direction: row;
    }
    .ui-stack[data-page="true"] {
      width: min(1040px, 100%);
      margin: 0 auto;
    }
    .ui-stack[data-align="start"] { align-items: flex-start; }
    .ui-stack[data-align="center"] { align-items: center; }
    .ui-stack[data-align="end"] { align-items: flex-end; }
    .ui-stack[data-gap="xs"] { gap: var(--ui-space-xs); }
    .ui-stack[data-gap="sm"] { gap: var(--ui-space-sm); }
    .ui-stack[data-gap="lg"] { gap: var(--ui-space-lg); }
    .ui-stack[data-gap="xl"] { gap: var(--ui-space-xl); }
    .ui-grid {
      display: grid;
      gap: var(--ui-space-md);
    }
    .ui-grid[data-gap="xs"] { gap: var(--ui-space-xs); }
    .ui-grid[data-gap="sm"] { gap: var(--ui-space-sm); }
    .ui-grid[data-gap="lg"] { gap: var(--ui-space-lg); }
    .ui-grid[data-gap="xl"] { gap: var(--ui-space-xl); }
    .ui-view {
      box-sizing: border-box;
      overflow-wrap: anywhere;
    }
    .ui-view[data-padding="xs"] { padding: var(--ui-space-xs); }
    .ui-view[data-padding="sm"] { padding: var(--ui-space-sm); }
    .ui-view[data-padding="md"] { padding: var(--ui-space-md); }
    .ui-view[data-padding="lg"] { padding: var(--ui-space-lg); }
    .ui-view[data-padding="xl"] { padding: var(--ui-space-xl); }
    .ui-view[data-radius="xs"] { border-radius: var(--ui-radius-xs); }
    .ui-view[data-radius="sm"] { border-radius: var(--ui-radius-sm); }
    .ui-view[data-radius="md"] { border-radius: var(--ui-radius-md); }
    .ui-view[data-radius="lg"] { border-radius: var(--ui-radius-lg); }
    .ui-view[data-border="true"] {
      border: 1px solid var(--ui-color-border);
    }
    .ui-view[data-tone="neutral"] {
      background: var(--ui-color-surface);
    }
    .ui-view[data-tone="assistive"] {
      background: var(--ui-color-assistive-surface);
      border-color: var(--ui-color-assistive-border);
    }
    .ui-view[data-tone="muted"] {
      color: var(--ui-color-muted);
    }
    .ui-view[data-tone="accent"] {
      background: var(--ui-color-accent);
      color: var(--ui-color-accent-text);
    }
    .ui-text {
      margin: 0;
      line-height: 1.45;
      font-size: var(--ui-font-size-md);
    }
    .ui-text[data-tone="muted"] { color: var(--ui-color-muted); }
    .ui-text[data-tone="danger"] { color: var(--ui-color-danger); }
    .ui-text[data-weight="strong"] { font-weight: 700; }
    .ui-text[data-size="sm"] { font-size: var(--ui-font-size-sm); }
    .ui-text[data-size="lg"] { font-size: var(--ui-font-size-lg); }
    .ui-heading {
      margin: 0;
      letter-spacing: 0;
      line-height: 1.15;
    }
    h1.ui-heading {
      font-size: var(--ui-heading-lg);
    }
    h2.ui-heading {
      font-size: var(--ui-heading-md);
    }
    h3.ui-heading {
      font-size: var(--ui-heading-sm);
    }
    .ui-button,
    .ui-input {
      min-height: var(--ui-density-control-height);
      font: inherit;
      border-radius: var(--ui-radius-sm);
    }
    .ui-button {
      border: 0;
      background: var(--ui-color-accent);
      color: var(--ui-color-accent-text);
      padding: 0 14px;
      cursor: pointer;
      transition:
        background var(--ui-motion-duration) var(--ui-motion-easing),
        color var(--ui-motion-duration) var(--ui-motion-easing),
        border-color var(--ui-motion-duration) var(--ui-motion-easing);
    }
    .ui-button[data-variant="secondary"] {
      border: 1px solid var(--ui-color-border);
      background: var(--ui-color-surface);
      color: var(--ui-color-text);
    }
    .ui-button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    .ui-link {
      color: var(--ui-color-accent);
      text-decoration: none;
      font-weight: 700;
    }
    .ui-link:hover {
      text-decoration: underline;
    }
    .ui-tabs,
    .ui-tab-panels,
    .ui-radio-group {
      display: grid;
      gap: var(--ui-space-sm);
    }
    .ui-tab-list {
      display: flex;
      gap: var(--ui-space-xs);
      border-bottom: 1px solid var(--ui-color-border);
    }
    .ui-tab {
      min-height: var(--ui-density-compact-control-height);
      border: 0;
      border-bottom: 2px solid transparent;
      background: transparent;
      color: var(--ui-color-muted);
      font: inherit;
      padding: 0 10px;
      cursor: pointer;
      transition:
        color var(--ui-motion-duration) var(--ui-motion-easing),
        border-color var(--ui-motion-duration) var(--ui-motion-easing);
    }
    .ui-tab[data-active="true"] {
      border-color: var(--ui-color-accent);
      color: var(--ui-color-text);
      font-weight: 700;
    }
    .ui-tab-panel {
      min-width: 0;
    }
    .ui-dialog {
      width: min(480px, calc(100vw - 32px));
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-md);
      color: var(--ui-color-text);
      background: var(--ui-color-surface);
      padding: var(--ui-space-lg);
    }
    .ui-dialog-title {
      margin: 0 0 var(--ui-space-md);
      font-size: var(--ui-heading-md);
      line-height: 1.2;
    }
    .ui-dialog-close {
      float: right;
    }
    .ui-menu {
      display: inline-grid;
      gap: var(--ui-space-xs);
      align-items: start;
    }
    .ui-menu-trigger,
    .ui-menu-command {
      min-height: var(--ui-density-compact-control-height);
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-sm);
      background: var(--ui-color-surface);
      color: var(--ui-color-text);
      font: inherit;
      padding: 0 10px;
      text-align: left;
    }
    .ui-menu-items {
      display: grid;
      gap: 2px;
      margin: 0;
      padding: var(--ui-space-xs);
      list-style: none;
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-sm);
      background: var(--ui-color-surface-raised);
    }
    .ui-field {
      display: grid;
      gap: var(--ui-space-xs);
      min-width: 0;
    }
    .ui-field-label {
      color: var(--ui-color-muted);
      font-size: var(--ui-font-size-sm);
    }
    .ui-field-description {
      color: var(--ui-color-muted);
      font-size: var(--ui-font-size-sm);
    }
    .ui-field-error {
      color: var(--ui-color-danger);
      font-size: var(--ui-font-size-sm);
    }
    .ui-input {
      box-sizing: border-box;
      width: 100%;
      border: 1px solid var(--ui-color-border);
      padding: 0 10px;
      color: var(--ui-color-text);
      background: var(--ui-color-surface);
    }
    .ui-select {
      min-height: var(--ui-density-control-height);
      box-sizing: border-box;
      width: 100%;
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-sm);
      padding: 0 10px;
      color: var(--ui-color-text);
      background: var(--ui-color-surface);
      font: inherit;
    }
    .ui-choice {
      display: inline-flex;
      gap: var(--ui-space-xs);
      align-items: center;
      min-width: 0;
    }
    .ui-choice-input {
      margin: 0;
    }
    .ui-switch .ui-choice-input {
      accent-color: var(--ui-color-accent);
    }
    .ui-slider {
      width: 100%;
      accent-color: var(--ui-color-accent);
    }
    .ui-form {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: var(--ui-space-sm);
      align-items: end;
    }
    .ui-list {
      display: grid;
      gap: var(--ui-space-sm);
      margin: 0;
      padding-left: 20px;
      color: var(--ui-color-muted);
    }
    .ui-list-item {
      overflow-wrap: anywhere;
    }
    .ui-table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid var(--ui-color-border);
      background: var(--ui-color-surface);
    }
    .ui-table-heading,
    .ui-table-cell {
      border-bottom: 1px solid var(--ui-color-border);
      padding: var(--ui-density-row-padding);
      text-align: left;
      vertical-align: top;
    }
    .ui-table-heading {
      color: var(--ui-color-muted);
      font-size: var(--ui-font-size-sm);
      font-weight: 700;
    }
    .ui-toast {
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-sm);
      padding: var(--ui-space-sm) var(--ui-space-md);
      background: var(--ui-color-surface);
    }
    .ui-toast[data-tone="assistive"] {
      border-color: var(--ui-color-assistive-border);
      background: var(--ui-color-assistive-surface);
    }
    .ui-toast[data-tone="danger"] {
      border-color: var(--ui-color-danger);
      color: var(--ui-color-danger);
    }
    .ui-status {
      display: grid;
      gap: var(--ui-space-sm);
      border: 1px solid var(--ui-color-border);
      border-radius: var(--ui-radius-md);
      padding: var(--ui-space-lg);
      background: var(--ui-color-surface);
    }
    .ui-status[data-kind="loading"] {
      border-color: var(--ui-color-assistive-border);
      background: var(--ui-color-assistive-surface);
    }
    .ui-status[data-kind="error"] {
      border-color: var(--ui-color-danger);
    }
    .ui-status-title {
      margin: 0;
      font-size: var(--ui-heading-md);
    }
    .ui-progress-field {
      display: grid;
      gap: var(--ui-space-xs);
    }
    .ui-progress {
      width: 100%;
      accent-color: var(--ui-color-accent);
    }
    .ui-skeleton {
      min-height: var(--ui-density-control-height);
      border-radius: var(--ui-radius-sm);
      background: linear-gradient(90deg, var(--ui-color-border), var(--ui-color-surface), var(--ui-color-border));
      background-size: 200% 100%;
      animation: ui-skeleton var(--ui-motion-duration) var(--ui-motion-easing) infinite;
    }
    .ui-media,
    .ui-canvas {
      display: block;
      max-width: 100%;
      border-radius: var(--ui-radius-sm);
    }
    .ui-canvas {
      min-height: 180px;
      border: 1px solid var(--ui-color-border);
      background: var(--ui-color-surface);
    }
    @keyframes ui-skeleton {
      from { background-position: 0 0; }
      to { background-position: 200% 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      .ui-button,
      .ui-tab,
      .ui-skeleton {
        transition: none;
        animation: none;
      }
    }
    @media (max-width: 760px) {
      .ui-app-shell {
        padding: 18px;
      }
      .ui-grid[data-responsive="true"] {
        grid-template-columns: 1fr !important;
      }
      .ui-form {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.append(style);
}

export namespace JSX {
  export type Element = UINode;
  export type ElementChildrenAttribute = { children: {} };
  export interface IntrinsicElements {}
}
