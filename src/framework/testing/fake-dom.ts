export class FakeNode {
  children: FakeNode[] = [];
  textContent = "";
  ownerDocument: FakeDocument;

  constructor(ownerDocument: FakeDocument) {
    this.ownerDocument = ownerDocument;
  }

  append(...nodes: FakeNode[]) {
    this.children.push(...nodes);
  }

  appendChild(node: FakeNode) {
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes: FakeNode[]) {
    this.children = nodes;
  }
}

export class FakeText extends FakeNode {
  constructor(ownerDocument: FakeDocument, text: string) {
    super(ownerDocument);
    this.textContent = text;
  }
}

export class FakeElement extends FakeNode {
  alt = "";
  attributes: Record<string, string> = {};
  checked = false;
  className = "";
  controls = false;
  dataset: Record<string, string> = {};
  disabled = false;
  href = "";
  private elementId = "";
  name = "";
  open = false;
  placeholder = "";
  required = false;
  scope = "";
  src = "";
  style: Record<string, unknown> & { setProperty(name: string, value: string): void };
  tabIndex = 0;
  tagName: string;
  type = "";
  value = "";
  private listeners: Record<string, Array<(event: FakeEvent) => void>> = {};

  constructor(ownerDocument: FakeDocument, tagName: string) {
    super(ownerDocument);
    this.tagName = tagName;
    this.style = {
      setProperty(name: string, value: string) {
        this[name] = value;
      },
    };
  }

  get id() {
    return this.elementId;
  }

  set id(value: string) {
    this.elementId = value;
    this.ownerDocument.registerElement(this);
  }

  addEventListener(name: string, handler: (event: FakeEvent) => void) {
    this.listeners[name] ??= [];
    this.listeners[name]!.push(handler);
  }

  dispatch(name: string, init: { key?: string } = {}) {
    const event = new FakeEvent(init);
    for (const handler of this.listeners[name] ?? []) handler(event);
    return event;
  }

  getAttribute(name: string) {
    return this.attributes[name];
  }

  focus() {
    this.ownerDocument.activeElement = this;
  }

  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
}

export class FakeEvent {
  defaultPrevented = false;
  key = "";

  constructor(init: { key?: string } = {}) {
    this.key = init.key ?? "";
  }

  preventDefault() {
    this.defaultPrevented = true;
  }
}

export class FakeDocument {
  activeElement: FakeElement | null = null;
  documentElement = new FakeElement(this, "html");
  head = new FakeElement(this, "head");
  private elementsById = new Map<string, FakeElement>();

  createDocumentFragment() {
    return new FakeNode(this);
  }

  createElement(tagName: string) {
    return new FakeElement(this, tagName);
  }

  createTextNode(text: string) {
    return new FakeText(this, text);
  }

  getElementById(id: string) {
    return this.elementsById.get(id) ?? null;
  }

  registerElement(element: FakeElement) {
    if (element.id) this.elementsById.set(element.id, element);
  }
}

export function find(root: FakeNode, className: string): FakeElement | undefined {
  return findAll(root, className)[0];
}

export function findAll(root: FakeNode, className: string): FakeElement[] {
  const matches: FakeElement[] = [];
  const visit = (node: FakeNode) => {
    if (node instanceof FakeElement && node.className.split(" ").includes(className)) {
      matches.push(node);
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return matches;
}

export function textContentOf(root: FakeNode): string {
  return [root.textContent, ...root.children.map(textContentOf)].join("");
}

export function installFakeBrowser(url = "http://app.local/") {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousLocation = globalThis.location;
  const document = new FakeDocument();
  const parsed = new URL(url);
  let assigned: string | undefined;
  let replaced: string | undefined;

  (globalThis as any).document = document;
  (globalThis as any).window = {
    addEventListener() {},
    removeEventListener() {},
  };
  (globalThis as any).location = {
    host: parsed.host,
    pathname: parsed.pathname,
    search: parsed.search,
    assign(next: string) {
      assigned = next;
    },
    replace(next: string) {
      replaced = next;
    },
  };

  return {
    document,
    get assigned() {
      return assigned;
    },
    get replaced() {
      return replaced;
    },
    restore() {
      (globalThis as any).document = previousDocument;
      (globalThis as any).window = previousWindow;
      (globalThis as any).location = previousLocation;
    },
  };
}
