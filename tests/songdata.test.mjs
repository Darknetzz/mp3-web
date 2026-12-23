// The songs in the page (index.php), which songtable.js draws rows from.
// Run: node --test "tests/*.test.mjs"
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer, Client, mp3 } from "./server.mjs";

let server, anna;
before(async () => {
  server = await startServer(8147, {}, (site) => {
    mkdirSync(path.join(site, "music"), { recursive: true });
    writeFileSync(path.join(site, "music", "one.mp3"), mp3(5, `It's "One" </script><b>`, "A & B"));
    writeFileSync(path.join(site, "music", "two.mp3"), mp3(65, "Two"));
  });
  anna = await new Client(server.url).login("anna", "test-anna");
});
after(() => server?.stop());

test("songs are sent as data: escaped, with plain quotes, and shared cells once", async () => {
  const html = await anna.request("index.php");
  assert.ok(!html.includes('<tr class="songrow'));
  const data = JSON.parse(/window\.songData = (\{.*?\});<\/script>/.exec(html)[1]);
  const songs = data.rows.map((cells) => Object.fromEntries(data.fields.map((f, i) => [f, cells[i]])));
  const one = songs.find((s) => s.filename === "one.mp3"), two = songs.find((s) => s.filename === "two.mp3");
  assert.equal(one.title, `It's "One" &lt;/script&gt;&lt;b&gt;`);
  assert.equal(one.artist, "A &amp; B");
  assert.equal(two.duration, "1:05");
  assert.match(two.cover, /^cover\.php\?file=two\.mp3&amp;/);
  assert.ok(data.cover.includes('src="{src}"'));
  assert.deepEqual(Object.keys(data.same).sort(), ["delete", "download", "favorite", "more", "queue"]);
  assert.match(data.same.queue, /queueBtn/);
});
