// Serves a folder on this machine: files as they are, and the paths in `pages` from another file.
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

export const serve = ({ folder, port, pages, headers = {}, rewrite = (_name, text) => text }) => {
  const root = fileURLToPath(folder);
  const server = http.createServer(async (request, response) => {
    // Null for an address that isn't one, such as "//": nothing is served there.
    const pathname = URL.parse(request.url, "http://localhost")?.pathname ?? "";
    const file = path.join(root, pages[pathname] ?? pathname);
    const type = TYPES[path.extname(file)];
    try {
      if (!type || !file.startsWith(root)) throw new Error("not served");
      const text = rewrite(path.basename(file), await readFile(file, "utf8"));
      response.writeHead(200, { ...headers, "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" });
      response.end(text);
    } catch {
      response.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "localhost", () => resolve(server)));
};
