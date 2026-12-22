// Finding songs from elsewhere in the library (songmatch.php).
// Run: node --test "tests/*.test.mjs" (needs php and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer } from "./server.mjs";

let server;

/** An MP3 of a given length: ID3v2.3 tags and silent 32 kbps frames. */
function mp3(seconds, { title, artist } = {}) {
  const text = (id, s) => {
    const body = Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, "utf16le")]);
    const head = Buffer.alloc(10);
    head.write(id, "latin1");
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const tags = Buffer.concat([...(title ? [text("TIT2", title)] : []), ...(artist ? [text("TPE1", artist)] : [])]);
  const n = tags.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
  const frame = Buffer.alloc(104);
  frame.set([0xff, 0xfb, 0x10, 0x00]);
  return Buffer.concat([n ? head : Buffer.alloc(0), tags, ...Array(Math.round(seconds * 44100 / 1152)).fill(frame)]);
}

// File name => [seconds, tags]
const SONGS = {
  "tagged.mp3": [30, { title: "Paper Boats", artist: "The Lanterns" }],
  "guest.mp3": [30, { title: "Low Tide (feat. Mira Sol)", artist: "Oda Vik, Mira Sol" }],
  "slash.mp3": [30, { title: "High Tide", artist: "Oda Vik/Mira Sol" }],
  "02_Kite_Club_-_Number_Nine.mp3": [30],
  "Kite Club - Glass (Official Video).mp3": [30],
  "7 Years Gone.mp3": [30],
  // Names that lost their letters
  "Bad_Weather__H__ylandet_-_S__ndags__pent.mp3": [30],
  "__rn_og___ra_-_Bl__b__r.mp3": [30],
  "Vik_-_F__r.mp3": [30, { title: "Får", artist: "Vik" }],
  "Vik_-_M__ne__Live_.mp3": [30, { title: "Måne", artist: "Vik" }],
  "clean.mp3": [30, { title: "Blåbærtur", artist: "Ørn" }],
  // Versions
  "ember.mp3": [30, { title: "Ember", artist: "Nova" }],
  "ember-remix.mp3": [31, { title: "Ember (Kolt Remix)", artist: "Nova" }],
  "Nova_-_Comet__Kolt_Remix_.mp3": [30],
  "Nova_-_Drift__Kolt_Remix_.mp3": [30, { title: "Drift", artist: "Nova" }],
  "live.mp3": [30, { title: "Harbour (Live at Dokka 2019)", artist: "Nova" }],
  "remaster.mp3": [30, { title: "Anchor - 2011 Remaster", artist: "Nova" }],
  "part2.mp3": [30, { title: "Voyage, Pt. 2", artist: "Nova" }],
  "long-live.mp3": [30, { title: "Live Forever", artist: "Nova" }],
  // Two lengths of one title
  "short.mp3": [20, { title: "Signal", artist: "Nova" }],
  "long.mp3": [40, { title: "Signal", artist: "Nova" }],
  "nearer.mp3": [30, { title: "Orbit", artist: "Nova" }],
  "further.mp3": [33, { title: "Orbit", artist: "Nova" }],
  // The same song several times
  "copy1.mp3": [30, { title: "Twice", artist: "Nova" }],
  "more/copy2.mp3": [30, { title: "Twice", artist: "Nova" }],
  "more/copy3.mp3": [31, { title: "Twice", artist: "Nova" }],
  "more/copy4.mp3": [30, { title: "Twice", artist: "Nova" }],
  // No artist
  "Lone Wolf.mp3": [30],
  "Semi-Detached.mp3": [30],
  "05 - Quiet Room.mp3": [30],
  "Hush - Live.mp3": [30],
  "cover.mp3": [30, { title: "Hello Again", artist: "Someone Else" }],
};

before(async () => {
  server = await startServer(8978);
  const music = path.join(server.site, "music");
  rmSync(music, { recursive: true, force: true });
  mkdirSync(path.join(music, "more"), { recursive: true });
  for (const [name, [seconds, tags]] of Object.entries(SONGS)) writeFileSync(path.join(music, name), mp3(seconds, tags));
});
after(() => server?.stop());

