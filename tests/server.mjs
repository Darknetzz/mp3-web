// Starts the site with PHP's built-in server, an empty database and an admin account.
// It runs in a temporary copy of the repo's files, without what git ignores: your
// config.local.php doesn't change the results, and tests don't touch your data.
import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** Copy the tracked and new files to a temporary folder. */
function copySite() {
  const site = mkdtempSync(path.join(tmpdir(), "mp3web-site-"));
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  for (const file of new Set(files.split("\0"))) {
    if (file && existsSync(path.join(root, file))) cpSync(path.join(root, file), path.join(site, file));
  }
  symlinkSync(path.join(root, "vendor"), path.join(site, "vendor"));
  return site;
}

export async function startServer(port) {
  const site = copySite();
  const data = mkdtempSync(path.join(tmpdir(), "mp3web-test-"));
  const env = {
    ...process.env, DATA_DIR: data, AUTH_REQUIRED: "true", ENV: "dev",
    ADMIN_USERNAME: "anna", ADMIN_PASSWORD: "test-anna",
  };
  const php = spawn("php", ["-S", `127.0.0.1:${port}`, "-t", site], { cwd: site, env, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try { await fetch(url + "login.php"); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  return {
    url, data, site,
    /** Run SQL on the test database. Returns the rows. */
    sql(query) {
      const code = `$d = new PDO('sqlite:' . $argv[1]); echo json_encode($d->query($argv[2])->fetchAll(PDO::FETCH_ASSOC));`;
      return JSON.parse(execFileSync("php", ["-r", code, "--", path.join(data, "mp3web.sqlite"), query], { encoding: "utf8" }));
    },
    async stop() {
      const gone = new Promise((r) => php.once("exit", r));
      php.kill();
      await gone;
      rmSync(data, { recursive: true, force: true });
      rmSync(site, { recursive: true, force: true });
    },
  };
}

/** A browser: its own cookies and CSRF token. */
export class Client {
  cookies = {};
  constructor(url) { this.url = url; }

  async request(page, body) {
    const res = await fetch(this.url + page, {
      method: body ? "POST" : "GET", body: body instanceof FormData ? body : body && new URLSearchParams(body), redirect: "manual",
      headers: { cookie: Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c);
      this.cookies[name] = value;
    }
    return res.text();
  }
  async readToken() {
    const html = (await this.request("index.php")) || (await this.request("login.php")); // redirected: not signed in
    this.csrf = /csrf_?token.{1,40}?['"]([a-f0-9]{64})['"]/i.exec(html)?.[1];
    return html;
  }
  async api(action, data = {}) {
    const text = await this.request("api.php", { action, csrf_token: this.csrf ?? "", ...data });
    try { return JSON.parse(text); } catch { throw new Error(`${action}: ${text.slice(0, 500)}`); }
  }
  async login(username, password) {
    await this.readToken();
    const res = await this.api("login", { username, password });
    if (res.status !== "success") throw new Error(res.response);
    await this.readToken();
    return this;
  }
}
