import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// On Windows, building a webview window inside a synchronous Tauri command
// deadlocks WebView2 (see tauri's `WebviewWindowBuilder` docs): the window
// appears but its page never loads, so it stays blank and white. Commands
// that open a window must be async.
const src = fileURLToPath(new URL("../src-tauri/src/", import.meta.url));

function rustFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? rustFiles(path) : path.endsWith(".rs") ? [path] : [];
  });
}

/** Each `#[tauri::command]` function: its name, whether it is async, and its body. */
function commands(path) {
  const text = readFileSync(path, "utf8");
  const found = [];
  const re = /#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*pub(?:\(crate\))?\s+(async\s+)?fn\s+(\w+)/g;
  for (let m; (m = re.exec(text)); ) {
    // The body: from the first `{` after the signature to its matching `}`.
    let i = text.indexOf("{", m.index + m[0].length);
    const start = i;
    for (let depth = 0; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}" && --depth === 0) break;
    }
    found.push({ file: path, name: m[2], isAsync: Boolean(m[1]), body: text.slice(start, i + 1) });
  }
  return found;
}

const all = rustFiles(src).flatMap(commands);

test("commands that build a webview window are async", () => {
  assert.ok(all.length > 50, "found the app's commands");
  const sync = all.filter((c) => !c.isAsync && c.body.includes("WebviewWindowBuilder::new"));
  assert.deepEqual(sync.map((c) => c.name), []);
});

test("the Local recording viewer opens from an async command", () => {
  const viewer = all.filter((c) => c.file.endsWith(join("local", "viewer.rs")) && /\b(show|open_window)\(/.test(c.body));
  assert.ok(viewer.some((c) => c.name === "show_local_viewer"), "show_local_viewer opens the viewer");
  for (const c of viewer) assert.ok(c.isAsync, `${c.name} opens the viewer window, so it must be async`);
});