/** songMatch() for several songs in one request. */
function matchAll(songs) {
  const code = `require '_includes.php'; echo "\\n", json_encode(array_map(fn($s) => songMatch(...$s), json_decode($argv[1], true)));`;
  const out = execFileSync("php", ["-r", code, "--", JSON.stringify(songs)], {
    cwd: server.site, encoding: "utf8", env: { ...process.env, DATA_DIR: server.data }, stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(out.slice(out.lastIndexOf("\n") + 1));
}
/** Check [title, artists, seconds, status, best candidate]. */
function check(cases) {
  const found = matchAll(cases.map((c) => c.slice(0, 3)));
  cases.forEach(([title, artists, seconds, status, song], i) => {
    const r = found[i], what = `${title} / ${artists} / ${seconds}: ${JSON.stringify(r)}`;
    assert.equal(r.status, status, what);
    assert.equal(r.candidates[0]?.song, song, what);
    assert.equal(r.song, status === "sure" ? song : null, what);
  });
}

test("title and artist from the tags", () => check([
  ["Paper Boats", ["The Lanterns"], 30, "sure", "tagged.mp3"],
  ["paper boats!", ["Lanterns"], 32.6, "sure", "tagged.mp3"],
  ["Paper Boats", "The Lanterns feat. Mira Sol", 30, "sure", "tagged.mp3"],
  ["Paper Boats", ["The Lanterns"], 34, "uncertain", "tagged.mp3"],
  ["Paper Boats", ["The Lanterns"], null, "uncertain", "tagged.mp3"],
  ["Paper Boat", ["The Lanterns"], 30, "missing"],
  ["Low Tide", ["Oda Vik", "Mira Sol"], 30, "sure", "guest.mp3"],
  ["Low Tide (with Mira Sol)", ["Oda Vik"], 30, "sure", "guest.mp3"],
  ["High Tide", ["Mira Sol"], 30, "sure", "slash.mp3"],
  ["", ["Nova"], 30, "missing"],
]));

test("title and artist from the file name", () => check([
  ["Number Nine", ["Kite Club"], 30, "sure", "02_Kite_Club_-_Number_Nine.mp3"],
  ["Glass", ["Kite Club"], 30, "sure", "Kite Club - Glass (Official Video).mp3"],
  ["7 Years Gone", ["Kite Club"], 30, "uncertain", "7 Years Gone.mp3"],
]));

test("names that lost æ, ø and å", () => check([
  ["Søndagsåpent", ["Bad Weather", "Høylandet"], 30, "sure", "Bad_Weather__H__ylandet_-_S__ndags__pent.mp3"],
  ["Søndagsåpent", ["Høylandet"], 30, "sure", "Bad_Weather__H__ylandet_-_S__ndags__pent.mp3"],
  ["Søndagsåpent", ["Bad"], 30, "missing"],
  ["Søndagsåpent", ["Høylandet"], 50, "uncertain", "Bad_Weather__H__ylandet_-_S__ndags__pent.mp3"],
  ["Blåbær", ["Ørn og Øra"], 30, "sure", "__rn_og___ra_-_Bl__b__r.mp3"],
  // The tag has the letters, so the name's "F__r" isn't "Før"
  ["Får", ["Vik"], 30, "sure", "Vik_-_F__r.mp3"],
  ["Før", ["Vik"], 30, "missing"],
  // ... but the name still says it's live
  ["Måne", ["Vik"], 30, "uncertain", "Vik_-_M__ne__Live_.mp3"],
  ["Måne (Live)", ["Vik"], 30, "sure", "Vik_-_M__ne__Live_.mp3"],
  ["Bla\u030Abærtur", ["Ørn"], 30, "sure", "clean.mp3"], // letter + combining mark
]));

test("remix, live and remaster must agree", () => check([
  ["Ember", ["Nova"], 30, "sure", "ember.mp3"],
  ["Ember - Radio Edit", ["Nova"], 30, "sure", "ember.mp3"],
  ["Ember - Kolt Remix", ["Nova", "Kolt"], 31, "sure", "ember-remix.mp3"],
  ["Ember (Other Remix)", ["Nova"], 31, "uncertain", "ember-remix.mp3"],
  ["Comet - Kolt Remix", ["Nova"], 30, "sure", "Nova_-_Comet__Kolt_Remix_.mp3"],
  ["Comet", ["Nova"], 30, "uncertain", "Nova_-_Comet__Kolt_Remix_.mp3"],
  // The tag forgot the remix, the file name didn't
  ["Drift", ["Nova"], 30, "uncertain", "Nova_-_Drift__Kolt_Remix_.mp3"],
  ["Drift (Kolt Remix)", ["Nova"], 30, "sure", "Nova_-_Drift__Kolt_Remix_.mp3"],
  ["Harbour", ["Nova"], 30, "uncertain", "live.mp3"],
  ["Harbour - Live", ["Nova"], 30, "sure", "live.mp3"],
  ["Harbour - Live at Elsewhere", ["Nova"], 30, "uncertain", "live.mp3"],
  ["Anchor", ["Nova"], 30, "uncertain", "remaster.mp3"],
  ["Anchor (Remastered 2011)", ["Nova"], 30, "sure", "remaster.mp3"],
  ["Anchor - Live - 2011 Remaster", ["Nova"], 30, "uncertain", "remaster.mp3"],
  ["Voyage (Part 2)", ["Nova"], 30, "sure", "part2.mp3"],
  ["Voyage (Part 1)", ["Nova"], 30, "uncertain", "part2.mp3"],
  // "Live" in the title itself
  ["Live Forever", ["Nova"], 30, "sure", "long-live.mp3"],
  ["Live Forever (Live)", ["Nova"], 30, "uncertain", "long-live.mp3"],
]));

test("two versions of one title: the length decides", () => {
  check([
    ["Signal", ["Nova"], 20, "sure", "short.mp3"],
    ["Signal", ["Nova"], 41, "sure", "long.mp3"],
    ["Signal", ["Nova"], 29, "uncertain", "short.mp3"],
    ["Orbit", ["Nova"], 30, "sure", "nearer.mp3"],
    ["Orbit", ["Nova"], 31.4, "uncertain", "nearer.mp3"],
  ]);
  const [r] = matchAll([["Signal", ["Nova"], 29]]);
  assert.deepEqual(r.candidates, [
    { song: "short.mp3", title: "Signal", artist: "Nova", seconds: 20 },
    { song: "long.mp3", title: "Signal", artist: "Nova", seconds: 40 },
  ]);
});

test("duplicates are uncertain, with at most 3 candidates", () => {
  const [r] = matchAll([["Twice", ["Nova"], 30]]);
  assert.equal(r.status, "uncertain");
  assert.equal(r.song, null);
  assert.deepEqual(r.candidates.map((c) => c.song), ["copy1.mp3", "more/copy2.mp3", "more/copy4.mp3"]);
});

test("without an artist, title and length make it uncertain", () => check([
  ["Lone Wolf", ["Nova"], 30, "uncertain", "Lone Wolf.mp3"],
  ["Lone Wolf", ["Nova"], 40, "missing"],
  ["Lone Wolf", ["Nova"], null, "missing"],
  ["Semi-Detached", ["Nova"], 30, "uncertain", "Semi-Detached.mp3"],
  ["Quiet Room", ["Nova"], 30, "uncertain", "05 - Quiet Room.mp3"],
  ["Hush (Live)", ["Nova"], 30, "uncertain", "Hush - Live.mp3"],
  ["Paper Boats", [], 30, "uncertain", "tagged.mp3"],
  // Another artist's song with the same title
  ["Hello Again", ["Nova"], 30, "missing"],
]));
