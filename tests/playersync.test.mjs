// playersync.js on two devices of one account, against the real server. The
// player (js.php) and the speaker (cast.js) are stand-ins.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { startServer, Client } from "./server.mjs";

const SONGS = ["Divergence.mp3", "Serpantine.mp3"];
const script = readFileSync(new URL("../playersync.js", import.meta.url), "utf8");
let server, next = 0;
before(async () => {
  server = await startServer(8972);
  await new Client(server.url).readToken();
});
after(() => server?.stop());

/** A new account, so that tests can run side by side. */
async function account() {
  const name = "user" + next++;
  const admin = await new Client(server.url).login("anna", "test-anna");
  const made = await admin.api("usersCreate", { username: name, password: "test-" + name, role: "user" });
  assert.equal(made.status, "success", made.response);
  return Object.assign(() => new Client(server.url).login(name, "test-" + name), { user: name });
}

const pages = [];
after(() => pages.forEach((p) => p.close()));

async function open(signIn, { storage = {}, local = {}, locks, desktop } = {}) {
  const client = await signIn();
  const first = await client.api("playerSync", { device: "f".repeat(16) }); // like js.php's playerShare
  server.sql("DELETE FROM player_devices WHERE device_id = '" + "f".repeat(16) + "'");
  const log = [], timers = new Set();
  const chain = new Proxy(function () {}, { get: (_, k) => (k === "length" ? 0 : () => chain), apply: () => chain });
  const controls = { "#volumeSlider": { value: 0.5 } };
  const $ = (arg) => {
    if (typeof arg === "function") { arg(); return chain; }
    if (arg !== "#volumeSlider") return chain;
    const el = { val: (v) => (v === undefined ? controls[arg].value : ((controls[arg].value = v), el)), trigger: () => el };
    return el;
  };
  $.extend = Object.assign;
  const store = (data) => ({ getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); } });
  const w = {
    $, console, URLSearchParams, AbortSignal, Uint8Array, crypto, Promise, Date, log, controls,
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); timers.add(t); return t; }, clearTimeout,
    localStorage: store(local), mp3webDesktop: desktop && {}, sessionStorage: store(storage),
    navigator: { userAgent: "Windows Chrome/1", locks, sendBeacon: () => true },
    document: { hidden: false, addEventListener() {} }, addEventListener() {},
    fetch: async (url, { body }) => {
      const { action, ...data } = Object.fromEntries(body);
      delete data.csrf_token;
      const res = await client.api(action, data);
      return { json: async () => res };
    },
    apiURL: "api.php", csrfToken: "", sessionCode: null, rememberPosition: true, playerShare: first.data,
    songName: null, currentIndex: undefined, playing: false, repeatMode: "off", shuffle: false, autoplayNext: true,
    queue: [], playContext: { type: "library", id: null }, shufflePlan: {}, UPCOMING_MAX: 20, duration: 0,
    findIndexByFilename: (n) => (SONGS.includes(n) ? String(SONGS.indexOf(n)) : null),
    getSongNameByIndex: (i) => SONGS[+i],
    songTable: { librarySortKey: () => "name:asc" }, songsAhead: () => [], skipShuffleTo() {}, followShuffle() {},
    showToast: (t) => log.push(t), updateVolumeIcon() {}, updateAutoplayBtn() {}, updateTime() {},
    updateMediaMetadata() {}, queueChanged() {}, playlistsUI: {},
    setPlayingUI: (p) => { w.playing = p; },
    showSong: (n) => { w.songName = n; w.currentIndex = n ? String(SONGS.indexOf(n)) : undefined; },
  };
  w.window = w;
  const audio = { at: 0, since: 0, paused: true, time: () => audio.at + (audio.paused ? 0 : (Date.now() - audio.since) / 1000) };
  audio.pause = () => { audio.at = audio.time(); audio.paused = true; };
  audio.play = (at = audio.time()) => { Object.assign(audio, { at, since: Date.now(), paused: false }); };
  const speaker = { mirror: false, getTime: audio.time, getDuration: () => 200 };
  w.player = {
    remote: null, audio: () => audio, localVolume: () => 0.5,
    isRemote: () => w.player.remote !== null,
    getTime: () => (w.player.remote ?? { getTime: audio.time }).getTime(),
    getDuration: () => (w.player.remote ? w.player.remote.getDuration() : 200),
    seek: (t) => (w.player.remote ? w.player.remote.seek(t) : Object.assign(audio, { at: t, since: Date.now() })),
    load: (n, { startTime = 0, autoplay }) => {
      if (w.player.remote?.mirror) return;
      audio.at = startTime; audio.paused = true; w.playing = !!autoplay;
      if (autoplay) audio.play(startTime);
    },
  };
  const sync = () => w.playerSync;
  Object.assign(w, {
    playSong: (i, { startTime = 0 } = {}) => {
      if (sync().forward({ do: "play", song: SONGS[+i], position: startTime })) return;
      w.showSong(SONGS[+i]);
      w.player.load(SONGS[+i], { startTime, autoplay: true });
      sync().changed({ playing: true });
    },
    pauseSong: () => { if (sync().forward({ do: "pause" })) return; audio.pause(); w.playing = false; sync().changed({ playing: false }); },
    repeatOf: (state) => state.repeat ?? "off", showRepeat() {},
    setRepeat: (mode) => { if (mode !== w.repeatMode) { w.repeatMode = mode; sync().changed(); } },
    // cast.js: a session starts, and another device takes over
    cast: (name) => { if (w.player.remote?.mirror) audio.play(w.player.getTime()); w.player.remote = speaker; w.playing = true; sync().castChanged(name, true); },
    castRelease: (name) => { if (w.player.remote === speaker) { log.push("released to " + name); w.player.remote = null; audio.pause(); w.playing = false; } },
  });
  vm.createContext(w);
  vm.runInContext(script, w, { filename: "playersync.js" });
  const page = {
    w, audio, log, storage, user: signIn.user,
    get remote() { return !!w.player.remote?.mirror; },
    close() { timers.forEach(clearTimeout); w.setTimeout = () => 0; },
  };
  w.playerSync.restore();
  pages.push(page);
  return page;
}
async function until(what, check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail("never happened: " + what);
}

