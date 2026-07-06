import { describe, expect, it } from "bun:test";
import { action, computed, model, watch } from "framework/ui/state";
import { createComponentState } from "framework/ui";

describe("framework state model", () => {
  it("notifies subscribers when models update", () => {
    const value = model.value(1);
    const seen: number[] = [];
    const unsubscribe = value.subscribe((next) => seen.push(next));

    value.set(2);
    value.update((current) => current + 1);
    value.set(3);
    unsubscribe();
    value.set(4);

    expect(value.value).toBe(4);
    expect(seen).toEqual([2, 3]);
  });

  it("supports derived values, actions, and watches", () => {
    const first = model.text("Ada");
    const last = model.text("Lovelace");
    const full = computed(() => `${first.value} ${last.value}`, [first, last]);
    const seen: string[] = [];

    const stop = watch(full, (value) => seen.push(value));
    const rename = action((next: string) => first.set(next));

    rename("Grace");
    last.set("Hopper");
    stop();
    first.set("Katherine");

    expect(full.value).toBe("Katherine Hopper");
    expect(seen).toEqual(["Ada Lovelace", "Grace Lovelace", "Grace Hopper"]);
  });

  it("scopes component state by component identity and field name", () => {
    const first = createComponentState("Chat.Composer:default");
    const same = createComponentState("Chat.Composer:default");
    const other = createComponentState("Chat.Composer:secondary");

    first.text("draft").set("hello");

    expect(same.text("draft").value).toBe("hello");
    expect(other.text("draft").value).toBe("");
  });
});
