// The server side of "one player per account" (playersync.php).
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { startServer, Client } from "./server.mjs";

const A = "a".repeat(16), B = "b".repeat(16), C = "c".repeat(16);
const SONG = "Divergence.mp3", OTHER = "Serpantine.mp3";
let server, anna, bob;

before(async () => {
  server = await startServer(8971);
  await new Client(server.url).readToken(); // creates the database and the admin
  anna = await new Client(server.url).login("anna", "test-anna");
  const made = await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  assert.equal(made.status, "success", made.response);
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());
beforeEach(() => ["player_state", "player_devices", "player_commands"].forEach((t) => server.sql(`DELETE FROM ${t}`)));

const state = (more = {}) => JSON.stringify({ song: SONG, position: 10, playing: true, duration: 300, volume: 0.5, ...more });
const sync = (device, more = {}, who = anna) => who.api("playerSync", { device, name: "Dev " + device[0], kind: "computer", ...more });
const age = (device, ms) => server.sql(`UPDATE player_devices SET last_seen_ms = last_seen_ms - ${ms} WHERE device_id = '${device}'`);

test("the first device to play becomes the active one, others see its state", async () => {
  const a = await sync(A, { state: state(), claim: 1 });
  assert.equal(a.status, "success");
  assert.equal(a.data.active, A);
  const b = await sync(B);
  assert.equal(b.data.active, A);
  assert.equal(b.data.state.song, SONG);
  assert.equal(b.data.state.volume, 0.5);
  assert.deepEqual(b.data.devices.map((d) => d.name), ["Dev a", "Dev b"]);
  assert.equal((await sync(B, { version: b.data.version })).data.state, null, "known state isn't sent again");
});

test("only the active device writes; another can't claim while it is there", async () => {
  await sync(A, { state: state(), claim: 1 });
  const b = await sync(B, { state: state({ song: OTHER }), claim: 1 });
  assert.equal(b.status, "conflict");
  assert.equal(b.data.active, A);
  assert.equal(b.data.state.song, SONG);
});

test("a device that is gone can be taken over, but not without a claim", async () => {
  await sync(A, { state: state(), claim: 1 });
  age(A, 60000);
  assert.equal((await sync(B, { state: state() })).status, "conflict");
  assert.equal((await sync(B, { state: state({ song: OTHER }), claim: 1 })).data.active, B);
});

test("of many claims at once exactly one wins", async () => {
  const ids = [..."0123456789"].map((n) => n.repeat(16));
  const all = await Promise.all(ids.map((id) => sync(id, { state: state(), claim: 1 })));
  assert.equal(all.filter((r) => r.status === "success").length, 1);
});

test("commands reach the active device until it acknowledges them", async () => {
  await sync(A, { state: state(), claim: 1 });
  await sync(B);
  const id = (await anna.api("playerCommand", { device: B, command: JSON.stringify({ do: "pause" }) })).data.sent;
  const b = await sync(B);
  assert.deepEqual(b.data.commands, [], "only for the active device");
  assert.deepEqual(b.data.pending, [id]);
  assert.deepEqual((await sync(A)).data.commands, [{ id, do: "pause" }]);
  const a = await sync(A, { ack: id, state: state({ playing: false }) });
  assert.deepEqual(a.data.commands, []);
  assert.deepEqual(a.data.pending, []);
});

test("an old command isn't run, but shows as unanswered", async () => {
  await sync(A, { state: state(), claim: 1 });
  const id = (await anna.api("playerCommand", { device: B, command: '{"do":"pause"}' })).data.sent;
  server.sql("UPDATE player_commands SET created_ms = created_ms - 20000");
  const a = await sync(A);
  assert.deepEqual(a.data.commands, []);
  assert.deepEqual(a.data.pending, [id]);
});

test("a transfer waits for the old device and takes its last position", async () => {
  await sync(A, { state: state(), claim: 1 });
  await sync(B);
  await anna.api("playerCommand", { device: B, command: '{"do":"pause"}' });
  const t = await anna.api("playerTransfer", { device: B, target: B });
  assert.equal(t.data.active, B);
  assert.equal(t.data.state.waiting_for, A);
  assert.ok(t.data.state.position >= 10 && t.data.state.position < 12);
  assert.deepEqual(t.data.commands, [], "commands for the old device are dropped");
  assert.equal((await sync(A, { state: state() })).status, "conflict");
  await sync(A, { released: 42.5 });
  const b = await sync(B);
  assert.equal(b.data.state.waiting_for, undefined);
  assert.equal(b.data.state.position, 42.5);
  assert.equal(b.data.state.playing, true);
  await sync(A, { released: 99 });
  assert.equal((await sync(B)).data.state.position, 42.5, "a second answer changes nothing");
});

test("one device can move playback to another, if that one is there", async () => {
  await sync(A, { state: state(), claim: 1 });
  await sync(B);
  await sync(C);
  assert.equal((await anna.api("playerTransfer", { device: C, target: B })).data.active, B);
  age(A, 60000);
  const gone = await anna.api("playerTransfer", { device: C, target: A });
  assert.equal(gone.status, "error");
  assert.equal(gone.data.active, B);
});

test("closing the page pauses, unless it casts", async () => {
  await sync(A, { state: state(), claim: 1 });
  await anna.api("playerBye", { device: A, position: 77 });
  let b = await sync(B);
  assert.equal(b.data.state.playing, false);
  assert.equal(b.data.state.position, 77);
  await sync(B, { state: state(), claim: 1, cast: "Kitchen" });
  await anna.api("playerBye", { device: B });
  const a = await sync(A);
  assert.equal(a.data.state.playing, true);
  const dev = a.data.devices.find((d) => d.id === B);
  assert.equal(dev.cast, "Kitchen");
  assert.equal(dev.alive, false);
});

// As if the device last reported and was last heard from this long ago
const vanish = (device, reported, seen) => {
  server.sql(`UPDATE player_state SET updated_ms = updated_ms - ${reported}`);
  age(device, seen);
};
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 3, `${value} is not about ${expected}`);

