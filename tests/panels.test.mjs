import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const code = readFileSync(new URL("../panels.js", import.meta.url), "utf8");

/** panels.js in a fake window of w × h pixels. */
function setup(w, h = 900, sideColumn = "queue") {
  const queries = [];
  const window = {
    matchMedia(text) {
      const [minW, minH] = text.match(/\d+/g).map(Number);
      const query = { minW, minH, get matches() { return w >= minW && h >= minH; }, addEventListener: (_, fn) => { query.fn = fn; } };
      queries.push(query);
      return query;
    },
  };
  const document = { body: { dataset: { sideColumn } } };
  new Function("window", "document", code)(window, document);
  const ui = window.sidePanels;
  const els = {}, isOpen = new Set(), closed = [];
  for (const name of ["queue", "lyrics", "songinfo"]) {
    els[name] = { dataset: {} };
    ui.register(name, els[name], (opts) => { isOpen.delete(name); closed.push([name, opts?.save !== false]); ui.closed(name); });
  }
  return {
    ui, closed, body: document.body.dataset,
    open(...names) { for (const n of names) { isOpen.add(n); ui.opened(n); } return this; },
    resize(width, height = h) {
      const before = queries.map((q) => q.matches);
      w = width; h = height;
      queries.forEach((q, i) => { if (q.matches !== before[i]) q.fn(); });
    },
    slots: () => Object.fromEntries([...isOpen].sort().map((n) => [n, els[n].dataset.slot])),
  };
}

test("one or two panels share a column, also on wide windows", () => {
  const p = setup(1920);
  assert.deepEqual(p.open("queue").slots(), { queue: "full" });
  assert.deepEqual(p.open("lyrics").slots(), { lyrics: "top", queue: "bottom" });
  assert.equal(p.body.panelCols, 1);
});

test("the third panel gets the second column, per the setting", () => {
  for (const [side, want] of [
    ["queue", { lyrics: "bottom", queue: "side", songinfo: "top" }],
    ["lyrics", { lyrics: "side", queue: "bottom", songinfo: "top" }],
    ["songinfo", { lyrics: "top", queue: "bottom", songinfo: "side" }],
    ["nonsense", { lyrics: "bottom", queue: "side", songinfo: "top" }],
  ]) {
    const p = setup(1600, 900, side).open("lyrics", "queue", "songinfo");
    assert.deepEqual(p.slots(), want, side);
    assert.equal(p.body.panelCols, 2);
    assert.deepEqual(p.closed, []);
  }
});

test("a new setting moves open panels", () => {
  const p = setup(1920).open("queue", "lyrics", "songinfo");
  p.body.sideColumn = "lyrics";
  p.ui.layout();
  assert.deepEqual(p.slots(), { lyrics: "side", queue: "bottom", songinfo: "top" });
});

test("without room the oldest panel closes, and that is saved", () => {
  const p = setup(1599).open("queue", "lyrics", "songinfo");
  assert.deepEqual(p.slots(), { lyrics: "bottom", songinfo: "top" });
  assert.deepEqual(p.closed, [["queue", true]]);
  for (const small of [setup(576), setup(1920, 599)]) {
    assert.deepEqual(small.open("queue", "lyrics").slots(), { lyrics: "full" });
  }
});

test("shrinking the window closes the oldest ones without saving", () => {
  const p = setup(1920).open("queue", "lyrics", "songinfo");
  p.resize(1400);
  assert.deepEqual(p.slots(), { lyrics: "bottom", songinfo: "top" });
  p.resize(400);
  assert.deepEqual(p.slots(), { songinfo: "full" });
  assert.deepEqual(p.closed, [["queue", false], ["lyrics", false]]);
});
