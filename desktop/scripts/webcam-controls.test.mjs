import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IntlProvider } from "use-intl";
import { createServer } from "vite";

const root = new URL("..", import.meta.url);
let server;
before(async () => {
  server = await createServer({
    root: fileURLToPath(root),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
});
after(() => server.close());

/** Tailwind's spacing scale: one step is 4px. */
const px = (cls, prefix) => {
  const step = cls.match(new RegExp(`(?:^|\\s)${prefix}-(\\d+(?:\\.\\d+)?)(?=\\s|$)`))?.[1];
  return step === undefined ? 0 : Number(step) * 4;
};

test("the camera toolbar window is wide enough for its pill", async () => {
  const { default: WebcamControls } = await server.ssrLoadModule("/src/routes/WebcamControls.tsx");
  const english = (await server.ssrLoadModule("/src/vendor/i18n/messages/en/desktop.json")).default;
  const markup = renderToStaticMarkup(
    h(IntlProvider, { locale: "en", timeZone: "UTC", messages: { desktop: english } }, h(WebcamControls)),
  );

  // The pill: its padding, its buttons and the gaps between them.
  const pill = markup.match(/<main[^>]*role="toolbar"[^>]*>\s*<div class="([^"]+)"/)?.[1];
  assert.ok(pill, "The toolbar renders its pill");
  const buttons = [...markup.matchAll(/<button\b[^>]*class="([^"]+)"/g)].map(([, cls]) => cls);
  assert.ok(buttons.length > 0);
  const buttonWidths = buttons.reduce((sum, cls) => sum + px(cls, "w"), 0);
  // The close button and the size group sit in the pill with its gap; the
  // size buttons sit in the group with the group's gap.
  const group = markup.match(/role="radiogroup"[^>]*class="([^"]+)"|class="([^"]+)"[^>]*role="radiogroup"/);
  const groupGap = px(group?.[1] ?? group?.[2] ?? "", "gap");
  const sizeButtons = (markup.match(/role="radio"/g) ?? []).length;
  const pillChildren = buttons.length - sizeButtons + (sizeButtons > 0 ? 1 : 0);
  const pillWidth =
    2 * px(pill, "px") + buttonWidths + (pillChildren - 1) * px(pill, "gap") + Math.max(0, sizeButtons - 1) * groupGap;
  assert.equal(pillWidth, 140, "Measured as the app lays it out on Windows (DevTools: 140px)");

  // The pill's shadow (0 2px 5px) spreads 5px past each side.
  const needed = pillWidth + 2 * 5;
  const config = JSON.parse(readFileSync(new URL("src-tauri/tauri.conf.json", root), "utf8"));
  const created = config.app.windows.find((w) => w.label === "webcam-controls").width;
  const rust = readFileSync(new URL("src-tauri/src/commands.rs", root), "utf8");
  const positioned = Number(rust.match(/const WEBCAM_CONTROLS_WIDTH: f64 = (\d+(?:\.\d+)?);/)?.[1]);
  // Too narrow, the pill's ends are clipped, and on Windows WebView2 adds a
  // horizontal scrollbar under it.
  assert.ok(created >= needed, `tauri.conf.json makes the window ${created}px; the pill needs ${needed}px`);
  assert.ok(positioned >= needed, `WEBCAM_CONTROLS_WIDTH is ${positioned}px; the pill needs ${needed}px`);
  assert.equal(created, positioned, "The window is created and positioned at the same width");
});
