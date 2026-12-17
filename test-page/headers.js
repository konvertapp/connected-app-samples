// The headers netlify.toml sets on every page, so the local copy and the tests run under the real ones.
import { readFileSync } from "node:fs";

const toml = readFileSync(new URL("./netlify.toml", import.meta.url), "utf8");
export const headers = Object.fromEntries(
  [...toml.matchAll(/^ {4}([A-Za-z-]+) = "(.*)"$/gm)].map(([, name, value]) => [name, value]),
);
