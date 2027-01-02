// Lyrics from a .lrc file next to the song (lyrics.php). Nothing here contacts LRCLIB.
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client, mp3, startServer } from "./server.mjs";

let server, client;

before(async () => {
  server = await startServer(8984, {}, (site) => {
    const music = path.join(site, "music");
    mkdirSync(path.join(music, "sub"), { recursive: true });
    for (const name of ["plain", "latin", "sub/synced"]) writeFileSync(path.join(music, `${name}.mp3`), mp3(5));
    writeFileSync(path.join(music, "sub/synced.lrc"), "\ufeff[ti:Synced]\r\n\r\n[00:02.50]Second\r\n[00:01.00]First å\r\n");
    writeFileSync(path.join(music, "plain.lrc"), "[by:me]\nOne line\nAnother line\n");
    writeFileSync(path.join(music, "latin.lrc"), Buffer.from("[00:01.00]bl\xe5b\xe6r", "latin1"));
  });
  client = await new Client(server.url).login("anna", "test-anna");
});
after(() => server?.stop());

const lyrics = async (song) => JSON.parse(await client.request("api.php?" + new URLSearchParams({ action: "lyrics", song })));

test("synced .lrc in a subfolder", async () => {
  const res = await lyrics("sub/synced.mp3");
  assert.equal(res.status, "success");
  assert.equal(res.data.source, "file");
  assert.deepEqual(res.data.synced, [[1, "First å"], [2.5, "Second"]]);
});

test(".lrc without times is plain text", async () => {
  const { data } = await lyrics("plain.mp3");
  assert.equal(data.synced, null);
  assert.equal(data.plain, "One line\nAnother line");
});

test(".lrc that isn't UTF-8", async () => {
  assert.deepEqual((await lyrics("latin.mp3")).data.synced, [[1, "blåbær"]]);
});

test("edits to the .lrc show at once, and nothing is cached", async () => {
  writeFileSync(path.join(server.site, "music/plain.lrc"), "[00:03.00]Changed");
  assert.deepEqual((await lyrics("plain.mp3")).data.synced, [[3, "Changed"]]);
  assert.equal(existsSync(path.join(server.site, "cache/lyrics")), false);
});

test("UTF-16, word times and [offset]", async () => {
  const text = "\ufeff[offset:+500]\r\n[00:12.00]<00:12.00>Blå <00:12.50>himmel";
  writeFileSync(path.join(server.site, "music/latin.lrc"), Buffer.from(text, "utf16le"));
  assert.deepEqual((await lyrics("latin.mp3")).data.synced, [[11.5, "Blå himmel"]]);
});

test("headings stay in plain lyrics", async () => {
  writeFileSync(path.join(server.site, "music/plain.lrc"), "[ti:Song]\n[Chorus: Anna]\nLa la");
  assert.equal((await lyrics("plain.mp3")).data.plain, "[Chorus: Anna]\nLa la");
});

test("deleting a song takes its .lrc along, unless another song uses it", async () => {
  const at = (name) => path.join(server.site, name);
  writeFileSync(at("music/plain.ogg"), mp3(5));
  for (const [song, moved] of [["plain.ogg", false], ["plain.mp3", true]]) {
    const res = await client.api("rm", { file: song });
    assert.equal(res.status, "success", res.response);
    assert.equal(existsSync(at("deleted/plain.lrc")), moved);
    assert.equal(existsSync(at("music/plain.lrc")), !moved);
  }
});

test("the songs in music/ have lyrics", async () => {
  for (const song of ["Chill With Me (Free Download)", "Divergence", "Serpantine"]) {
    const { data } = await lyrics(song + ".mp3");
    assert.equal(data.source, "file", song);
    assert.ok(data.synced.length > 30, song);
  }
});
