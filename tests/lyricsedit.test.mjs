// Editing a song's .lrc file from the page, and the marks in the song table (lyrics.php).
// LRCLIB's answers are put in the cache first, so nothing here contacts it.
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client, mp3, startServer } from "./server.mjs";

let server, anna, bob;
const at = (name) => path.join(server.site, name);

/** Cache an answer of LRCLIB for a song, made by lyrics.php itself. */
function cacheAnswer(site, song, track) {
  const code = `
    chdir($argv[1]); include 'lyrics.php';
    @mkdir(LYRICS_CACHE_DIR, 0775, true);
    $path = str_replace('\\\\', '/', realpath('music')) . '/' . $argv[2];
    foreach ([$path, realpath('music/' . $argv[2])] as $p) {
      file_put_contents(LYRICS_CACHE_DIR . '/' . sha1($p) . '.json', json_encode(lyricsRecord(json_decode($argv[3], true), ['x']), JSON_UNESCAPED_UNICODE));
    }`;
  execFileSync("php", ["-r", code, "--", site, song, JSON.stringify(track)]);
}

before(async () => {
  server = await startServer(8985, {}, (site) => {
    const music = path.join(site, "music");
    mkdirSync(music, { recursive: true });
    for (const name of ["synced", "plain", "instrumental", "none", "new", "own"]) writeFileSync(path.join(music, `${name}.mp3`), mp3(5));
    writeFileSync(path.join(music, "own.lrc"), "\ufeff[ti:Own]\r\n[00:01.00]First\r\n");
    cacheAnswer(site, "synced.mp3", { syncedLyrics: "[00:01.50]Blå\n[01:02.03]Two", plainLyrics: "Blå\nTwo" });
    cacheAnswer(site, "plain.mp3", { plainLyrics: "\"One\"\nTwo" });
    cacheAnswer(site, "instrumental.mp3", { instrumental: true });
    cacheAnswer(site, "none.mp3", null);
  });
  anna = await new Client(server.url).login("anna", "test-anna");
  await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());

const get = async (who, action, song) => JSON.parse(await who.request("api.php?" + new URLSearchParams({ action, song })));
async function marks() {
  const data = JSON.parse(/window\.songData = (\{.*?\});<\/script>/.exec(await bob.request("index.php"))[1]);
  const cell = (row, field) => row[data.fields.indexOf(field)];
  return Object.fromEntries(data.rows.map((row) => [cell(row, "filename").replace(".mp3", ""), cell(row, "lyrics")]));
}

test("the song table says which songs have lyrics", async () => {
  const { synced, plain, instrumental, none, own, new: unknown } = await marks();
  assert.deepEqual({ synced, plain, instrumental, none, own, unknown },
    { synced: "synced", plain: "plain", instrumental: "instrumental", none: "none", own: "synced", unknown: "" });
});

test("an answer older than the song doesn't count", async () => {
  const later = new Date(Date.now() + 60000);
  utimesSync(at("music/none.mp3"), later, later);
  assert.equal((await marks()).none, "");
  const now = new Date(Date.now() - 60000);
  utimesSync(at("music/none.mp3"), now, now);
  assert.equal((await marks()).none, "none");
});

test("editing starts with the file, or else with what LRCLIB has", async () => {
  const own = (await get(anna, "lyricsEdit", "own.mp3")).data;
  assert.equal(own.text, "[ti:Own]\n[00:01.00]First\n");
  assert.equal(own.source, "file");
  assert.match(own.version, /^[0-9a-f]{40}$/);
  const synced = (await get(anna, "lyricsEdit", "synced.mp3")).data;
  assert.deepEqual(synced, { text: "[00:01.50]Blå\n[01:02.03]Two", source: "lrclib", version: "", name: "synced.lrc", state: "synced" });
  assert.equal((await get(anna, "lyricsEdit", "plain.mp3")).data.text, "\"One\"\nTwo");
  assert.deepEqual((({ text, source }) => [text, source])((await get(anna, "lyricsEdit", "none.mp3")).data), ["", "none"]);
});

test("saving writes the .lrc, not the song, and shows at once", async () => {
  const song = readFileSync(at("music/none.mp3"));
  const res = await anna.api("lyricsSave", { song: "none.mp3", version: "", text: "[00:02.00]Trøndersk\r\n[00:03.00]<b>to</b>\r\n\r\n" });
  assert.equal(res.status, "success", res.response);
  assert.equal(res.data.state, "synced");
  assert.equal(readFileSync(at("music/none.lrc"), "utf8"), "[00:02.00]Trøndersk\n[00:03.00]<b>to</b>\n");
  assert.ok(readFileSync(at("music/none.mp3")).equals(song));
  assert.deepEqual((await get(bob, "lyrics", "none.mp3")).data.synced, [[2, "Trøndersk"], [3, "<b>to</b>"]]);
  assert.equal((await marks()).none, "synced");
  assert.deepEqual(readdirSync(at("music")).filter((f) => f.endsWith(".tmp")), []);
});

test("a save doesn't undo someone else's", async () => {
  const { version } = (await get(anna, "lyricsEdit", "own.mp3")).data;
  writeFileSync(at("music/own.lrc"), "Theirs");
  const res = await anna.api("lyricsSave", { song: "own.mp3", version, text: "Mine" });
  assert.equal(res.status, "error");
  assert.equal(res.data.conflict, true);
  assert.equal(readFileSync(at("music/own.lrc"), "utf8"), "Theirs");
  assert.equal((await anna.api("lyricsDelete", { song: "own.mp3", version })).data.conflict, true);
  const again = await anna.api("lyricsSave", { song: "own.mp3", version: res.data.version, text: "Mine" });
  assert.equal(again.data.state, "plain");
  assert.equal(readFileSync(at("music/own.lrc"), "utf8"), "Mine\n");
});

test("saving says how many lines have no time yet", async () => {
  const save = async (text) => (await anna.api("lyricsSave", { song: "instrumental.mp3", version: (await get(anna, "lyricsEdit", "instrumental.mp3")).data.version, text })).response;
  assert.match(await save("[ti:x]\n[00:01.00]one\ntwo\n\n[Chorus]\n"), /2 lines have no time/);
  assert.equal(await save("[ti:x]\n[00:01.00]one\n[00:02.00][01:02.00]two"), "Lyrics saved.");
  assert.equal(await save("one\ntwo"), "Lyrics saved.");
});

test("text without lyrics isn't saved", async () => {
  for (const text of ["", " \n\n", "[ti:Only a title]"]) {
    assert.equal((await anna.api("lyricsSave", { song: "new.mp3", version: "", text })).status, "error");
  }
  assert.equal(existsSync(at("music/new.lrc")), false);
});

test("deleting moves the file away and brings LRCLIB's back", async () => {
  await anna.api("lyricsSave", { song: "plain.mp3", version: "", text: "[00:01.00]Mine" });
  const { version } = (await get(anna, "lyricsEdit", "plain.mp3")).data;
  const res = await anna.api("lyricsDelete", { song: "plain.mp3", version });
  assert.equal(res.data.state, "plain");
  assert.equal(readFileSync(at("deleted/plain.lrc"), "utf8"), "[00:01.00]Mine\n");
  assert.equal((await get(bob, "lyrics", "plain.mp3")).data.plain, "\"One\"\nTwo");
  assert.equal((await anna.api("lyricsDelete", { song: "plain.mp3", version: "" })).status, "error");
});

test("only admins edit, and only songs in the library", async () => {
  assert.equal((await get(bob, "lyricsEdit", "own.mp3")).status, "error");
  for (const action of ["lyricsSave", "lyricsDelete"]) {
    assert.equal((await bob.api(action, { song: "own.mp3", version: "", text: "x" })).data.admin, false);
  }
  assert.ok(!(await bob.request("index.php")).includes("lyricsEditor\""));
  assert.ok((await anna.request("index.php")).includes("lyricsEditor\""));
  for (const song of ["../config.mp3", "missing.mp3", ""]) {
    assert.equal((await anna.api("lyricsSave", { song, version: "", text: "x" })).response, "Song not found.");
  }
  const noToken = JSON.parse(await anna.request("api.php", { action: "lyricsSave", song: "new.mp3", version: "", text: "x" }));
  assert.equal(noToken.status, "error");
  assert.equal(existsSync(at("music/new.lrc")), false);
});
