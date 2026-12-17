// Serves the Browser App on this machine. Any static host does the same job: /callback and /login are the same page as /.
import { serve } from "../static-server.js";

const port = Number(process.env.BROWSER_APP_PORT ?? 3001);
await serve({
  folder: new URL("./public/", import.meta.url),
  port,
  pages: { "/": "index.html", "/callback": "index.html", "/login": "index.html" },
});
console.log(`Browser App: http://localhost:${port} (redirect URI http://localhost:${port}/callback)`);
