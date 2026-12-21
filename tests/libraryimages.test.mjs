// Album and artist images as covers for songs without one (libraryimages.php, cover.php).
// Run: node --test "tests/*.test.mjs" (needs php with gd and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer, Client } from "./server.mjs";

let server, anna, bob;

/** A square JPEG in one colour. */
const jpeg = (r, g, b, size = 300) => execFileSync("php", ["-r",
  `$i = imagecreatetruecolor(${size}, ${size}); imagefill($i, 0, 0, imagecolorallocate($i, ${r}, ${g}, ${b})); imagejpeg($i);`],
  { stdio: ["ignore", "pipe", "ignore"] });
const RED = jpeg(255, 0, 0), GREEN = jpeg(0, 255, 0), BLUE = jpeg(0, 0, 255), WHITE = jpeg(255, 255, 255), BLACK = jpeg(0, 0, 0);
const NAMES = { "255,0,0": "red", "0,255,0": "green", "0,0,255": "blue", "255,255,255": "white", "0,0,0": "black" };

/** An MP3: ID3v2.3 tags and silent frames. */
function mp3({ artist, album, title = "Song", picture }) {
  const frame = (id, body) => {
    const head = Buffer.alloc(10);
    head.write(id, "latin1");
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const text = (id, s) => frame(id, Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, "utf16le")]));
  const frames = [text("TIT2", title)];
  if (artist) frames.push(text("TPE1", artist));
  if (album) frames.push(text("TALB", album));
  if (picture) frames.push(frame("APIC", Buffer.concat([Buffer.from("\0image/jpeg\0\x03\0", "latin1"), picture])));
  const body = Buffer.concat(frames);
  const n = body.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
  const silence = Buffer.alloc(417);
  silence.set([0xff, 0xfb, 0x90, 0x00]);
  return Buffer.concat([head, body, ...Array(40).fill(silence)]);
}
const SONGS = {
  "plain.mp3": { artist: "Band", album: "First" },
  "guest.mp3": { artist: "Band/Guest", album: "First" },
  "feat.mp3": { artist: "Band feat. Guest", album: "first!" },
  "own.mp3": { artist: "Band", album: "First", picture: BLACK },
  "single.mp3": { artist: "Band" },
  "other.mp3": { artist: "Someone", album: "First" },
  "acdc.mp3": { artist: "AC/DC", album: "Black" },
  "divide.mp3": { artist: "Ed", album: "÷" },
  "times.mp3": { artist: "Ed", album: "×" },
  "Untagged - Tune.mp3": { title: "" },
};

const cookie = (who) => Object.entries(who.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
const get = (url, headers = {}, who = anna) => fetch(server.url + url, { headers: { cookie: cookie(who), ...headers } });
async function colour(url) {
  const res = await get(url);
  if (res.status === 204) return "none";
  assert.equal(res.status, 200, url);
  const rgb = execFileSync("php", ["-r",
    `$i = imagecreatefromstring(stream_get_contents(STDIN)); $c = imagecolorsforindex($i, imagecolorat($i, 5, 5));
     echo implode(",", array_map(fn($v) => (int) round($v / 255) * 255, [$c["red"], $c["green"], $c["blue"]]));`],
    { input: Buffer.from(await res.arrayBuffer()), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
  return NAMES[rgb] ?? rgb;
}
const cover = (song, size = "sm") => colour(`cover.php?file=${encodeURIComponent(song)}&size=${size}`);

const entries = async () => (await anna.api("libraryImages")).data.entries;
async function find(type, name, artist = "") {
  const e = (await entries()).find((x) => x.type === type && x.name === name && x.artist === artist);
  assert.ok(e, `${type} ${name} ${artist}`);
  return e;
}
async function set(entry, image, { who = anna, token = who.csrf } = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ action: "setLibraryImage", csrf_token: token, id: entry.id, crop: "0.10000,0.00000,0.50000" })) form.append(k, v);
  form.append("image", new Blob([image]), "image.jpg");
  form.append("source", new Blob([image]), "source.jpg");
  return JSON.parse(await who.request("api.php", form));
}
async function setOk(entry, image) {
  const res = await set(entry, image);
  assert.equal(res.status, "success", res.response);
  return res.data;
}
const remove = (entry) => anna.api("removeLibraryImage", { id: entry.id });

