// The menus of songs and artists in the profile dialog (playlists.js).
// Run: node --test "tests/*.test.mjs"
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../playlists.js", import.meta.url), "utf8");
const from = source.indexOf("  function songMenuItems("), to = source.indexOf("  function rowMenu(");
assert.ok(from >= 0 && to > from);

/** songMenuItems() and the artist menu, with songs [id, artist cell] and what they did in w.done. */
function page(songs, over = {}) {
  const rows = songs.map(([id, artist]) => ({ id, artist, _song: id + ".mp3" }));
  const w = {
    done: [], library: rows, view: { type: "playlist", id: "p1" }, cache: { p1: { id: "p1", songs: rows.map((r) => r._song) } },
    favorites: new Set(), FAVORITES: "favorites", canEditList: () => true, songTable: { isSorted: () => false },
    getSongByIndex: (id) => rows.find((r) => r.id === id) || null, songOf: (id) => id + ".mp3", songTitle: (id) => id,
    addToPlaylistItems: (list) => list,
    playSong: (id) => w.done.push("play " + id),
    queueSong: (ids, o = {}) => w.done.push((o.next ? "next " : "queue ") + ids),
    songInfoPanel: { openFor: (s) => w.done.push("info " + s) }, songEditor: { open: (s) => w.done.push("edit " + s) },
    playlistsUI: { searchLibrary: (q) => w.done.push("search " + q) },
    DOMParser: class { parseFromString(html) { return { body: { textContent: html.replace(/&#0?39;/g, "'").replace(/&amp;/g, "&") } }; } },
    ...over,
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(source.slice(from, to), w, { filename: "playlists.js" });
  return w;
}
const labels = (items) => items.map((i) => i.label || i.header).filter(Boolean);
const run = (items, label) => items.find((i) => i.label === label).run();

test("an artist's songs match the whole field, not part of it", () => {
  const w = page([["1", "Anna"], ["2", " ANNA "], ["3", "Anna &amp; Bob"], ["4", "Annabel"], ["5", ""], ["6", "Guns N&#039; Roses"]]);
  assert.deepEqual([...w.songsByArtist("anna ")], ["1", "2"]);
  assert.deepEqual([...w.songsByArtist("Anna & Bob")], ["3"]);
  assert.deepEqual([...w.songsByArtist("guns n' roses")], ["6"]);
  assert.deepEqual([...w.songsByArtist("")], []);
  assert.equal(w.artistMenuItems("Nobody"), null);
});

test("the artist menu plays, queues and adds all the songs", () => {
  const w = page([["1", "A"], ["2", "B"], ["3", "A"]]);
  const items = w.artistMenuItems("A");
  assert.deepEqual([...labels(items)], ["Show songs", "Play all", "Play next", "Add to queue", "Add to playlist"]);
  for (const label of ["Play all", "Play next", "Add to queue", "Show songs"]) run(items, label);
  assert.deepEqual(w.done, ["play 1", "next 3", "next 1,3", "queue 1,3", "search A"]);
  assert.deepEqual([...items.at(-1).submenu()], ["1.mp3", "3.mp3"]);
});

test("no playback in a session you don't control, no edits in demo mode", () => {
  const w = page([["1", "A"]], { sessionSync: { blocks: () => true }, demoMode: true });
  assert.deepEqual([...labels(w.artistMenuItems("A"))], ["Show songs"]);
  assert.ok(!labels(w.songMenuItems("1")).some((l) => /^Play|queue|playlist/i.test(l)));
});

test("outside the view there is no This playlist, and what opens on the page leaves first", () => {
  const w = page([["1", "A"], ["2", "A"]]);
  assert.ok(labels(w.songMenuItems("1")).includes("This playlist"));
  const leave = (then) => { w.done.push("leave"); then(); };
  const items = w.songMenuItems("1", { view: false, leave });
  assert.ok(!labels(items).includes("This playlist"));
  run(items, "Song info");
  run(items, "Edit info");
  run(w.artistMenuItems("A", { leave }), "Show songs");
  assert.deepEqual(w.done, ["leave", "info 1.mp3", "leave", "edit 1.mp3", "leave", "search A"]);
});
