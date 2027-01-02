// Letters like æ, ø and å in the names of uploaded songs (library.php, tools/restore-names.php).
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { startServer, Client } from "./server.mjs";

let server, anna;
const music = (name) => path.join(server.site, "music", name);

before(async () => {
  server = await startServer(8975);
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
});
after(() => server?.stop());

async function upload(name) {
  const form = new FormData();
  form.append("csrf_token", anna.csrf);
  form.append("files[]", new Blob([readFileSync(music("Serpantine.mp3"))], { type: "audio/mpeg" }), name);
  return JSON.parse(await anna.request("api.php", form));
}

test("uploads keep letters and replace the rest", async () => {
  assert.equal((await upload("Ærlig Øl & Blåbær (é).mp3")).status, "success");
  assert.ok(existsSync(music("Ærlig_Øl___Blåbær__é_.mp3")));
  assert.equal((await upload("Bla\u030Aba\u0308r.mp3")).status, "success"); // macOS: letter + combining mark
  assert.ok(existsSync(music("Blåbär.mp3")));
});

test("restore-names renames mangled songs and what points to them", async () => {
  const old = "Bad_Spit__H__kkertfolket_-_S__ndags__pent.mp3", now = "Bad_Spit__Høkkertfolket_-_Søndagsåpent.mp3";
  cpSync(music("Serpantine.mp3"), music(old));
  cpSync(music("Serpantine.lrc"), music(old.replace(".mp3", ".lrc")));
  const tool = (...args) => execFileSync("php", ["tools/restore-names.php", ...args], {
    cwd: server.site, encoding: "utf8", env: { ...process.env, DATA_DIR: server.data }, stdio: ["ignore", "pipe", "ignore"],
  });
  assert.match(tool(), /No names to restore/); // no tags to take the letters from

  const ok = async (action, data) => { const r = await anna.api(action, data); assert.equal(r.status, "success", r.response); return r.data; };
  await ok("songEdit", { file: old, title: "Søndagsåpent", artist: "Bad Spit, Høkkertfolket" });
  const mix = await ok("createPlaylist", { name: "Mix", songs: JSON.stringify([old, "Divergence.mp3"]) });
  await ok("toggleFavorite", { song: old });
  await ok("nowPlaying", { song: old, position: 1, playing: "true" });
  server.sql(`INSERT INTO plays(user_id, play_id, song, started_at) VALUES(1, 'abcdefgh', '${old}', 1)`);
  server.sql(`INSERT OR REPLACE INTO player_state(user_id, state, version) VALUES(1, '{"song":"${old}","queue":["${old}"],"x":{}}', 4)`);

  assert.match(tool(), /1 songs\. Run again with --apply/);
  assert.ok(existsSync(music(old)));
  assert.match(tool("--apply"), /1 songs renamed/);
  assert.ok(existsSync(music(now)) && !existsSync(music(old)));
  assert.ok(existsSync(music(now.replace(".mp3", ".lrc")))); // its lyrics come along

  const get = async (id) => JSON.parse(await anna.request(`api.php?action=getPlaylist&id=${id}`)).data;
  const after = await get(mix.id);
  assert.deepEqual(after.songs, [now, "Divergence.mp3"]);
  assert.equal(after.version, mix.version + 1); // open pages notice the change
  assert.deepEqual((await get("favorites")).songs, [now]);
  assert.equal(JSON.parse(readFileSync(path.join(server.site, "metadata/overrides.json"), "utf8"))[now].title, "Søndagsåpent");
  assert.equal(server.sql("SELECT song FROM plays")[0].song, now);
  assert.equal(server.sql("SELECT song FROM presence")[0].song, now);
  assert.deepEqual(server.sql("SELECT state, version FROM player_state")[0],
    { state: `{"song":"${now}","queue":["${now}"],"x":{}}`, version: 5 });
  assert.match(tool(), /No names to restore/);
});
