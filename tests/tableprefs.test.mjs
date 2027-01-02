// The song table's columns, their order and the sort, saved per user (songcolumns.php).
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, Client } from "./server.mjs";

let server, anna, bob;
before(async () => {
  server = await startServer(8976);
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());

const save = (who, prefs) => who.api("setTablePrefs", { prefs: JSON.stringify(prefs) });
/** The table in the page: all columns in order, the shown ones, and the sort. */
async function table(who) {
  const html = await who.request("index.php");
  const columns = JSON.parse(/window\.songColumns = (\[.*?\]);\n/.exec(html)[1]);
  const headers = [...html.matchAll(/<th data-field="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(headers, columns.map((c) => c.field));
  return {
    order: headers,
    shown: columns.filter((c) => c.visible).map((c) => c.field).join(),
    sort: JSON.parse(/window\.songTablePrefs = (\{.*?\});<\/script>/.exec(html)[1]).sort,
  };
}

test("the default_table_cols setting applies until columns are picked", async () => {
  assert.equal((await table(bob)).shown, "cover,title,duration,lyrics,favorite,queue,more");
  await bob.request("api.php", new URLSearchParams([
    ["action", "setconfig"], ["csrf_token", bob.csrf], ["config[key]", "default_table_cols"],
    ["config[value][]", "#"], ["config[value][]", "name"], ["config[value][]", "artist"],
  ]));
  assert.equal((await table(bob)).shown, "cover,id,name,artist,favorite,more");
  await save(bob, { visible: { id: false, artist: false, album: true } });
  assert.equal((await table(bob)).shown, "cover,name,album,favorite,more");
  await save(bob, { visible: null });
  assert.equal((await table(bob)).shown, "cover,id,name,artist,favorite,more");
});

test("columns, order and sort are saved for that user only", async () => {
  const before = await table(bob);
  await save(anna, { order: ["cover", "duration", "name"] });
  await save(anna, { visible: { year: true } });
  await save(anna, { sort: "name:desc" });
  const mine = await table(anna);
  assert.ok(mine.order.indexOf("duration") < mine.order.indexOf("name"));
  assert.match(mine.shown, /year/);
  assert.equal(mine.sort, "name:desc");
  assert.deepEqual(await table(bob), before);
});

test("a column missing from the saved order goes after its default neighbour", async () => {
  const all = (await table(anna)).order;
  await save(anna, { order: ["more", "name", "cover", ...all.filter((f) => !["more", "name", "cover", "filename"].includes(f))] });
  const { order } = await table(anna);
  assert.deepEqual(order.slice(0, 4), ["cover", "more", "name", "filename"]);
  assert.deepEqual([...order].sort(), [...all].sort());
});

test("junk is dropped", async () => {
  await save(bob, { sort: "" });
  const { data } = await save(bob, { order: ["name", "name", "x", 1, null], visible: { cover: false, x: true, name: "yes" }, sort: "cover:asc", y: 1 });
  assert.deepEqual(data.table, { order: ["name"], visible: { name: false }, sort: "" });
  assert.equal((await save(bob, "x")).status, "error");
});

test("only admins get the delete column", async () => {
  await save(bob, { order: ["delete", "name"], visible: { delete: true, name: true } });
  assert.ok(!(await table(bob)).order.includes("delete"));
});

test("session defaults and the table don't overwrite each other", async () => {
  await save(anna, { sort: "date:desc" });
  const res = await anna.api("setUserPrefs", { prefs: JSON.stringify({ session_name: "Party" }) });
  assert.equal(res.data.prefs.table, undefined);
  assert.equal((await table(anna)).sort, "date:desc");
  await save(anna, { sort: "name:asc" });
  assert.equal(JSON.parse(server.sql("SELECT prefs FROM users WHERE username = 'anna'")[0].prefs).session_name, "Party");
});
