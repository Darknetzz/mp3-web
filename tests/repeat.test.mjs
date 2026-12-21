// Repeat modes, shuffle and what plays next (js.php).
// Run: node --test "tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../js.php", import.meta.url), "utf8");
/** The part of js.php from one text to another (no PHP in between). */
function part(from, to) {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return source.slice(start, end);
}
const script = part("  function advanceOnEnd()", "  // A damaged spot in a file") +
  part("  function playSong(", "  /* ─────────────────────────── FUNCTION: pauseSong") +
  part("  function randomSong(", "  /* ─────────────────────────── FUNCTION: stopSong") +
  part("  function popValid(", "  function prevSong()") +
  part("  function nextSong()", "  /* ───────────────────────── FUNCTION: queueChanged") +
  part("  var REPEAT_MODES", "  /* ───────────────────────── FUNCTION: toggleAutoplay") +
  part("  function toggleShuffle()", "  /* ───────────────────────── FUNCTION: seekBy");

function player(songs) {
  const $ = () => new Proxy({}, { get: (_, k, self) => (k === "length" ? 0 : () => self) });
  const audio = {};
  const w = {
    $, console: { log() {} }, audio, stopped: false,
    repeatMode: "off", shuffle: false, autoplayNext: true, queue: [], playHistory: [], forwardHistory: [], HISTORY_MAX: 200,
    playContext: { type: "library", id: null }, currentIndex: undefined, songName: null, selectedId: null, activeClass: "",
    contextOrder: () => songs, getSongByIndex: (id) => (/^[a-z]$/.test(id) ? { _song: id } : null), getSongNameByIndex: (id) => id,
    sessionBlocked: () => false, forwarded: () => false, player: { audio: () => audio, load() {} },
    setPlayingUI: (p) => { w.stopped = !p; }, lucideIcon: () => "",
  };
  for (const f of ["updateTitle", "updateMediaMetadata", "scrollToActiveSong", "queueChanged", "sessionChanged", "saveState", "showToast", "selectSong"]) w[f] = () => {};
  w.window = w;
  vm.createContext(w);
  vm.runInContext(script, w, { filename: "js.php" });
  /** Let songs end until it stops, or `max` have started. */
  w.playThrough = (max = 50) => {
    const played = [];
    w.stopped = false;
    while (played.length < max) {
      w.advanceOnEnd();
      if (w.stopped) break;
      played.push(w.currentIndex);
    }
    return played.join("");
  };
  return w;
}

test("the button goes through off, playlist and song", () => {
  const p = player(["a"]);
  const modes = [1, 2, 3].map(() => { p.cycleRepeat(); return p.repeatMode + ":" + p.audio.loop; });
  assert.deepEqual(modes, ["playlist:false", "song:true", "off:false"]);
});

test("states saved before there were three modes", () => {
  const p = player(["a"]);
  assert.deepEqual([{ loop: true }, { loop: false }, { repeat: "playlist" }, { repeat: "x" }].map(p.repeatOf), ["song", "off", "playlist", "off"]);
});

test("off stops after the last song, and Next still starts over", () => {
  const p = player(["a", "b", "c"]);
  p.playSong("a");
  assert.equal(p.upcomingSongs().join(""), "bc");
  assert.equal(p.playThrough(), "bc");
  p.nextSong();
  assert.equal(p.currentIndex, "a");
});

test("playlist starts over, song stays", () => {
  const p = player(["a", "b", "c"]);
  p.playSong("b");
  p.setRepeat("playlist");
  assert.equal(p.upcomingSongs(5).join(""), "cabca");
  assert.equal(p.playThrough(5), "cabca");
  p.setRepeat("song");
  assert.equal(p.upcomingSongs(3).join(""), "aaa");
  assert.equal(p.playThrough(3), "aaa");
  p.nextSong();
  assert.equal(p.currentIndex, "b");
});

test("the playlist goes on where it was after queued songs", () => {
  const p = player(["a", "b", "c", "d"]);
  p.playSong("a");
  p.queue = ["d", "x"]; // the playlist's last song, and one from elsewhere
  assert.equal(p.upcomingSongs().join(""), "dxbcd");
  assert.equal(p.playThrough(), "dxbcd");
});

test("shuffle plays every song once, then stops or starts over", () => {
  const songs = [..."abcdefghijklmnopqrstuvwxyz"];
  const sorted = (s) => [...s].sort().join("");
  const p = player(songs);
  p.playSong("e");
  p.toggleShuffle();
  const ahead = p.upcomingSongs().join("");
  const played = p.playThrough();
  assert.ok(played.startsWith(ahead), "in the order announced");
  assert.equal(sorted("e" + played), songs.join(""));

  p.setRepeat("playlist");
  const again = p.playThrough(26);
  assert.equal(sorted(again), songs.join(""));
  assert.notEqual(again[0], played.at(-1));
});

test("a device that takes over a shuffled playlist plays only what is left", () => {
  const p = player(["a", "b", "c", "d"]);
  p.currentIndex = "b";
  p.songName = "b";
  p.shuffle = true;
  p.followShuffle("b", ["d"]);
  assert.equal(p.playThrough(), "d");
});
