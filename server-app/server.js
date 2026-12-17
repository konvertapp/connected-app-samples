// A Server App: it has a server, which keeps the client secret. Run it with `npm run server-app`.
import http from "node:http";
import { SignInError, finishSignIn, random, readLogoutToken, startSignIn } from "./oidc.js";

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // No .env file: the settings are in the environment.
}
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const setting = (name, fallback) =>
  process.env[name] || fallback || stop(`Set ${name} in .env (copy .env.example) or in the environment.`);
const PORT = Number(setting("SERVER_APP_PORT", "3000"));
// The address people open. Behind a proxy or a tunnel, set it to the public one.
const APP_URL = setting("SERVER_APP_URL", `http://localhost:${PORT}`).replace(/\/+$/, "");
if (!/^https?:$/.test(URL.parse(APP_URL)?.protocol)) stop("SERVER_APP_URL must start with https:// or http://.");
const ISSUER = setting("KONVERT_ISSUER", "https://auth.konvertapp.com/");
const CLIENT_ID = setting("SERVER_APP_CLIENT_ID");
const CLIENT_SECRET = setting("SERVER_APP_CLIENT_SECRET");
// "header" for HTTP Basic, or "body" for In the Request Body: whichever the app's settings in Konvert say.
const SECRET_IN = setting("SERVER_APP_SECRET_IN", "header");
if (!["header", "body"].includes(SECRET_IN)) stop('SERVER_APP_SECRET_IN must be "header" or "body".');
const REDIRECT_URI = `${APP_URL}/callback`;

const MINUTE = 60_000;
/** Things kept for a while, by a random id that only one browser's cookie holds. Use a database in a real app. */
const keep = (lifetime) => {
  const entries = new Map();
  const sweep = () => {
    for (const [id, entry] of entries) if (entry.until < Date.now()) entries.delete(id);
  };
  return {
    add: (value) => {
      sweep();
      const id = random();
      entries.set(id, { value, until: Date.now() + lifetime });
      return id;
    },
    get: (id) => {
      sweep();
      return entries.get(id)?.value;
    },
    remove: (id) => entries.delete(id),
    removeWhere: (test) => {
      for (const [id, { value }] of entries) if (test(value)) entries.delete(id);
    },
  };
};
/** Sign-ins under way. Konvert gives someone 10 minutes to finish one. */
const signIns = keep(10 * MINUTE);
/** Who is signed in to this app. Its sessions are its own: Konvert's don't keep them alive. */
const sessions = keep(8 * 60 * MINUTE);

const IS_HTTPS = APP_URL.startsWith("https:");
/** `__Host-` stops another host on your domain from planting a cookie here. Browsers take it over https only. */
const cookieName = (name) => `${IS_HTTPS ? "__Host-" : ""}${name}`;
const cookie = (name, value, seconds) =>
  `${cookieName(name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${IS_HTTPS ? "; Secure" : ""}`;
