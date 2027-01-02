// Which songs a search finds, and in what order (songsearch.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const window = {};
new Function("window", readFileSync(new URL("../songsearch.js", import.meta.url), "utf8"))(window);
const { find, literal } = window.songSearch;

let id = 0;
const song = (title, artist = "", more = {}) => ({
  id: String(++id), title, artist, album: "", year: "", folder: "", name: title, filename: encodeURIComponent(title.replace("&amp;", "&")) + ".mp3",
  size: "20MB", duration: "3:20", date: "2020-02-20T20:20:20Z", ...more,
});
const songs = [
  song("Eple", "Röyksopp", { album: "Melody A.M.", year: "2001" }),
  song("Sordid Affair", "Røyksopp", { year: "2014", folder: "Pop/Norsk" }),
  song("Blåbærtur", "Æsj"),
  song("One More Time", "Daft Punk", { album: "Discovery", year: "2000" }),
  song("Time", "Pink Floyd", { album: "The Dark Side of the Moon", year: "1973-03-01" }),
  song("Sometimes", "Erasure", { year: "1986" }),
  song("Time (Live)", "Pink Floyd", { year: "1994" }),
  song("Rock &amp; Roll", "AC/DC", { name: "Rock &amp; Roll", folder: "Rock &#039;n&#039; more" }),
];
const titles = (query, rows = songs) => find(rows, query).map((s) => s.title);
const same = (query, expected) => assert.deepEqual(titles(query).sort(), [...expected].sort(), query);

test("every word must match, in any field and order", () => {
  same("daft time", ["One More Time"]);
  same("time daft", ["One More Time"]);
  same("daft floyd", []);
  same("Pink Floyd - Time", ["Time", "Time (Live)"]);
});

test("size, duration, date and row number aren't searched", () => {
  same("20MB", []);
  same("3:20", []);
  same("2020", []);
});

test("accents and Nordic letters are equal to plain ones, both ways", () => {
  for (const q of ["royksopp", "RØYKSOPP", "röyksopp", "ro\u0308yksopp"]) same(q, ["Eple", "Sordid Affair"]);
  same("blabaer", ["Blåbærtur"]);
  same("blåbær", ["Blåbærtur"]);
  assert.deepEqual(titles("tíme", [song("Time")]), ["Time"]);
});

test("phrases", () => {
  same('"more time"', ["One More Time"]);
  same('"time more"', []);
  same("“more time”", ["One More Time"]);
  same('"more ti', ["One More Time"]); // still typing
});

test("fields", () => {
  same("artist:floyd", ["Time", "Time (Live)"]);
  same("Artist:floyd live", ["Time (Live)"]);
  same('artist:"pink floyd"', ["Time", "Time (Live)"]);
  same("artist: floyd", ["Time", "Time (Live)"]);
  same("title:floyd", []);
  same("album:discovery", ["One More Time"]);
  same("folder:norsk", ["Sordid Affair"]);
  same("artist:", []);
  same("live artist:", ["Time (Live)"]);
});

test("years", () => {
  same("year:1973", ["Time"]);
  same("year:1980-1999", ["Sometimes", "Time (Live)"]);
  same("year:199", ["Time (Live)"]);
  same("year:1980-19", ["Sometimes", "Time (Live)"]);
  same("year:2001-", ["Eple", "Sordid Affair"]);
  same("year:-1986", ["Time", "Sometimes"]);
  same("year:2000–2001", ["Eple", "One More Time"]);
  same("year:soon", []);
});

test("excluding", () => {
  same("time -floyd", ["One More Time", "Sometimes"]);
  same("time !floyd", ["One More Time", "Sometimes"]);
  same('time -"pink floyd" -artist:erasure', ["One More Time"]);
  same("time -year:1973", ["One More Time", "Sometimes", "Time (Live)"]);
  same("time -", ["One More Time", "Sometimes", "Time", "Time (Live)"]);
  same("a-", []);
});

test("text is searched as it reads, not as HTML or a URL", () => {
  same("&", ["Rock &amp; Roll"]);
  same("amp", []);
  same("'n'", ["Rock &amp; Roll"]);
  same("%20", []);
  same("live).mp3", ["Time (Live)"]);
});

test("best matches first", () => {
  assert.deepEqual(titles("time"), ["Time", "Time (Live)", "One More Time", "Sometimes"]);
  const rows = [song("Punk Is Daft", "Someone"), song("Around the World", "Daft Punk"), song("Daft Punk Is Playing", "LCD")];
  assert.deepEqual(titles("daft punk", rows), ["Around the World", "Daft Punk Is Playing", "Punk Is Daft"]);
  // Equally good: as they were
  const equal = ["B", "A", "C"].map((album) => song("Intro", "", { album }));
  assert.deepEqual(find(equal, "intro"), equal);
});

test("an edited song is found by its new text", () => {
  const row = song("Old name");
  assert.deepEqual(titles("old", [row]), ["Old name"]);
  row.title = row.name = "New name";
  row.filename = "x.mp3";
  assert.deepEqual(titles("old", [row]), []);
  assert.deepEqual(titles("new", [row]), ["New name"]);
});

test("an artist's name is searched as it is", () => {
  for (const name of ["-M-", "!!!", "Title: Unknown", 'The "Best" Band', "AC/DC", "Simon & Garfunkel"]) {
    const row = song("Song", name.replace(/&/g, "&amp;"));
    assert.deepEqual(find([row, song("Other", "Nobody")], literal(name)), [row], name);
  }
});

test("lyrics: finds songs by their lyrics", () => {
  const rows = ["synced", "plain", "instrumental", "none", ""].map((lyrics) => song(lyrics || "new", "", { lyrics }));
  const found = (query, expected) => assert.deepEqual(titles(query, rows), expected, query);
  found("lyrics:yes", ["synced", "plain"]);
  found("lyrics:no", ["none", "new"]);
  found("-lyrics:yes", ["instrumental", "none", "new"]);
  found("lyrics:text", ["plain"]);
  found("lyrics:unknown", ["new"]);
  found("lyrics:none", ["none"]);
  found("lyrics:", []); // not finished typing
  assert.equal(literal("lyrics:yes"), '"lyrics:yes"');
});
