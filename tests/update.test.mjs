// The new version notice: the server's page version, and when update.js shows the notice.
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, utimesSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { startServer, Client } from "./server.mjs";

let server, anna;
before(async () => {
  server = await startServer(8991);
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
});
after(() => server?.stop());

const version = async () => (await anna.api("pageVersion")).data.version;
const touch = (file, at) => utimesSync(path.join(server.site, file), at, at);

test("the version changes with the page's files, not with others", async () => {
  const first = await version();
  assert.match(first, /^[0-9a-f]{12}$/);
  assert.equal(/var pageVersion\s*= "(\w+)"/.exec(await anna.request("index.php"))[1], first);
  touch("README.md", 1000);
  assert.equal(await version(), first);
  for (const [i, file] of ["history.js", "style.css", "js.php"].entries()) {
    const old = await version();
    touch(file, 2000 + i);
    assert.notEqual(await version(), old, file);
  }
});

test("signed out, there is no version", async () => {
  assert.equal((await new Client(server.url).api("pageVersion")).status, "error");
});

/** update.js in a page of version "a", with a clock and the server's answer in w. */
function page() {
  const w = { now: 1e6, answer: "a", shown: false, asked: 0, on: {}, document: { hidden: false } };
  const node = {
    remove() { w.shown = false; }, append() { w.shown = true; },
    on(event, sel, run) { w.on[event + (run ? sel : "")] = run || sel; return node; },
  };
  const $ = () => node;
  $.getJSON = () => { w.asked++; return { then: (ok) => ok({ status: "success", data: { version: w.answer } }) }; };
  Object.assign(w, { $, window: w, lucideIcon: () => "", pageVersion: "a", apiURL: "api.php", Date: { now: () => w.now }, setInterval: (run) => { w.tick = run; } });
  vm.runInContext(readFileSync(new URL("../update.js", import.meta.url), "utf8"), vm.createContext(w));
  w.check = (answer = w.answer) => { w.answer = answer; w.now += 300000; w.tick(); return w.shown; };
  return w;
}

test("the notice shows once per new version", () => {
  const w = page();
  assert.equal(w.check(), false);
  assert.equal(w.check("b"), true);
  w.on["click.updateLater"]();
  assert.equal(w.check("b"), false, "closed for this version");
  assert.equal(w.check("c"), true, "a newer one");
  assert.equal(w.check("a"), false, "rolled back");
});

test("no checks while hidden, or right after the last one", () => {
  const w = page();
  w.document.hidden = true;
  w.check("b");
  assert.equal(w.asked, 0);
  w.document.hidden = false;
  w.on.visibilitychange();
  w.on.focus();
  assert.equal(w.asked, 1);
  assert.equal(w.shown, true);
});