const readCookie = (request, name) =>
  (request.headers.cookie ?? "")
    .split("; ")
    .find((pair) => pair.startsWith(`${cookieName(name)}=`))
    ?.slice(cookieName(name).length + 1);

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const page = (body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Sample Server App</title>
<style>body{font:16px/1.5 system-ui;max-width:44rem;margin:2rem auto;padding:0 1rem}
pre{background:#f4f4f4;padding:1rem;white-space:pre-wrap;overflow-wrap:anywhere}</style>
<h1>Sample Server App</h1>${body}</html>`;
const json = (title, value) => `<h2>${title}</h2><pre>${escape(JSON.stringify(value, null, 2))}</pre>`;

const readForm = async (request) => {
  let text = "";
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 20_000) throw new SignInError("invalid_request", "That request is too long.");
  }
  return new URLSearchParams(text);
};

const routes = {
  "GET /": (request, response) => {
    const user = sessions.get(readCookie(request, "session"));
    if (!user) return response.end(page(`<p>You're signed out.</p><p><a href="/login">Sign in with Konvert</a></p>`));
    return response.end(
      page(`<p>Signed in as <strong>${escape(user.claims.name ?? user.claims.sub)}</strong>.</p>
        <form method="post" action="/logout"><button>Sign Out of This App</button></form>
        ${json("ID Token", user.claims)}${json("Userinfo", user.userinfo)}${json("Scopes Granted", user.scope)}`),
    );
  },

  // Starts a sign-in. Also the app's Sign-in URL: Konvert sends people here with `iss` naming itself.
  "GET /login": async (request, response, url) => {
    const iss = url.searchParams.get("iss");
    if (iss !== null && iss !== ISSUER) throw new SignInError("invalid_request", "That isn't this app's issuer.");
    const { url: location, pending } = await startSignIn({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      redirectUri: REDIRECT_URI,
      scope: "openid profile email",
    });
    // The cookie ties the sign-in to this browser, so nobody can finish theirs in someone else's.
    response.writeHead(303, { location, "set-cookie": cookie("signin", signIns.add(pending), 600) });
    return response.end();
  },

  "GET /callback": async (request, response, url) => {
    const id = readCookie(request, "signin");
    const pending = signIns.get(id);
    signIns.remove(id);
    const user = await finishSignIn({
      query: url.searchParams,
      pending,
      clientSecret: CLIENT_SECRET,
      secretIn: SECRET_IN,
    });
    // Look your own user up by `user.claims.sub` here, among this customer's users alone. Never by email address: it can
    // change, and every Konvert portal has the same issuer, so another portal's user may have the same one.
    sessions.remove(readCookie(request, "session"));
    response.writeHead(303, {
      location: "/",
      "set-cookie": [cookie("session", sessions.add(user), 8 * 60 * 60), cookie("signin", "", 0)],
    });
    return response.end();
  },

  // Signs out of this app alone. The user's Konvert session is their portal's.
  "POST /logout": (request, response) => {
    // Only this app's own page may sign its user out.
    if (request.headers.origin !== new URL(APP_URL).origin) {
      response.statusCode = 403;
      return response.end(page("<p>That didn't come from this app.</p>"));
    }
    sessions.remove(readCookie(request, "session"));
    response.writeHead(303, { location: "/", "set-cookie": cookie("session", "", 0) });
    return response.end();
  },

  // The app's Back-Channel Logout URI: Konvert's servers call it, so it only works at a public https address.
  "POST /backchannel-logout": async (request, response) => {
    const token = (await readForm(request)).get("logout_token");
    const { sid } = await readLogoutToken(token, { issuer: ISSUER, clientId: CLIENT_ID });
    sessions.removeWhere((user) => user.claims.sid === sid);
    response.end();
  },
};

http
  .createServer(async (request, response) => {
    // Null for an address that isn't one, such as "//": it has no route.
    const url = URL.parse(request.url, APP_URL);
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.setHeader("cache-control", "no-store");
    // The callback's address carries the code, so no other site is told it.
    response.setHeader("referrer-policy", "same-origin");
    try {
      const route = routes[`${request.method} ${url?.pathname}`];
      if (route) return await route(request, response, url);
      response.statusCode = 404;
      return response.end(page("<p>Nothing here.</p>"));
    } catch (error) {
      // Anything but a failed sign-in is this app's own problem: log it, and don't show it.
      if (!(error instanceof SignInError)) console.error(error);
      response.statusCode = error instanceof SignInError ? 400 : 502;
      const shown = error instanceof SignInError ? error.message : "Konvert couldn't be reached. See this app's log.";
      return response.end(
        page(`<h2>Sign-in Failed</h2><pre>${escape(shown)}</pre><p><a href="/login">Try again</a></p>`),
      );
    }
  })
  .listen(PORT, "localhost", () => console.log(`Server App: ${APP_URL} (redirect URI ${REDIRECT_URI})`));
