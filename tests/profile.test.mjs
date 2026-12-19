// Profile editing: display name and profile image (auth.php).
// Run: node --test "tests/*.test.mjs" (needs php with gd and `composer install`).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { startServer, Client } from "./server.mjs";

let server, anna, bob, bobId;
const jpeg = (w, h) => execFileSync("php", ["-r", `$i = imagecreatetruecolor(${w}, ${h}); imagejpeg($i);`], { stdio: ["ignore", "pipe", "ignore"] });

before(async () => {
  server = await startServer(8973);
  await new Client(server.url).readToken();
  anna = await new Client(server.url).login("anna", "test-anna");
  bobId = (await anna.api("usersCreate", { username: "bob", password: "test-bob1", role: "user" })).data.user.id;
  bob = await new Client(server.url).login("bob", "test-bob1");
});
after(() => server?.stop());

async function upload(who, image, { token = who.csrf, crop = "0.10000,0.00000,0.50000" } = {}) {
  const form = new FormData();
  form.append("action", "setAvatar");
  form.append("csrf_token", token);
  form.append("image", new Blob([image]), "image.jpg");
  form.append("source", new Blob([image]), "source.jpg");
  form.append("crop", crop);
  return JSON.parse(await who.request("api.php", form));
}
const get = (who, query) => fetch(server.url + "api.php?" + query, {
  headers: { cookie: who ? Object.entries(who.cookies).map(([k, v]) => `${k}=${v}`).join("; ") : "" },
});
const file = (ext) => path.join(server.data, "avatars", `${bobId}.${ext}`);

test("the display name can be changed", async () => {
  const res = await bob.api("accountUpdate", { display_name: "  Bob   B " });
  assert.equal(res.data.user.display_name, "Bob B");
});

test("an uploaded image is stored square and others can see it", async () => {
  const res = await upload(bob, jpeg(600, 400));
  assert.equal(res.status, "success", res.response);
  assert.match(res.data.user.avatar, /^[a-f0-9]{10}$/);
  assert.equal(res.data.user.avatar_crop, "0.10000,0.00000,0.50000");
  const img = await get(anna, "action=userAvatar&id=" + bobId);
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  const size = execFileSync("php", ["-r", `echo implode("x", array_slice(getimagesize($argv[1]), 0, 2));`, "--", file("jpg")], { encoding: "utf8" });
  assert.equal(size, "256x256");
  const list = await anna.api("usersList");
  assert.equal(list.data.users.find((u) => u.id === bobId).avatar, res.data.user.avatar);
});

test("the original is only for its owner", async () => {
  assert.equal((await get(bob, "action=avatarSource")).status, 200);
  assert.equal((await get(anna, "action=avatarSource")).status, 404);
});

test("images need a signed-in user", async () => {
  assert.equal((await get(null, "action=userAvatar&id=" + bobId)).status, 401);
});

test("the image shows in a listening session", async () => {
  const made = await bob.api("createSession", { name: "x" });
  assert.equal(made.status, "success", made.response);
  assert.equal(made.data.members[0].user, bobId);
  assert.match(made.data.members[0].avatar, /^[a-f0-9]{10}$/);
  await bob.api("leaveSession");
});

test("a file that isn't an image, or a wrong CSRF token, is refused", async () => {
  const before = (await bob.api("me")).data.user.avatar;
  assert.equal((await upload(bob, Buffer.from("<?php echo 1;"))).status, "error");
  assert.equal((await upload(bob, jpeg(10, 10), { token: "nope" })).status, "error");
  assert.equal((await bob.api("me")).data.user.avatar, before);
});

test("removing the image, or the user, deletes the files", async () => {
  assert.ok(existsSync(file("src.jpg")));
  assert.equal((await bob.api("removeAvatar")).data.user.avatar, null);
  assert.ok(!existsSync(file("jpg")) && !existsSync(file("src.jpg")));
  assert.equal((await get(anna, "action=userAvatar&id=" + bobId)).status, 404);
  await upload(bob, jpeg(50, 50));
  assert.ok(existsSync(file("jpg")));
  assert.equal((await anna.api("usersDelete", { id: bobId })).status, "success");
  assert.ok(!existsSync(file("jpg")) && !existsSync(file("src.jpg")));
});
