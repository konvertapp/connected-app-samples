// What the hosted test page promises: only Konvert's issuers, nothing stored, and only its own code.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { headers } from "../test-page/headers.js";
import { ISSUERS, issuerProblem } from "../test-page/public/issuers.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const csp = Object.fromEntries(
  headers["Content-Security-Policy"].split("; ").map((directive) => {
    const [name, ...values] = directive.split(" ");
    return [name, values];
  }),
);

test("the browser may call the listed issuers and nothing else", () => {
  assert.deepEqual(csp["connect-src"].toSorted(), ISSUERS.map((issuer) => new URL(issuer).origin).toSorted());
});

test("only the page's own scripts run, and nothing frames it", () => {
  assert.deepEqual(csp["default-src"], ["'none'"]);
  assert.deepEqual(csp["script-src"], ["'self'"]);
  assert.deepEqual(csp["frame-ancestors"], ["'none'"]);
  assert.deepEqual(csp["require-trusted-types-for"], ["'script'"]);
});

test("an issuer that isn't Konvert's is refused", () => {
  for (const issuer of ISSUERS) assert.equal(issuerProblem(issuer), null);
  for (const issuer of [
    "",
    "https://evil.example/",
    "https://auth.konvertapp.com.evil.example/",
    "https://auth.konvertapp.com@evil.example/",
    "https://evil.example/#https://auth.konvertapp.com/",
    "http://auth.konvertapp.com/",
    "HTTPS://AUTH.KONVERTAPP.COM/",
  ]) {
    assert.match(issuerProblem(issuer), /isn't one of Konvert's issuers/, issuer);
  }
  assert.match(issuerProblem("https://auth.konvertapp.com"), /ends with a slash/);
});

test("the page stores nothing and loads nothing from another site", () => {
  for (const name of readdirSync(new URL("../test-page/public/", import.meta.url))) {
    const text = read(`test-page/public/${name}`);
    assert.doesNotMatch(text, /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, name);
    assert.doesNotMatch(text, /(src|href)="(https?:)?\/\//, name);
  }
});

test("every app has the same oidc.js", () => {
  const original = read("server-app/oidc.js");
  for (const copy of ["browser-app/public/oidc.js", "test-page/public/oidc.js"]) {
    assert.equal(read(copy), original, `${copy} differs: copy server-app/oidc.js over it`);
  }
});
