// Missing songs of an import: kept with the playlist and filled in later (playlists.php).
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer, Client, mp3 } from "./server.mjs";

let server, anna, bob;
const id = (n) => "wanted" + String(n).padStart(16, "0");
const music = (name) => path.join(server.site, "music", name);
const item = (n, title, song = null) => ({ id: id(n), title, artists: ["Test Artist"], seconds: 20 + n, song });
const importItems = async (who, data) => {
  const res = await who.api("spotifyImport", { data: JSON.stringify(data) });
  assert.equal(res.status, "success", res.response);
  return res.data;
};
const get = async (who, pid) => JSON.parse(await who.request("api.php?action=getPlaylist&id=" + pid)).data;
const wanted = async (who, pid) => JSON.parse(await who.request("api.php?action=playlistWanted&id=" + pid)).data;
/** Upload songs with a title and the length item(n, …) has. */
async function upload(...songs) {
  const form = new FormData();
  form.append("csrf_token", anna.csrf);
  for (const [n, title] of songs) form.append("files[]", new Blob([mp3(20 + n, title, "Test Artist")], { type: "audio/mpeg" }), title + ".mp3");
  const res = JSON.parse(await anna.request("api.php", form));
  assert.equal(res.status, "success", res.response);
  return res.data.filled;
}