before(async () => {
  server = await startServer(8977);
  mkdirSync(path.join(server.site, "music"), { recursive: true });
  for (const [name, tags] of Object.entries(SONGS)) writeFileSync(path.join(server.site, "music", name), mp3(tags));
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" });
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());

test("albums and artists are listed with their songs", async () => {
  assert.equal((await find("album", "First", "Band")).songs, 4);
  assert.equal((await find("album", "First", "Someone")).songs, 1);
  assert.equal((await find("artist", "Band")).songs, 5);
  assert.equal((await find("artist", "Guest")).songs, 2);
  await find("artist", "AC/DC");
  await find("artist", "Untagged");
  const names = (await entries()).map((e) => e.name);
  assert.ok(!names.includes("AC") && !names.includes("DC"));
});

test("own cover, album image, online cover, artist image: in that order", async () => {
  const album = await find("album", "First", "Band"), artist = await find("artist", "Band");
  assert.equal(await cover("plain.mp3"), "none");

  await setOk(artist, BLUE);
  assert.equal(await cover("plain.mp3"), "blue");
  assert.equal(await cover("single.mp3", "lg"), "blue");
  assert.equal(await cover("own.mp3"), "black");

  // As metaSaveCover() stores it
  const real = realpathSync(path.join(server.site, "music", "plain.mp3"));
  mkdirSync(path.join(server.site, "cache", "online"), { recursive: true });
  writeFileSync(path.join(server.site, "cache", "online", createHash("sha1").update(real).digest("hex") + "-cover.jpg"), WHITE);
  assert.equal(await cover("plain.mp3"), "white");

  const { covers } = await setOk(album, GREEN);
  assert.deepEqual(Object.keys(covers).sort(), ["feat.mp3", "guest.mp3", "own.mp3", "plain.mp3"]);
  for (const song of ["plain.mp3", "guest.mp3", "feat.mp3"]) assert.equal(await cover(song), "green", song);
  assert.equal(await cover("own.mp3"), "black");
  assert.equal(await cover("single.mp3"), "blue");
  assert.equal(await cover("other.mp3"), "none", "another artist's album of the same name");

  // An edited cover wins over everything
  const form = new FormData();
  for (const [k, v] of Object.entries({ action: "songCover", csrf_token: anna.csrf, file: "plain.mp3" })) form.append(k, v);
  form.append("cover", new Blob([RED]), "cover.jpg");
  assert.equal(JSON.parse(await anna.request("api.php", form)).data.edit.coverSource, "edited");
  assert.equal(await cover("plain.mp3"), "red");
  assert.equal((await anna.api("songCover", { file: "plain.mp3", remove: 1 })).data.edit.coverSource, "album");

  await remove(album);
  assert.equal(await cover("plain.mp3"), "white");
  assert.equal(await cover("guest.mp3"), "blue");
  await remove(artist);
  assert.equal(await cover("plain.mp3"), "white");
  assert.equal(await cover("guest.mp3"), "none");
  assert.deepEqual(readdirSync(path.join(server.site, "metadata", "images")), []);
});

test("a guest artist's image is used when the main artist has none", async () => {
  const guest = await find("artist", "Guest"), band = await find("artist", "Band");
  await setOk(guest, RED);
  assert.equal(await cover("feat.mp3"), "red");
  await setOk(band, BLUE);
  assert.equal(await cover("feat.mp3"), "blue");
  await remove(guest);
  await remove(band);
});

test("names of symbols, AC/DC and file names", async () => {
  const divide = await find("album", "÷", "Ed"), acdc = await find("artist", "AC/DC"), untagged = await find("artist", "Untagged");
  await setOk(divide, RED);
  await setOk(acdc, GREEN);
  await setOk(untagged, BLUE);
  assert.equal(await cover("divide.mp3"), "red");
  assert.equal(await cover("times.mp3"), "none");
  assert.equal(await cover("acdc.mp3"), "green");
  assert.equal(await cover("Untagged - Tune.mp3"), "blue");
  for (const e of [divide, acdc, untagged]) await remove(e);
});

test("cover URLs and ETags change with the image", async () => {
  const url = async () => {
    const html = await anna.request("index.php");
    return /src="(cover\.php\?file=single\.mp3[^"]+)"/.exec(html)[1].replaceAll("&amp;", "&");
  };
  const artist = await find("artist", "Band");
  const before = await url();
  const first = (await setOk(artist, RED)).covers["single.mp3"];
  assert.equal(await url(), first);
  assert.equal(await colour(first), "red");
  const res = await get(first);
  const etag = res.headers.get("etag");
  assert.equal(res.headers.get("last-modified"), null);
  assert.equal((await get(first, { "if-none-match": etag })).status, 304);

  const second = (await setOk(artist, GREEN)).covers["single.mp3"];
  assert.equal(new Set([before, first, second]).size, 3);
  assert.equal((await get(second, { "if-none-match": etag })).status, 200);

  const version = (await find("artist", "Band")).image;
  assert.equal(await colour(`cover.php?image=${artist.id}&size=lg&v=${version}`), "green");
  await remove(artist);
  assert.equal(await url(), before);
  assert.equal((await get(before, { "if-none-match": etag })).status, 204);
  assert.equal((await get(`cover.php?image=${artist.id}`)).status, 404);
});

