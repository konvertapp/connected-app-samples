// Serves the test page on this machine, with the headers it has when hosted. TEST_PAGE_EXTRA_ISSUER adds an issuer to its
// list, for trying it against a Konvert running locally; the hosted page has no such setting.
import { serve } from "../static-server.js";
import { headers } from "./headers.js";

const port = Number(process.env.TEST_PAGE_PORT ?? 3002);
const extra = process.env.TEST_PAGE_EXTRA_ISSUER;
const csp = headers["Content-Security-Policy"];
await serve({
  folder: new URL("./public/", import.meta.url),
  port,
  pages: { "/": "index.html", "/callback": "callback.html" },
  headers: {
    ...headers,
    ...(extra
      ? { "Content-Security-Policy": csp.replace("connect-src ", `connect-src ${new URL(extra).origin} `) }
      : {}),
  },
  rewrite: (name, text) =>
    extra && name === "issuers.js" ? text.replace("ISSUERS = [", `ISSUERS = [${JSON.stringify(extra)},`) : text,
});
console.log(`Test page: http://localhost:${port} (redirect URI http://localhost:${port}/callback)`);
