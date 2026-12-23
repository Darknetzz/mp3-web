// "Keep me signed in" (auth.php), with the site in a subfolder that a proxy may hide.
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import path from "node:path";
import { startServer, Client } from "./server.mjs";

const NAME = "mp3web_remember";
let server, url;

before(async () => {
  server = await startServer(8979);
  symlinkSync(server.site, path.join(server.site, "mp3"));
  url = server.url + "mp3/";
});
after(() => server?.stop());

/** Sign in and return the remember cookies the server set. */
async function signIn(remember) {
  const who = new Client(url);
  await who.readToken();
  const res = await fetch(url + "api.php", {
    method: "POST", headers: { cookie: "PHPSESSID=" + who.cookies.PHPSESSID },
    body: new URLSearchParams({ action: "login", username: "anna", password: "test-anna", csrf_token: who.csrf, ...(remember && { remember: "1" }) }),
  });
  assert.equal((await res.json()).status, "success");
  return res.headers.getSetCookie().filter((c) => c.startsWith(NAME + "="));
}
const open = (cookie) => fetch(url + "index.php", { redirect: "manual", headers: { cookie } });

test("the cookie is for the whole site, and an old one on the subfolder is removed", async () => {
  const cookies = await signIn(true);
  const live = cookies.filter((c) => /=[a-f0-9]{18}(:|%3A)/.test(c));
  assert.equal(live.length, 1);
  assert.match(live[0], /; path=\/(;|$)/i);
  assert.match(live[0], /max-age=(2592000|2591999)(;|$)/i); // one less when the second ticks over
  const old = cookies.filter((c) => /; path=\/mp3\/(;|$)/i.test(c));
  assert.equal(old.length, 1);
  assert.match(old[0], /max-age=0/i);
});

test("it signs you in without a session", async () => {
  const live = (await signIn(true)).find((c) => /; path=\/(;|$)/i.test(c));
  assert.equal((await open(live.split(";")[0])).status, 200);
  assert.equal((await open("")).status, 302);
});

test("no cookie when the box isn't ticked", async () => {
  assert.deepEqual(await signIn(false), []);
});