test("the position stops when the playing device vanishes", async () => {
  await sync(A, { state: state(), claim: 1 });
  vanish(A, 3600000, 3480000); // heard from for two minutes after the report
  const b = await sync(B);
  near((b.data.lost_ms - b.data.updated_ms) / 1000, 120);
  const t = await anna.api("playerTransfer", { device: B, target: B });
  near(t.data.state.position, 130);
  assert.equal(t.data.lost_ms, null);
});

test("a vanished device that comes back goes on from where it was", async () => {
  await sync(A, { state: state(), claim: 1 });
  vanish(A, 3600000, 3480000);
  const a = await sync(A);
  near(a.data.state.position, 130);
  near((a.data.server_ms - a.data.updated_ms) / 1000, 0);
  assert.equal(a.data.lost_ms, null);
});

test("a speaker plays on without its page, for a while", async () => {
  await sync(A, { state: state(), claim: 1, cast: "Kitchen" });
  vanish(A, 120000, 120000);
  assert.equal((await sync(B)).data.lost_ms, null);
  vanish(A, 3600000, 3600000);
  assert.notEqual((await sync(B)).data.lost_ms, null);
});

test("accounts don't see or reach each other", async () => {
  await sync(A, { state: state(), claim: 1 });
  const b = await sync(B, {}, bob);
  assert.equal(b.data.active, "");
  assert.equal(b.data.devices.length, 1);
  assert.equal((await bob.api("playerCommand", { device: B, command: '{"do":"pause"}' })).status, "error");
  assert.equal((await bob.api("playerTransfer", { device: B, target: A })).status, "error");
  assert.deepEqual((await sync(A)).data.commands, []);
});

test("bad input is refused or cleaned", async () => {
  assert.equal((await sync("nope")).status, "error");
  assert.equal((await sync(A, { state: "x", claim: 1 })).status, "error");
  const a = await sync(A, { claim: 1, state: state({
    song: "../../etc/passwd", volume: 9, upcoming: [SONG, "missing.mp3"], context: { type: "x", sort: "name;drop" },
  }) });
  assert.equal(a.data.state.song, null);
  assert.equal(a.data.state.playing, false);
  assert.equal(a.data.state.volume, 1);
  assert.deepEqual(a.data.state.upcoming, [SONG]);
  assert.deepEqual(a.data.state.context, { type: "library", id: null, sort: null });
  assert.equal((await new Client(server.url).api("playerSync", { device: A })).status, "error");
});

for (const from of [1, 2]) {
  test(`a database of version ${from} is upgraded`, async () => {
    ["player_state", "player_devices", "player_commands", "spotify_accounts"].forEach((t) => server.sql(`DROP TABLE ${t}`));
    if (from < 2) {
      server.sql("DROP TABLE plays");
      server.sql("ALTER TABLE users DROP COLUMN track_history");
    }
    ["avatar", "avatar_crop"].forEach((c) => server.sql(`ALTER TABLE users DROP COLUMN ${c}`));
    server.sql(`PRAGMA user_version = ${from}`);
    assert.equal((await sync(A, { state: state(), claim: 1 })).status, "success");
    assert.equal(server.sql("PRAGMA user_version")[0].user_version, 5);
    assert.equal(server.sql("SELECT COUNT(*) n FROM plays")[0].n, 0);
    assert.equal(server.sql("SELECT COUNT(*) n FROM users WHERE track_history = 0")[0].n, 2);
  });
}