test("an edited artist or album moves the song", async () => {
  const other = await find("artist", "Someone"), band = await find("artist", "Band");
  await setOk(band, BLUE);
  await setOk(other, RED);
  const res = await anna.api("songEdit", { file: "single.mp3", artist: "Someone", album: "First" });
  assert.equal(await colour(res.data.cover), "red");
  assert.equal(res.data.edit.coverSource, "artist");
  assert.deepEqual(res.data.edit.images.map((e) => [e.type, e.name, e.songs]), [["album", "First", 2], ["artist", "Someone", 2]]);
  await anna.api("songEditReset", { file: "single.mp3" });
  assert.equal(await cover("single.mp3"), "blue");
  await remove(band);
  await remove(other);
});

test("playlist mosaics count these songs as having a cover", async () => {
  const made = await anna.api("createPlaylist", { name: "Mix", songs: JSON.stringify(["acdc.mp3"]) });
  assert.deepEqual(made.data.cover_songs, []);
  const acdc = await find("artist", "AC/DC");
  await setOk(acdc, RED);
  const list = (await anna.api("listPlaylists")).data.playlists.find((p) => p.id === made.data.id);
  assert.deepEqual(list.cover_songs, ["acdc.mp3"]);
  await remove(acdc);
});

test("the original is kept to adjust the image", async () => {
  const artist = await find("artist", "Band");
  const { entry } = await setOk(artist, RED);
  assert.equal(entry.crop, "0.10000,0.00000,0.50000");
  const res = await get("api.php?action=libraryImageSource&id=" + artist.id);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), RED);
  await remove(artist);
});

test("only admins with a CSRF token can change images", async () => {
  const artist = await find("artist", "Band");
  assert.equal((await set(artist, RED, { who: bob })).status, "error");
  assert.equal((await set(artist, RED, { token: "x" })).status, "error");
  assert.equal((await bob.api("libraryImages")).status, "error");
  assert.equal((await set({ id: "../../x" }, RED)).status, "error");
  assert.equal((await set(artist, Buffer.from("no image"))).status, "error");
  assert.equal((await find("artist", "Band")).image, null);
  // but everyone sees them
  await setOk(artist, RED);
  assert.equal((await get("cover.php?file=single.mp3", {}, bob)).status, 200);
  await remove(artist);
});