before(async () => {
  server = await startServer(8980, {}, (site) => {
    rmSync(path.join(site, "music"), { recursive: true });
    mkdirSync(path.join(site, "music"));
    for (const [n, t] of [[1, "Alpha"], [2, "Bravo"], [3, "Charlie"]]) writeFileSync(path.join(site, "music", t + ".mp3"), mp3(20 + n, t, "Test Artist"));
  });
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());

const list = (extra = {}) => ({ playlist: "", name: "Import", items: [
  item(10, "First"), item(1, "Alpha", "Alpha.mp3"), item(11, "Middle One"), item(12, "Middle Two"), item(2, "Bravo", "Bravo.mp3"), item(13, "Last"),
], ...extra });

test("an import keeps the missing songs and where they go", async () => {
  const p = await importItems(anna, list());
  assert.deepEqual([p.songs, p.wanted, p.added, p.waiting], [["Alpha.mp3", "Bravo.mp3"], 4, 2, 4]);
  const w = (await wanted(anna, p.id)).wanted;
  assert.deepEqual(w.map((x) => [x.title, x.after]), [["First", null], ["Middle One", "Alpha.mp3"], ["Middle Two", "Alpha.mp3"], ["Last", "Bravo.mp3"]]);
});

test("uploads take their place, in any order", async () => {
  const p = await importItems(anna, list({ name: "Order" }));
  const filled = await upload([12, "Middle Two"]);
  assert.ok(filled.some((f) => f.id === p.id && f.count === 1));
  assert.deepEqual((await get(anna, p.id)).songs, ["Alpha.mp3", "Middle_Two.mp3", "Bravo.mp3"]);
  await upload([11, "Middle One"]);
  await upload([13, "Last"], [10, "First"]);
  const now = await get(anna, p.id);
  assert.deepEqual(now.songs, ["First.mp3", "Alpha.mp3", "Middle_One.mp3", "Middle_Two.mp3", "Bravo.mp3", "Last.mp3"]);
  assert.equal(now.wanted, 0);
  assert.ok(!readFileSync(path.join(server.site, "playlists", p.id + ".json"), "utf8").includes("wanted"));
});

test("a run of missing songs keeps its order when the first comes first", async () => {
  const p = await importItems(anna, { playlist: "", name: "Run", items: [item(1, "Alpha", "Alpha.mp3"), item(21, "Run One"), item(22, "Run Two"), item(2, "Bravo", "Bravo.mp3")] });
  await upload([21, "Run One"]);
  await upload([22, "Run Two"]);
  assert.deepEqual((await get(anna, p.id)).songs, ["Alpha.mp3", "Run_One.mp3", "Run_Two.mp3", "Bravo.mp3"]);
});

test("reordering moves the place along, and without the neighbour it goes last", async () => {
  const p = await importItems(anna, { playlist: "", name: "Moved", items: [
    item(1, "Alpha", "Alpha.mp3"), item(31, "After Alpha"), item(2, "Bravo", "Bravo.mp3"), item(32, "After Bravo"), item(3, "Charlie", "Charlie.mp3")] });
  await anna.api("reorderPlaylist", { id: p.id, songs: JSON.stringify(["Charlie.mp3", "Bravo.mp3", "Alpha.mp3"]), if_version: p.version });
  await anna.api("removeFromPlaylist", { id: p.id, song: "Bravo.mp3" });
  await upload([31, "After Alpha"]);
  await upload([32, "After Bravo"]);
  assert.deepEqual((await get(anna, p.id)).songs, ["Charlie.mp3", "Alpha.mp3", "After_Alpha.mp3", "After_Bravo.mp3"]);
});

test("files copied to the music folder fill in when the playlist is opened, not for readers", async () => {
  const p = await importItems(anna, { playlist: "", name: "Copied", items: [item(1, "Alpha", "Alpha.mp3"), item(41, "Copied In")] });
  await anna.api("setPlaylistSharing", { id: p.id, shared: 1, collab: 0 });
  writeFileSync(music("Copied In.mp3"), mp3(61, "Copied In", "Test Artist"));
  const read = await get(bob, p.id);
  assert.deepEqual([read.songs, read.wanted], [["Alpha.mp3"], 1]);
  assert.equal((await wanted(bob, p.id)).can_edit, false);
  assert.equal((await bob.api("wantedDismiss", { id: p.id, wanted: id(41) })).status, "error");
  assert.equal((await bob.api("wantedChoose", { id: p.id, wanted: id(41), song: "Bravo.mp3" })).status, "error");
  assert.deepEqual((await get(anna, p.id)).songs, ["Alpha.mp3", "Copied In.mp3"]);
});

test("choosing and dismissing by hand; a removed song doesn't come back", async () => {
  const p = await importItems(anna, { playlist: "", name: "Hand", items: [item(1, "Alpha", "Alpha.mp3"), item(51, "Nowhere"), item(52, "Never"), item(2, "Bravo", "Bravo.mp3")] });
  let res = await anna.api("wantedChoose", { id: p.id, wanted: id(51), song: "nope.mp3" });
  assert.equal(res.status, "error");
  res = await anna.api("wantedChoose", { id: p.id, wanted: id(51), song: "Charlie.mp3" });
  assert.deepEqual([res.data.songs, res.data.wanted], [["Alpha.mp3", "Charlie.mp3", "Bravo.mp3"], 1]);
  res = await anna.api("wantedDismiss", { id: p.id, wanted: id(52) });
  assert.equal(res.data.wanted, 0);
  res = await anna.api("removeFromPlaylist", { id: p.id, song: "Charlie.mp3" });
  assert.equal(res.data.wanted, 0);
});

test("an uncertain match waits, and is offered", async () => {
  const p = await importItems(anna, { playlist: "", name: "Maybe", items: [{ ...item(1, "Alpha"), seconds: 200 }] });
  assert.equal((await get(anna, p.id)).wanted, 1);
  assert.deepEqual((await wanted(anna, p.id)).wanted[0].candidates.map((c) => c.song), ["Alpha.mp3"]);
});

test("into an existing playlist: no duplicates, and junk is refused", async () => {
  const p = await importItems(anna, { playlist: "", name: "Base", items: [item(1, "Alpha", "Alpha.mp3")] });
  const more = { playlist: p.id, items: [item(61, "Lead"), item(1, "Alpha", "Alpha.mp3"), item(2, "Bravo", "Bravo.mp3"), item(61, "Lead"),
    { id: "../x", title: "Bad" }, { id: id(62), title: "" }, item(63, "Fake", "../../etc/passwd")] };
  await importItems(anna, more);
  const now = await importItems(anna, more);
  assert.deepEqual([now.songs, now.wanted, now.added], [["Alpha.mp3", "Bravo.mp3"], 2, 0]);
  assert.equal((await bob.api("spotifyImport", { data: JSON.stringify(more) })).status, "error");
  assert.equal((await anna.api("spotifyImport", { data: "x" })).status, "error");
});

test("a list longer than PHP's limit on form fields", async () => {
  const items = Array.from({ length: 1580 }, (_, n) => item(1000 + n, "Long " + n));
  assert.equal((await importItems(anna, { playlist: "", name: "Long", items })).wanted, 1580);
});
