// The sample servers themselves: what a stranger can send one that's on a public address.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { serve } from "../static-server.js";

const running = [];
let issuer;

/** One request, its path sent as it is. */
const ask = (port, path, { method = "GET", headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    http
      .request({ host: "localhost", port, path, method, headers }, (response) => {
        response.resume().on("end", () =>
          resolve({
            status: response.statusCode,
            cookies: response.headers["set-cookie"],
            location: response.headers.location,
          }),
        );
      })
      .on("error", reject)
      .end();
  });

const freePort = () =>
  new Promise((resolve) => {
    const probe = http.createServer().listen(0, "localhost", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const startServerApp = async (url, settings) => {
  const port = await freePort();
  const app = spawn(process.execPath, [fileURLToPath(new URL("../server-app/server.js", import.meta.url))], {
    env: {
      ...process.env,
      KONVERT_ISSUER: issuer,
      SERVER_APP_PORT: String(port),
      SERVER_APP_URL: url ?? `http://localhost:${port}`,
      SERVER_APP_CLIENT_ID: "app_test",
      SERVER_APP_CLIENT_SECRET: "only-for-this-test",
      ...settings,
    },
  });
  running.push(app);
  let problem = "";
  app.stderr.on("data", (text) => (problem += text));
  await new Promise((resolve, reject) => {
    app.stdout.once("data", resolve);
    app.once("error", reject);
    app.once("close", () => reject(new Error(`The Server App stopped: ${problem}`)));
  });
  return port;
};

before(async () => {
  const konvert = http.createServer((_request, response) =>
    response.end(JSON.stringify({ issuer, authorization_endpoint: `${issuer}auth` })),
  );
  await new Promise((resolve) => konvert.listen(0, "localhost", resolve));
  issuer = `http://localhost:${konvert.address().port}/`;
  running.push({ kill: () => konvert.close() });
});
after(() => running.forEach((one) => one.kill()));

test("the Server App outlives an address that isn't one", async () => {
  const port = await startServerApp();
  assert.equal((await ask(port, "//")).status, 404);
  assert.equal((await ask(port, "/")).status, 200);
});

test("the static server outlives one too, and serves nothing outside its folder", async () => {
  const server = await serve({ folder: new URL("../browser-app/public/", import.meta.url), port: 0, pages: {} });
  running.push({ kill: () => server.close() });
  const { port } = server.address();
  for (const path of ["//", "/../serve.js", "/%2e%2e/serve.js", "/..%2fserve.js"]) {
    assert.equal((await ask(port, path)).status, 404, path);
  }
  assert.equal((await ask(port, "/app.js")).status, 200);
});

test("only the app's own page signs its user out", async () => {
  const port = await startServerApp();
  const logout = (origin) => ask(port, "/logout", { method: "POST", headers: origin ? { origin } : {} });
  for (const origin of ["https://evil.example", undefined]) {
    const refused = await logout(origin);
    assert.equal(refused.status, 403, String(origin));
    assert.equal(refused.cookies, undefined);
  }
  const accepted = await logout(`http://localhost:${port}`);
  assert.equal(accepted.status, 303);
  assert.match(String(accepted.cookies), /^session=; .*Max-Age=0/);
});

test("over https, no other host on the domain can plant the app's cookies", async () => {
  const { cookies, location } = await ask(await startServerApp("https://app.example.com/"), "/login");
  const [cookie] = cookies;
  assert.match(cookie, /^__Host-signin=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600; Secure$/);
  // The slash at the end of its address doesn't double up.
  assert.equal(new URL(location).searchParams.get("redirect_uri"), "https://app.example.com/callback");
  const [local] = (await ask(await startServerApp(), "/login")).cookies;
  assert.match(local, /^signin=/);
});

test("the Server App says which setting is wrong, and doesn't start", async () => {
  await assert.rejects(startServerApp("app.example.com"), /SERVER_APP_URL must start with/);
  await assert.rejects(startServerApp(undefined, { SERVER_APP_SECRET_IN: "basic" }), /SERVER_APP_SECRET_IN must be/);
});
