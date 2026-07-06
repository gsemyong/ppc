import { describe, expect, it } from "bun:test";
import { defineApp } from "framework/core";
import { Button, Stack, Text } from "framework/ui";
import { renderWebApp } from "framework/runtime/web";
import { find, findAll, installFakeBrowser, textContentOf } from "framework/testing/fake-dom";

type RouterApp = {
  Platforms: {
    Web: {
      routes: {
        Home: { path: "/" };
        Item: { path: "/items/:itemId"; query: { tab?: string } };
        Search: { path: "/search"; query: { q?: string } };
        Private: { path: "/private" };
        Legacy: { path: "/old" };
      };
    };
  };
};

const app = defineApp<RouterApp>({
  platforms: {
    Web: {
      routes: {
        Home: {
          path: "/",
          view({ Navigation }) {
            return <Navigation.Link route="Search" query={{ q: "home" }}>Search</Navigation.Link>;
          },
        },
        Item: {
          path: "/items/:itemId",
          view({ Navigation, Params, Query }) {
            const itemId = Params.itemId;
            return (
              <Stack>
                <Text>
                  {itemId}:{Query.tab}
                </Text>
                <Navigation.Link route="Search" query={{ q: itemId }}>Search</Navigation.Link>
                <Button
                  onPress={() =>
                    Navigation.go("Item", { itemId: "7" }, { query: { tab: "go" } })
                  }
                >
                  Go
                </Button>
                <Button onPress={() => Navigation.replace("Search", { query: { q: "replace" } })}>
                  Replace
                </Button>
              </Stack>
            );
          },
        },
        Search: {
          path: "/search",
          view({ Query }) {
            return <Text>{Query.q}</Text>;
          },
        },
        Private: {
          path: "/private",
          guard() {
            return <Text>Denied</Text>;
          },
          view() {
            return <Text>Private</Text>;
          },
        },
        Legacy: {
          path: "/old",
          redirect() {
            return { route: "Search", query: { q: "legacy" } };
          },
          view() {
            return <Text>Legacy</Text>;
          },
        },
      },
      notFound({ Path }) {
        return <Text>Missing {Path}</Text>;
      },
    },
  },
});

describe("web runtime navigation", () => {
  it("renders typed route params, query params, generated links, and navigation actions", async () => {
    const browser = installFakeBrowser("http://app.local/items/42?tab=notes");
    const target = browser.document.createElement("div");
    let disposed = false;

    try {
      const cleanup = await renderWebApp(app, {
        target: target as unknown as HTMLElement,
        api: { dispose: () => (disposed = true) } as any,
      });

      expect(textContentOf(target)).toContain("42:notes");
      expect(find(target, "ui-link")?.href).toBe("/search?q=42");

      find(target, "ui-button")?.dispatch("click");
      expect(browser.assigned).toBe("/items/7?tab=go");

      const buttons = findAll(target, "ui-button");
      buttons[1]?.dispatch("click");
      expect(browser.replaced).toBe("/search?q=replace");

      cleanup?.();
      expect(disposed).toBe(true);
    } finally {
      browser.restore();
    }
  });

  it("renders guarded routes, redirects, and platform not-found UI", async () => {
    const denied = installFakeBrowser("http://app.local/private");
    const deniedTarget = denied.document.createElement("div");
    try {
      const cleanup = await renderWebApp(app, {
        target: deniedTarget as unknown as HTMLElement,
        api: { dispose() {} } as any,
      });
      expect(textContentOf(deniedTarget)).toContain("Denied");
      expect(textContentOf(deniedTarget)).not.toContain("Private");
      cleanup?.();
    } finally {
      denied.restore();
    }

    const redirected = installFakeBrowser("http://app.local/old");
    try {
      const cleanup = await renderWebApp(app, {
        target: redirected.document.createElement("div") as unknown as HTMLElement,
        api: { dispose() {} } as any,
      });
      expect(redirected.replaced).toBe("/search?q=legacy");
      cleanup?.();
    } finally {
      redirected.restore();
    }

    const missing = installFakeBrowser("http://app.local/missing");
    const missingTarget = missing.document.createElement("div");
    try {
      const cleanup = await renderWebApp(app, {
        target: missingTarget as unknown as HTMLElement,
        api: { dispose() {} } as any,
      });
      expect(textContentOf(missingTarget)).toContain("Missing /missing");
      cleanup?.();
    } finally {
      missing.restore();
    }
  });
});
