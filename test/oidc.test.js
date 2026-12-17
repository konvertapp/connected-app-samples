// The checks a sign-in and a logout token must pass, against a stand-in for Konvert that can be told to lie.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import http from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { finishSignIn, readLogoutToken, startSignIn } from "../server-app/oidc.js";

const CLIENT = { clientId: "app_test", redirectUri: "http://localhost:3000/callback", scope: "openid" };
const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const ours = generateKeyPairSync("rsa", { modulusLength: 2048 });
const theirs = generateKeyPairSync("rsa", { modulusLength: 2048 });

let server;
let issuer;
/** What the next answers hold. */
let answers;
let tokenRequest;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims, { head = {}, key = ours.privateKey } = {}) => {
  const signed = `${encode({ alg: "RS256", kid: "k1", ...head })}.${encode(claims)}`;
  return `${signed}.${sign("RSA-SHA256", Buffer.from(signed), key).toString("base64url")}`;
};
const now = () => Math.floor(Date.now() / 1000);
const idClaims = (more) => ({ iss: issuer, aud: "app_test", sub: "u1", iat: now(), exp: now() + 3600, ...more });

before(async () => {
  server = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const reply = {
      "/.well-known/openid-configuration": () => ({
        issuer: answers.issuer ?? issuer,
        authorization_endpoint: `${issuer}auth`,
        token_endpoint: `${issuer}token`,
        userinfo_endpoint: `${issuer}me`,
        jwks_uri: `${issuer}jwks`,
      }),
      "/jwks": () => ({ keys: [{ ...ours.publicKey.export({ format: "jwk" }), kid: "k1" }] }),
      "/token": () => {
        tokenRequest = { body: new URLSearchParams(body), authorization: request.headers.authorization };
        return { access_token: "at", id_token: answers.idToken, scope: "openid" };
      },
      "/me": () => ({ sub: answers.userinfoSub ?? "u1" }),
    }[request.url];
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(reply()));
  });
  await new Promise((resolve) => server.listen(0, "localhost", resolve));
  issuer = `http://localhost:${server.address().port}/`;
});
after(() => server.close());
beforeEach(() => {
  answers = {};
  tokenRequest = undefined;
});

/** A sign-in up to the browser's return. `change` alters what comes back. */
const signIn = async ({ token = (claims) => jwt(claims), query = {}, secret = {}, ...more } = {}) => {
  const { url, pending } = await startSignIn({ issuer, ...CLIENT });
  answers = { idToken: token(idClaims({ nonce: pending.nonce })), ...more };
  const back = new URLSearchParams({ code: "c1", state: pending.state, iss: issuer, ...query });
  return { url: new URL(url), pending, finish: () => finishSignIn({ query: back, pending, ...secret }) };
};

test("a sign-in asks with PKCE, then redeems the code with the verifier", async () => {
  const { url, pending, finish } = await signIn();
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.notEqual(url.searchParams.get("code_challenge"), pending.verifier);
  assert.equal((await finish()).claims.sub, "u1");
  assert.equal(tokenRequest.body.get("code_verifier"), pending.verifier);
  assert.equal(tokenRequest.body.get("client_id"), "app_test");
  assert.equal(tokenRequest.authorization, undefined);
});

test("a Server App's secret goes in the header or the body, as it's told", async () => {
  await (await signIn({ secret: { clientSecret: "s", secretIn: "header" } })).finish();
  assert.equal(tokenRequest.authorization, `Basic ${btoa("app_test:s")}`);
  assert.equal(tokenRequest.body.get("client_secret"), null);
  await (await signIn({ secret: { clientSecret: "s", secretIn: "body" } })).finish();
  assert.equal(tokenRequest.authorization, undefined);
  assert.equal(tokenRequest.body.get("client_secret"), "s");
});

for (const [name, change, expected] of [
  ["another sign-in's state", { query: { state: "other" } }, /didn't start that sign-in/],
  ["another issuer's answer", { query: { iss: "https://other.example/" } }, /another issuer/],
  ["Konvert's error", { query: { error: "login_required", error_description: "why" } }, /login_required: why/],
  ["another sign-in's ID token", { token: (c) => jwt({ ...c, nonce: "other" }) }, /another sign-in/],
  ["another app's ID token", { token: (c) => jwt({ ...c, aud: "app_other" }) }, /another app/],
  ["another issuer's ID token", { token: (c) => jwt({ ...c, iss: "https://other.example/" }) }, /another issuer/],
  ["an expired ID token", { token: (c) => jwt({ ...c, exp: now() - 120 }) }, /expired/],
  ["an ID token with no expiry", { token: ({ exp, ...c }) => jwt(c) }, /expired/],
  ["a forged signature", { token: (c) => jwt(c, { key: theirs.privateKey }) }, /signature is wrong/],
  ["an unknown key", { token: (c) => jwt(c, { head: { kid: "k2" } }) }, /Konvert's keys/],
  ["an ID token with no header", { token: () => "bnVsbA.bnVsbA.bnVsbA" }, /RS256/],
  ["an unsigned ID token", { token: (c) => jwt(c, { head: { alg: "none" } }) }, /RS256/],
  ["something that isn't a token", { token: () => "nope" }, /isn't a signed token/],
  ["userinfo about someone else", { userinfoSub: "u2" }, /another user/],
]) {
  test(`a sign-in refuses ${name}`, async () => {
    await assert.rejects((await signIn(change)).finish(), expected);
  });
}

test("a sign-in doesn't start at an issuer that calls itself something else", async () => {
  answers = { issuer: "https://other.example/" };
  await assert.rejects(startSignIn({ issuer, ...CLIENT }), /calls itself/);
});

const logout = (more, options) =>
  jwt(idClaims({ sid: "s1", events: { [LOGOUT_EVENT]: {} }, ...more }), { head: { typ: "logout+jwt" }, ...options });
const read = (token) => readLogoutToken(token, { issuer, clientId: "app_test" });

test("a logout token names the sign-in that ended", async () => {
  assert.equal((await read(logout())).sid, "s1");
});

for (const [name, token] of [
  ["an ID token", () => jwt(idClaims({ sid: "s1", nonce: "n" }))],
  ["one with a nonce", () => logout({ nonce: "n" })],
  ["one without the logout event", () => logout({ events: {} })],
  ["one that isn't typed as a logout", () => logout({}, { head: {} })],
  ["one that names no sign-in", () => logout({ sid: undefined })],
  ["another app's", () => logout({ aud: "app_other" })],
  ["a forged one", () => logout({}, { key: theirs.privateKey, head: { typ: "logout+jwt" } })],
]) {
  test(`a logout token is refused: ${name}`, async () => {
    await assert.rejects(read(token()), { name: "SignInError" });
  });
}
