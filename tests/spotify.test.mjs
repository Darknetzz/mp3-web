// Spotify sign-in and reading playlists (spotifyapi.php), against a fake Spotify.
// Run: node --test "tests/*.test.mjs" (needs php with curl and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer, Client, mp3 } from "./server.mjs";

const CLIENT = "0123456789abcdef0123456789abcdef", REDIRECT = "https://music.example/mp3/spotify.php";
const pid = (c) => c.repeat(22);
const track = (n, over = {}) => ({ type: "track", id: "track" + String(n).padStart(17, "0"), name: "Song " + n, duration_ms: 180400, artists: [{ name: "Nobody" }], ...over });
const long = Array.from({ length: 230 }, (_, n) => ({ item: track(n) }));
long[0] = { item: track(0, { name: "Alpha", artists: [{ name: "Test Artist" }], duration_ms: 20600 }) };
long[1] = { item: null };
long[2] = { item: { type: "episode", id: "e".repeat(22), name: "Podcast" } };
long[3] = { track: track(3) }; // the old field name
long[4] = { item: track(4, { id: null, is_local: true }) };

/** What the fake Spotify knows and has seen. */
const fake = { access: "access-1", refresh: "refresh-1", n: 1, challenge: "", log: [], next: [], rotate: true };
const spotify = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const url = new URL(req.url, "http://x"), form = new URLSearchParams(body);
  const send = (code, data, headers = {}) => { res.writeHead(code, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(data)); };
  fake.log.push(url.pathname + (form.get("grant_type") ? ":" + form.get("grant_type") : ""));
  if (url.pathname === "/accounts/api/token") {
    if (fake.next.length) return send(...fake.next.shift());
    if (form.get("client_id") !== CLIENT) return send(400, { error: "invalid_client" });
    if (form.get("grant_type") === "authorization_code") {
      const hash = createHash("sha256").update(form.get("code_verifier")).digest("base64url");
      if (form.get("code") !== "good" || hash !== fake.challenge || form.get("redirect_uri") !== REDIRECT) return send(400, { error: "invalid_grant" });
    } else if (form.get("refresh_token") !== fake.refresh) return send(400, { error: "invalid_grant" });
    fake.n++;
    fake.access = "access-" + fake.n;
    if (fake.rotate) fake.refresh = "refresh-" + fake.n;
    return send(200, { access_token: fake.access, expires_in: 3600, ...(fake.rotate ? { refresh_token: fake.refresh } : {}) });
  }
  if (req.headers.authorization !== "Bearer " + fake.access) return send(401, { error: { status: 401 } });
  if (fake.next.length) return send(...fake.next.shift());
  const offset = +url.searchParams.get("offset") || 0, limit = +url.searchParams.get("limit") || 20;
  const page = (items) => ({ items: items.slice(offset, offset + limit), total: items.length, next: offset + limit < items.length ? "http://more" : null });
  switch (url.pathname) {
    case "/api/v1/me": return send(200, { id: "x", display_name: "Test <Person>" });
    case "/api/v1/me/playlists": return send(200, page([{ id: pid("a"), name: "Long", owner: { display_name: "Me" }, items: { total: 230 } }, { id: "bad", name: "x" }, null]));
    case `/api/v1/playlists/${pid("a")}`: return send(200, { name: "Long" });
    case `/api/v1/playlists/${pid("a")}/items`: return send(200, page(long));
    case `/api/v1/playlists/${pid("f")}`: return send(403, { error: { status: 403 } });
    case `/api/v1/tracks/${pid("t")}`: return send(200, track(7));
  }
  send(404, { error: { status: 404 } });
});

let server, anna, bob;
const link = (c) => "https://open.spotify.com/playlist/" + pid(c) + "?si=abc";
const row = () => server.sql("SELECT * FROM spotify_accounts")[0];
/** Start signing in; returns the address Spotify would send the browser back to. */
async function start(who = anna) {
  const res = await who.api("spotifyConnect", { redirect_uri: REDIRECT });
  assert.equal(res.status, "success", res.response);
  const q = new URL(res.data.url).searchParams;
  fake.challenge = q.get("code_challenge");
  return q;
}
/** Open spotify.php; returns where it redirects to. */
async function back(who, query) {
  const res = await fetch(server.url + "spotify.php?" + new URLSearchParams(query), { redirect: "manual", headers: { cookie: Object.entries(who.cookies).map(([k, v]) => `${k}=${v}`).join("; ") } });
  return res.headers.get("location");
}
const connect = async () => back(anna, { code: "good", state: (await start()).get("state") });

