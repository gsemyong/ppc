import { describe, expect, it } from "bun:test";
import { model } from "framework/ui/state";
import {
  AppShell,
  Button,
  Canvas,
  Checkbox,
  Dialog,
  Field,
  For,
  Form,
  Grid,
  Heading,
  Link,
  List,
  Media,
  Menu,
  Progress,
  Radio,
  RouteView,
  Select,
  Show,
  Skeleton,
  Slider,
  Slot,
  Stack,
  Status,
  Switch,
  Table,
  Tabs,
  Text,
  Toast,
  View,
  defaultTokens,
  h,
  mergeTokens,
  renderUI,
  useResource,
} from "framework/ui";
import {
  FakeElement,
  FakeText,
  find,
  findAll,
  installFakeBrowser,
  textContentOf,
} from "framework/testing/fake-dom";

describe("framework UI primitives", () => {
  it("creates platform-neutral primitive trees", () => {
    const tree = h(Stack, { gap: "sm" }, h(Text, null, "Hello"));

    expect(tree.kind).toBe("ui.element");
    expect(tree.type).toBe(Stack);
    expect(tree.children).toHaveLength(1);
  });

  it("merges semantic token overrides", () => {
    const tokens = mergeTokens(defaultTokens, {
      color: { accent: "#123456" },
      space: { md: "18px" },
      density: { controlHeight: "44px" },
      motion: { duration: "90ms" },
    });

    expect(tokens.color.accent).toBe("#123456");
    expect(tokens.color.text).toBe(defaultTokens.color.text);
    expect(tokens.space.md).toBe("18px");
    expect(tokens.density.controlHeight).toBe("44px");
    expect(tokens.motion.duration).toBe("90ms");
  });

  it("renders primitive trees into a web target", () => {
    const browser = installFakeBrowser();
    const document = browser.document;

    try {
      const target = document.createElement("div");
      const cleanup = renderUI(
        () => (
          <Stack gap="sm">
            <Text>Hello from primitives</Text>
          </Stack>
        ),
        target as unknown as HTMLElement,
      );

      const stack = target.children[0] as FakeElement | undefined;
      const text = stack?.children[0] as FakeElement | undefined;
      const textNode = text?.children[0] as FakeText | undefined;
      expect(stack?.className).toBe("ui-stack");
      expect(stack?.children).toHaveLength(1);
      expect(text?.className).toBe("ui-text");
      expect(text?.children).toHaveLength(1);
      expect(textNode?.textContent).toBe("Hello from primitives");
      cleanup();
    } finally {
      browser.restore();
    }
  });

  it("renders the canonical web primitive set with typed state and accessibility semantics", async () => {
    const browser = installFakeBrowser();
    const document = browser.document;

    const tab = model.text("overview");
    const field = model.text("hello");
    const select = model.text("one");
    const checked = model.boolean(false);
    const radio = model.text("a");
    const switched = model.boolean(false);
    const slider = model.value(3);
    const selectedMenuItems: string[] = [];
    let presses = 0;
    let submitted = false;
    let closed = false;

    try {
      const target = document.createElement("div");
      const cleanup = renderUI(
        () => (
          <AppShell title="Primitive catalog">
            <RouteView>
              <Grid columns="1fr 1fr">
                <View>
                  <Heading level={2}>Controls</Heading>
                  <Button onPress={() => presses++}>Run</Button>
                  <Link href="/next">Next</Link>
                  <Tabs
                    active={tab}
                    tabs={[
                      { id: "overview", label: "Overview", panel: <Text>Overview panel</Text> },
                      { id: "details", label: "Details", panel: <Text>Details panel</Text> },
                    ]}
                  />
                  <Dialog open={true} title="Confirm" onClose={() => (closed = true)}>
                    <Text>Dialog body</Text>
                  </Dialog>
                  <Menu
                    label="Actions"
                    items={[{ value: "archive", label: "Archive" }]}
                    onSelect={(value) => selectedMenuItems.push(value)}
                  />
                  <Form onSubmit={() => (submitted = true)}>
                    <Field
                      value={field}
                      label="Message"
                      placeholder="Type"
                      description="A short message"
                      error="Required"
                      required
                    />
                    <Button>Submit</Button>
                  </Form>
                  <Select
                    value={select}
                    label="Pick one"
                    options={[
                      { value: "one", label: "One" },
                      { value: "two", label: "Two" },
                    ]}
                  />
                  <Checkbox checked={checked} label="Enabled" />
                  <Radio
                    value={radio}
                    label="Mode"
                    options={[
                      { value: "a", label: "A" },
                      { value: "b", label: "B" },
                    ]}
                  />
                  <Switch checked={switched} label="Live" />
                  <Slider value={slider} min={0} max={10} step={1} label="Volume" />
                </View>
                <View>
                  <List each={["one"]}>{(item) => <Text>{item}</Text>}</List>
                  <List each={["Hidden", "Paged"]} page={{ offset: 1, size: 1 }}>
                    {(item) => <Text>{item}</Text>}
                  </List>
                  <For each={["two"]}>{(item) => <Text>{item}</Text>}</For>
                  <Show when={true}>
                    <Text>Visible</Text>
                  </Show>
                  <Slot>
                    <Text>Slotted</Text>
                  </Slot>
                  <Table columns={[{ key: "name", label: "Name" }]} rows={[{ name: "Ada" }]} />
                  <Toast tone="assistive">Saved</Toast>
                  <Status kind="empty" title="No rows">
                    Nothing here yet.
                  </Status>
                  <Status kind="error" title="Could not load">
                    Try again.
                  </Status>
                  <Status kind="loading" title="Loading">
                    Please wait.
                  </Status>
                  <Progress value={40} max={100} label="Progress" />
                  <Skeleton label="Loading rows" />
                  <Media src="/image.png" alt="Preview" />
                  <Media kind="video" src="/clip.mp4" alt="Clip" />
                  <Canvas label="Scene" />
                </View>
              </Grid>
            </RouteView>
          </AppShell>
        ),
        target as unknown as HTMLElement,
      );

      expect(find(target, "ui-app-shell")?.tagName).toBe("main");
      expect(find(target, "ui-route-view")?.tagName).toBe("section");
      expect(find(target, "ui-route-view")?.getAttribute("aria-live")).toBe("polite");
      expect(find(target, "ui-grid")?.style.gridTemplateColumns).toBe("1fr 1fr");
      expect(find(target, "ui-tab-list")?.getAttribute("role")).toBe("tablist");
      expect(findAll(target, "ui-tab")[0]?.getAttribute("aria-selected")).toBe("true");
      expect(findAll(target, "ui-tab")[0]?.tabIndex).toBe(0);
      expect(findAll(target, "ui-tab")[1]?.tabIndex).toBe(-1);
      expect(find(target, "ui-tab-panel")?.getAttribute("aria-labelledby")).toBe("ui-tab-overview");
      expect(find(target, "ui-dialog")?.open).toBe(true);
      expect(find(target, "ui-dialog")?.getAttribute("role")).toBe("dialog");
      expect(find(target, "ui-dialog")?.getAttribute("aria-modal")).toBe("true");
      expect(find(target, "ui-dialog")?.getAttribute("aria-labelledby")).toBe("ui-dialog-title");
      expect(find(target, "ui-menu-items")?.getAttribute("role")).toBe("menu");
      expect(find(target, "ui-menu-trigger")?.getAttribute("aria-expanded")).toBe("true");
      expect(find(target, "ui-radio-group")?.getAttribute("role")).toBe("radiogroup");
      expect(find(target, "ui-toast")?.getAttribute("role")).toBe("status");
      expect(findAll(target, "ui-status")[1]?.getAttribute("role")).toBe("alert");
      expect(findAll(target, "ui-status")[2]?.getAttribute("aria-busy")).toBe("true");
      expect(find(target, "ui-skeleton")?.getAttribute("aria-busy")).toBe("true");
      expect(find(target, "ui-canvas")?.getAttribute("role")).toBe("img");
      expect(textContentOf(target)).toContain("Paged");
      expect(textContentOf(target)).not.toContain("Hidden");

      await Promise.resolve();
      expect(document.activeElement?.className).toBe("ui-dialog-close");

      const button = find(target, "ui-button");
      button?.dispatch("click");
      expect(presses).toBe(1);

      const input = find(target, "ui-input");
      if (!input) throw new Error("Missing field input");
      input.value = "updated";
      input.dispatch("input");
      expect(field.value).toBe("updated");
      expect(input.required).toBe(true);
      expect(input.getAttribute("aria-required")).toBe("true");
      expect(input.getAttribute("aria-invalid")).toBe("true");

      const selectEl = find(target, "ui-select");
      if (!selectEl) throw new Error("Missing select");
      selectEl.value = "two";
      selectEl.dispatch("change");
      expect(select.value).toBe("two");

      const choices = findAll(target, "ui-choice-input");
      choices[0]!.checked = true;
      choices[0]!.dispatch("change");
      choices[2]!.checked = true;
      choices[2]!.dispatch("change");
      choices[3]!.checked = true;
      choices[3]!.dispatch("change");
      expect(checked.value).toBe(true);
      expect(radio.value).toBe("b");
      expect(switched.value).toBe(true);

      const sliderEl = find(target, "ui-slider");
      if (!sliderEl) throw new Error("Missing slider");
      sliderEl.value = "7";
      sliderEl.dispatch("input");
      expect(slider.value).toBe(7);

      findAll(target, "ui-tab")[1]?.dispatch("click");
      expect(tab.value).toBe("details");
      findAll(target, "ui-tab")[1]?.dispatch("keydown", { key: "ArrowLeft" });
      expect(tab.value).toBe("overview");
      await Promise.resolve();
      expect(document.activeElement?.id).toBe("ui-tab-overview");

      find(target, "ui-menu-command")?.dispatch("click");
      expect(selectedMenuItems).toEqual(["archive"]);
      find(target, "ui-menu-trigger")?.dispatch("keydown", { key: "ArrowDown" });
      expect(document.activeElement?.className).toBe("ui-menu-command");
      find(target, "ui-menu-command")?.dispatch("keydown", { key: "Escape" });
      expect(document.activeElement?.className).toBe("ui-menu-trigger");

      find(target, "ui-form")?.dispatch("submit");
      expect(submitted).toBe(true);

      find(target, "ui-dialog-close")?.dispatch("click");
      expect(closed).toBe(true);

      cleanup();
    } finally {
      browser.restore();
    }
  });

  it("rerenders resource-backed UI without leaking subscriptions", async () => {
    const browser = installFakeBrowser();
    const target = browser.document.createElement("div");
    const resource = new FakeResource("initial");

    try {
      const cleanup = renderUI(
        () => {
          const current = useResource(resource);
          return <Text>{current.value}</Text>;
        },
        target as unknown as HTMLElement,
      );

      expect(textContentOf(target)).toContain("initial");
      expect(resource.subscriberCount).toBe(1);

      resource.update("next");
      await Promise.resolve();

      expect(textContentOf(target)).toContain("next");
      expect(resource.subscriberCount).toBe(1);

      cleanup();
      expect(resource.subscriberCount).toBe(0);
    } finally {
      browser.restore();
    }
  });
});

class FakeResource {
  private subscribers = new Set<(scope: FakeResource) => void>();

  constructor(public value: string) {}

  get subscriberCount() {
    return this.subscribers.size;
  }

  subscribe(fn: (scope: FakeResource) => void) {
    this.subscribers.add(fn);
    fn(this);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  update(value: string) {
    this.value = value;
    for (const subscriber of this.subscribers) subscriber(this);
  }
}
