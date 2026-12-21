// Playlist zip download (downloadPlaylist in playlists.php).
// Run: node --test "tests/*.test.mjs" (needs php with zip and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer, Client } from "./server.mjs";

let server, anna, bob;
const created = [];

before(async () => {
  server = await startServer(8974);
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  const made = await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  assert.equal(made.status, "success", made.response);
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(async () => {
  for (const id of created) {
    try { await anna.api("deletePlaylist", { id }); } catch { /* already gone */ }
  }
  await server?.stop();
});

const cookie = (who) => Object.entries(who.cookies).map(([k, v]) => `${k}=${v}`).join("; ");

async function post(who, data) {
  const form = new FormData();
  form.append("csrf_token", who.csrf);
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) value.forEach((item) => form.append(key + "[]", item));
    else form.append(key, value);
  }
  return JSON.parse(await who.request("api.php", form));
}

async function makePlaylist(name, songs) {
  const res = await post(anna, { action: "createPlaylist", name, songs });
  assert.equal(res.status, "success", res.response);
  created.push(res.data.id);
  return res.data;
}

async function download(who, id) {
  return fetch(server.url + "api.php?action=downloadPlaylist&id=" + encodeURIComponent(id), {
    headers: { cookie: cookie(who) },
  });
}

function zipNames(buf) {
  const dir = mkdtempSync(path.join(tmpdir(), "mp3zip-"));
  const file = path.join(dir, "playlist.zip");
  writeFileSync(file, buf);
  try {
    const listed = execFileSync("php", ["-r", `
      $z = new ZipArchive();
      if ($z->open($argv[1]) !== true) { fwrite(STDERR, "open failed\\n"); exit(1); }
      for ($i = 0; $i < $z->numFiles; $i++) echo $z->getNameIndex($i), "\\n";
    `, "--", file], { encoding: "utf8" });
    return listed.trim().split("\n").filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a playlist downloads as a zip of its songs in order", async () => {
  const library = (await anna.api("ls")).data.map((s) => s.filename);
  assert.ok(library.length >= 2, "need at least two songs in the library");
  const songs = [library[1], library[0], "missing-from-library.mp3"];
  const playlist = await makePlaylist("Zip test", songs);

  const res = await download(anna, playlist.id);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") || "", /zip/);
  assert.match(res.headers.get("content-disposition") || "", /Zip test\.zip/);
  const names = zipNames(Buffer.from(await res.arrayBuffer()));
  const entry = (n, song) => {
    const base = path.basename(song);
    const dir = song.includes("/") ? song.slice(0, song.lastIndexOf("/")) : "";
    const file = String(n).padStart(2, "0") + " - " + base;
    return dir ? dir + "/" + file : file;
  };
  assert.deepEqual(names, [entry(1, library[1]), entry(2, library[0])]);
});

test("an empty playlist is refused", async () => {
  const playlist = await makePlaylist("Empty zip", []);
  const res = await download(anna, playlist.id);
  const body = JSON.parse(await res.text());
  assert.equal(body.status, "error");
  assert.match(body.response, /no songs/i);
});

test("another user cannot download a private playlist", async () => {
  const library = (await anna.api("ls")).data.map((s) => s.filename);
  const playlist = await makePlaylist("Private zip", [library[0]]);
  const res = await download(bob, playlist.id);
  const body = JSON.parse(await res.text());
  assert.equal(body.status, "error");
  assert.match(body.response, /not found/i);
});
