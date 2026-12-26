// audiograph.js: getting the sound back when something else stopped the audio context.
// Run: node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

/** audiograph.js with a built graph. w.tick() is one check, `seconds` later on the context's clock. */
function setup() {
  const w = { calls: [], on: {} };
  const node = () => new Proxy({ connect() {}, disconnect() {} }, { get: (t, k) => t[k] ?? (t[k] = { value: 0 }) });
  const ctx = {
    state: "running", currentTime: 0, destination: {},
    createMediaElementSource: node, createGain: node, createDynamicsCompressor: node,
    resume() { w.calls.push("resume"); ctx.state = "running"; return Promise.resolve(); },
    suspend() { w.calls.push("suspend"); ctx.state = "suspended"; return Promise.resolve(); },
  };
  const audio = { paused: false, ended: false, addEventListener: (name, fn) => { w.on[name] = fn; } };
  const document = {
    querySelector: () => audio, removeEventListener() {},
    addEventListener: (name, fn) => { w.on[name] = fn; },
  };
  Object.assign(w, { ctx, audio, document, window: w, loudnessEqualization: true, console: { warn() {} } });
  w.AudioContext = function () { return ctx; };
  w.setInterval = (fn) => { w.check = fn; };
  vm.runInContext(readFileSync(new URL("../audiograph.js", import.meta.url), "utf8"), vm.createContext(w));
  w.on.pointerdown();
  w.tick = async (seconds) => { ctx.currentTime += seconds; w.check(); await new Promise(setImmediate); };
  return w;
}

test("nothing happens while the sound runs", async () => {
  const w = setup();
  for (let i = 0; i < 5; i++) await w.tick(3);
  assert.deepEqual(w.calls, []);
});

test("a context that was suspended or interrupted during a song is resumed", () => {
  for (const state of ["suspended", "interrupted"]) {
    const w = setup();
    w.ctx.state = state;
    w.ctx.onstatechange();
    assert.deepEqual(w.calls, ["resume"], state);
  }
});

test("a paused song is left alone, and gets its sound back on play", async () => {
  const w = setup();
  w.audio.paused = true;
  w.ctx.state = "suspended";
  w.ctx.onstatechange();
  await w.tick(0);
  await w.tick(0);
  assert.deepEqual(w.calls, []);
  w.audio.paused = false;
  w.on.play();
  assert.deepEqual(w.calls, ["resume"]);
});

test("a clock that stands still opens the output again", async () => {
  const w = setup();
  await w.tick(3);
  await w.tick(0);
  assert.deepEqual(w.calls, ["suspend", "resume"]);
  await w.tick(3);
  await w.tick(3);
  assert.equal(w.calls.length, 2, "it runs again");
});