// Side by side: they mostly wait for the devices to ask the server.
describe("devices of one account", { concurrency: true }, () => {

test("the desktop app has its own name, and stays the same device after a restart", async () => {
  const signIn = await account(), local = {};
  const devices = () => server.sql(`SELECT device_id, d.name, kind FROM player_devices d JOIN users u ON u.id = d.user_id WHERE u.username = '${signIn.user}'`);
  const a = await open(signIn, { local, desktop: true });
  await until("it is known", () => devices().length === 1);
  const [first] = devices();
  assert.equal(first.name, "Desktop app on Windows");
  assert.equal(first.kind, "computer");
  a.close();
  const b = await open(signIn, { local, desktop: true });
  b.w.playSong(0);
  await until("it is playing", () => !b.audio.paused);
  assert.deepEqual(devices().map((d) => d.device_id), [first.device_id]);
});

test("a second device follows, controls and takes over", async () => {
  const signIn = await account();
  const a = await open(signIn), b = await open(signIn);
  a.w.playSong(0, { startTime: 30 });
  await until("b follows", () => b.remote && b.w.playing);
  assert.equal(b.w.songName, SONGS[0]);
  assert.ok(Math.abs(b.w.player.getTime() - a.w.player.getTime()) < 1);
  assert.equal(b.audio.paused, true);

  b.w.player.seek(90);
  await until("a seeks", () => a.audio.time() >= 90);
  b.w.queue = ["1"];
  b.w.setRepeat("playlist");
  await until("a has the queue and repeat", () => a.w.repeatMode === "playlist" && a.w.queue[0] === "1");
  b.w.pauseSong();
  await until("a pauses", () => a.audio.paused);
  b.w.playSong(1);
  await until("a plays the other song", () => a.w.songName === SONGS[1] && !a.audio.paused);

  const c = await open(signIn);
  assert.equal(c.remote, true, "a remote from the start");
  c.close();
});

test("casting from a remote takes over, and the old device goes quiet", async () => {
  const signIn = await account();
  const a = await open(signIn), b = await open(signIn);
  a.w.playSong(0, { startTime: 50 });
  await until("b follows", () => b.remote && b.w.playing);
  b.w.cast("Kitchen");
  await until("a is the remote", () => a.remote && a.w.playing);
  assert.equal(a.audio.paused, true);
  assert.equal(b.remote, false);
  assert.ok(b.w.player.getTime() >= 50);

  a.w.cast("Kitchen"); // from the other device, on the same speaker
  await until("b lets go of the speaker", () => b.remote);
  assert.ok(b.log.includes("released to Kitchen"), b.log.join());
  assert.equal(b.audio.paused, true);
});

test("picking this device while it casts stops the speaker", async () => {
  const signIn = await account();
  const a = await open(signIn);
  let stopped = 0;
  a.w.castStop = () => { stopped++; a.w.player.remote = null; a.w.playerSync.castChanged("", false); };
  const mine = () => a.w.playerSync.menuItems({ label: "Casting" }).find((i) => /this device/.test(i.label ?? ""));
  a.w.playSong(0);
  const active = () => a.w.playerSync.menuItems(null).some((i) => i.icon === "circle-check");
  await until("a is active", active);
  mine().run();
  assert.equal(stopped, 0, "it plays here already");

  a.w.cast("Kitchen");
  assert.equal(mine().icon, "monitor", "the speaker has the check mark");
  mine().run();
  assert.equal(stopped, 1);
  assert.equal(mine().icon, "circle-check");
});

test("a page opened after the playing device vanished starts where it was", async () => {
  const signIn = await account();
  const a = await open(signIn);
  a.w.playSong(0, { startTime: 20 });
  const user = `(SELECT id FROM users WHERE username = '${a.user}')`;
  await until("a is active", () => server.sql(`SELECT * FROM player_state WHERE user_id = ${user}`).length);
  a.close();
  await new Promise((r) => setTimeout(r, 300)); // a request still on its way
  server.sql(`UPDATE player_state SET updated_ms = updated_ms - 3600000 WHERE user_id = ${user}`);
  server.sql(`UPDATE player_devices SET last_seen_ms = last_seen_ms - 3570000 WHERE user_id = ${user}`);
  const b = await open(signIn);
  assert.equal(b.remote, false);
  assert.equal(b.w.songName, SONGS[0]);
  assert.ok(Math.abs(b.w.player.getTime() - 50) < 3, "at " + b.w.player.getTime());
});

test("playing separately leaves the other device alone", async () => {
  const signIn = await account();
  const a = await open(signIn), b = await open(signIn);
  a.w.playSong(0);
  await until("b follows", () => b.remote);
  b.w.playerSync.suspend();
  assert.equal(b.remote, false);
  b.w.playSong(1);
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(a.w.songName, SONGS[0]);
  assert.equal(a.audio.paused, false);
  assert.equal(b.w.songName, SONGS[1]);
  assert.equal(b.audio.paused, false);
});

test("a duplicated tab gets an id of its own", async () => {
  const signIn = await account();
  const held = new Set();
  const locks = {
    async request(name, opts, fn) {
      if (typeof opts === "function") { fn = opts; opts = {}; }
      if (held.has(name)) return fn(null);
      held.add(name);
      return fn({ name });
    },
  };
  const a = await open(signIn, { locks });
  a.w.playSong(0);
  const b = await open(signIn, { locks, storage: { ...a.storage } });
  assert.notEqual(b.storage.deviceId, a.storage.deviceId);
  await until("the copy is a remote", () => b.remote);
  assert.equal(a.remote, false);
});

});