before(async () => {
  await new Promise((r) => spotify.listen(8982, "127.0.0.1", r));
  server = await startServer(8981, { SPOTIFY_TEST_URL: "http://127.0.0.1:8982" }, (site) => {
    rmSync(path.join(site, "music"), { recursive: true });
    mkdirSync(path.join(site, "music"));
    writeFileSync(path.join(site, "music", "Alpha.mp3"), mp3(21, "Alpha", "Test Artist"));
    writeFileSync(path.join(site, "config.local.php"), `<?php $config = ['spotify_client_id' => ['value' => '${CLIENT}']];`);
  });
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(async () => { spotify.closeAllConnections(); spotify.close(); await server?.stop(); });

test("signing in needs an address Spotify accepts", async () => {
  for (const uri of ["http://music.example/spotify.php", "http://localhost:80/spotify.php", "https://music.example/other.php", "https://a@b/spotify.php", "https://x/spotify.php?a", "javascript:spotify.php", ""]) {
    assert.equal((await anna.api("spotifyConnect", { redirect_uri: uri })).status, "error", uri);
  }
  assert.equal((await anna.api("spotifyConnect", { redirect_uri: "http://127.0.0.1:8080/spotify.php" })).status, "success");
  const q = await start();
  assert.deepEqual([q.get("client_id"), q.get("redirect_uri"), q.get("code_challenge_method"), q.get("response_type")], [CLIENT, REDIRECT, "S256", "code"]);
  assert.equal((await new Client(server.url).readToken(), await fetch(server.url + "api.php?action=spotifyStatus")).status, 401);
});

test("a wrong, reused or someone else's state is refused", async () => {
  const q = await start();
  assert.equal(await back(anna, { code: "good", state: "wrong" }), "index.php?spotify=failed");
  assert.equal(await back(anna, { code: "good", state: q.get("state") }), "index.php?spotify=failed"); // used up
  const q2 = await start();
  assert.equal(await back(bob, { code: "good", state: q2.get("state") }), "index.php?spotify=failed");
  assert.equal(await back(anna, { error: "access_denied", state: q2.get("state") }), "index.php?spotify=denied");
  assert.equal(await back(anna, { code: "bad", state: (await start()).get("state") }), "index.php?spotify=failed");
  assert.equal(row(), undefined);
});

test("connecting, and the tokens stay on the server", async () => {
  assert.equal(await connect(), "index.php?spotify=connected");
  const text = await anna.request("api.php?action=spotifyStatus");
  const { data } = JSON.parse(text);
  assert.deepEqual([data.configured, data.connected, data.name], [true, true, "Test <Person>"]);
  assert.ok(Math.abs(data.until - Date.now() / 1000 - 180 * 86400) < 60);
  assert.ok(!/access-|refresh-/.test(text));
  assert.equal(JSON.parse(await bob.request("api.php?action=spotifyStatus")).data.connected, false);
  assert.equal((await bob.api("spotifyPlaylists")).data.reconnect, true);
});

test("a playlist is read page by page and matched", async () => {
  const lists = await anna.api("spotifyPlaylists");
  assert.deepEqual(lists.data, { playlists: [{ id: pid("a"), name: "Long", owner: "Me", count: 230 }], next: null });
  let offset = 0, songs = [], pages = 0;
  while (offset !== null) {
    const { data } = await anna.api("spotifyPage", { link: link("a"), offset });
    songs = songs.concat(data.songs);
    offset = data.next;
    if (!pages++) assert.deepEqual([data.name, data.total], ["Long", 230]);
  }
  assert.deepEqual([pages, songs.length], [3, 228]); // without the empty row and the podcast
  assert.deepEqual([songs[0].status, songs[0].candidates[0].song, songs[0].seconds], ["sure", "Alpha.mp3", 21]);
  assert.equal(songs[1].title, "Song 3");
  assert.match(songs[2].id, /^local-[a-f0-9]{16}$/);
  const one = await anna.api("spotifyPage", { link: "spotify:track:" + pid("t") });
  assert.deepEqual([one.data.type, one.data.name, one.data.songs.length], ["track", "Song 7", 1]);
});

test("only links to Spotify playlists and songs", async () => {
  const seen = fake.log.length;
  for (const bad of ["http://127.0.0.1:8982/playlist/" + pid("a"), "https://open.spotify.com.evil.example/playlist/" + pid("a"), "https://evil.example/open.spotify.com/playlist/" + pid("a"),
    "https://open.spotify.com/album/" + pid("a"), "https://open.spotify.com/playlist/../me", "spotify:playlist:abc", ""]) {
    assert.match((await anna.api("spotifyPage", { link: bad })).response, /isn't a link/, bad);
  }
  assert.equal(fake.log.length, seen);
  assert.equal((await anna.api("spotifyPage", { link: "https://open.spotify.com/intl-de/playlist/" + pid("a") })).status, "success");
  for (const gone of ["f", "z"]) assert.match((await anna.api("spotifyPage", { link: link(gone) })).response, /playlist of your own/);
});

test("expired and refused tokens are refreshed, and a new refresh token replaces the old", async () => {
  server.sql("UPDATE spotify_accounts SET expires = 1 RETURNING 1");
  assert.equal((await anna.api("spotifyPlaylists")).status, "success");
  assert.deepEqual([row().access_token, row().refresh_token], [fake.access, fake.refresh]);
  fake.access = "revoked"; // refused before it expires
  fake.rotate = false;
  const kept = row().refresh_token;
  assert.equal((await anna.api("spotifyPlaylists")).status, "success");
  assert.equal(row().refresh_token, kept);
  fake.rotate = true;
});

test("trouble at Spotify keeps the sign-in, an ended one is forgotten", async () => {
  for (const answer of [[503, {}], [429, {}, { "retry-after": "5" }], [400, { error: "invalid_client" }]]) {
    server.sql("UPDATE spotify_accounts SET expires = 1 RETURNING 1");
    fake.next = [answer];
    const res = await anna.api("spotifyPlaylists");
    assert.deepEqual([res.status, res.data.reconnect], ["error", undefined]);
    assert.ok(row());
  }
  server.sql("UPDATE spotify_accounts SET refresh_token = 'old' RETURNING 1");
  assert.equal((await anna.api("spotifyPlaylists")).data.reconnect, true);
  assert.equal(row(), undefined);
  assert.equal(await connect(), "index.php?spotify=connected");
});

test("rate limits: a short one is waited out, a long one and the quota are reported", async () => {
  fake.next = [[429, { error: { status: 429 } }, { "retry-after": "1" }]];
  assert.equal((await anna.api("spotifyPlaylists")).status, "success");
  fake.next = [[429, {}, { "retry-after": "600" }]];
  assert.match((await anna.api("spotifyPlaylists")).response, /10 minutes/);
  const seen = fake.log.length;
  fake.next = [[429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } }, { "retry-after": "1" }]];
  assert.match((await anna.api("spotifyPlaylists")).response, /quota/);
  assert.equal(fake.log.length, seen + 1);
});

test("POST with a token only, and disconnecting", async () => {
  assert.match(await anna.request("api.php?action=spotifyPlaylists"), /Invalid request method/);
  assert.equal((await anna.api("spotifyDisconnect", { csrf_token: "x" })).status, "error");
  assert.equal((await anna.api("spotifyDisconnect")).status, "success");
  assert.equal(row(), undefined);
});

test("a database from before is upgraded, and deleting a user deletes the sign-in", async () => {
  server.sql("DROP TABLE spotify_accounts");
  server.sql("PRAGMA user_version = 4");
  assert.equal(await connect(), "index.php?spotify=connected");
  assert.equal(server.sql("PRAGMA user_version")[0].user_version, 5);
  const uid = server.sql("SELECT id FROM users WHERE username = 'bob'")[0].id;
  server.sql(`INSERT INTO spotify_accounts VALUES(${uid}, 'r', 'a', 1, 1, '') RETURNING 1`);
  await anna.api("usersDelete", { id: uid });
  assert.equal(server.sql("SELECT * FROM spotify_accounts").length, 1);
});
