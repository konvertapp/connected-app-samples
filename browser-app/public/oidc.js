// Signing in with Konvert, step by step, in plain JavaScript: OpenID Connect's authorization code flow with PKCE.
// It runs unchanged in Node.js and in a browser, with no dependencies, so you can read every request it makes.
//
// For your own product, prefer the OpenID Connect library your platform already has. It does the same steps, and this
// shows you what to expect from it.

/** A sign-in that failed: `error` is the code Konvert answered, or "invalid_response" when a check here failed. */
export class SignInError extends Error {
  constructor(error, description) {
    super(description ? `${error}: ${description}` : error);
    this.name = "SignInError";
    this.error = error;
    this.description = description ?? "";
  }
}

/** How far this machine's clock may be from Konvert's. */
const CLOCK_SKEW_SECONDS = 60;
const TIMEOUT_MS = 10_000;

const bytes = (text) => new TextEncoder().encode(text);
const toBase64url = (array) =>
  btoa(String.fromCharCode(...array))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const fromBase64url = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));

/** 32 random bytes, for `state`, `nonce` and the PKCE verifier. */
export const random = () => toBase64url(crypto.getRandomValues(new Uint8Array(32)));

const getJson = async (url, init = {}) => {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new SignInError("invalid_response", `${url} answered ${response.status}, and not with JSON.`);
  }
  if (!response.ok) throw new SignInError(body.error ?? `http_${response.status}`, body.error_description);
  return body;
};

/** Konvert's endpoints and keys, from the issuer alone. A real app can keep the answer for a while. */
export const discover = async (issuer) => {
  const metadata = await getJson(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  // Compared exactly, trailing slash included.
  if (metadata.issuer !== issuer) {
    throw new SignInError("invalid_response", `The issuer calls itself ${metadata.issuer}, not ${issuer}.`);
  }
  return metadata;
};

/**
 * Step 1: where to send the browser to sign in, and what to remember until it comes back. Keep `pending` where only
 * this browser's return can reach it. Its `verifier` is what proves the code is yours.
 */
export const startSignIn = async ({ issuer, clientId, redirectUri, scope }) => {
  const metadata = await discover(issuer);
  const pending = { issuer, clientId, redirectUri, state: random(), nonce: random(), verifier: random() };
  const challenge = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes(pending.verifier)));
  const url = new URL(metadata.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: toBase64url(challenge),
    code_challenge_method: "S256",
  }).toString();
  return { url: url.href, pending };
};

/** The token endpoint's request: a Server App proves who it is with its secret, a Browser App only names itself. */
const tokenRequest = ({ pending, code, clientSecret, secretIn }) => {
  const headers = { "content-type": "application/x-www-form-urlencoded" };
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier,
  });
  if (clientSecret && secretIn === "header") {
    headers.authorization = `Basic ${btoa(`${encodeURIComponent(pending.clientId)}:${encodeURIComponent(clientSecret)}`)}`;
  } else {
    body.set("client_id", pending.clientId);
    if (clientSecret) body.set("client_secret", clientSecret);
  }
  return { method: "POST", headers, body };
};

/** A token's claims, once its signature, issuer, audience and expiry check out. */
const verifyToken = async (token, { metadata, clientId }) => {
  const invalid = (why) => new SignInError("invalid_response", why);
  const parts = String(token).split(".");
  let head, body, signature;
  try {
    [head, body] = parts.slice(0, 2).map((part) => JSON.parse(new TextDecoder().decode(fromBase64url(part))));
    signature = fromBase64url(parts[2]);
  } catch {
    throw invalid("That isn't a signed token.");
  }
  // Never the algorithm the token asks for: only the one Konvert signs with.
  if (head?.alg !== "RS256") throw invalid("The token isn't signed with RS256.");
  const { keys } = await getJson(metadata.jwks_uri);
  const jwk = keys.find((key) => key.kid === head.kid && key.kty === "RSA");
  if (!jwk) throw invalid("The token isn't signed with one of Konvert's keys.");
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, algorithm, false, ["verify"]);
  const signed = bytes(`${parts[0]}.${parts[1]}`);
  if (!(await crypto.subtle.verify(algorithm.name, key, signature, signed))) {
    throw invalid("The token's signature is wrong.");
  }
  const now = Date.now() / 1000;
  if (body.iss !== metadata.issuer) throw invalid("The token is from another issuer.");
  if (body.aud !== clientId) throw invalid("The token is for another app.");
  if (!(body.exp > now - CLOCK_SKEW_SECONDS)) throw invalid("The token has expired.");
  if (!(body.iat < now + CLOCK_SKEW_SECONDS))
    throw invalid("The token is from the future. Check this machine's clock.");
  return { head, claims: body };
};

/**
 * Step 2: the browser came back to the redirect URI with `query`. Checks that it answers the sign-in in `pending`,
 * swaps the code for tokens, and checks the ID token. The user is `claims.sub`.
 *
 * `clientSecret` and `secretIn` ("header" or "body") are a Server App's. `onStep` hears the name of each step done.
 */
export const finishSignIn = async ({ query, pending, clientSecret, secretIn = "header", onStep = () => {} }) => {
  if (!pending || query.get("state") !== pending.state) {
    throw new SignInError("invalid_response", "This browser didn't start that sign-in, or it was already finished.");
  }
  if (query.get("iss") !== pending.issuer) {
    throw new SignInError("invalid_response", "The answer is from another issuer.");
  }
  if (query.get("error")) throw new SignInError(query.get("error"), query.get("error_description"));
  onStep("answer");

  const metadata = await discover(pending.issuer);
  const code = query.get("code") ?? "";
  const tokens = await getJson(metadata.token_endpoint, tokenRequest({ pending, code, clientSecret, secretIn }));
  onStep("tokens");

  const { claims } = await verifyToken(tokens.id_token, { metadata, clientId: pending.clientId });
  if (claims.nonce !== pending.nonce)
    throw new SignInError("invalid_response", "The ID token answers another sign-in.");
  onStep("id_token");

  // Only needed for claims the admin chose to send here. The ID token has the rest.
  const userinfo = await getJson(metadata.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  if (userinfo.sub !== claims.sub) throw new SignInError("invalid_response", "Userinfo is about another user.");
  onStep("userinfo");
  return { claims, userinfo, scope: tokens.scope };
};

/**
 * A back-channel logout token's claims: Konvert POSTs one to a Server App's Back-Channel Logout URI when the portal
 * session someone signed in from ends. End the session whose ID token had the same `sid`.
 */
export const readLogoutToken = async (token, { issuer, clientId }) => {
  const { head, claims } = await verifyToken(token, { metadata: await discover(issuer), clientId });
  const isLogout =
    head.typ === "logout+jwt" &&
    typeof claims.events?.["http://schemas.openid.net/event/backchannel-logout"] === "object" &&
    claims.nonce === undefined &&
    typeof claims.sid === "string";
  // Without this an ID token, which is signed the same way, would pass for a logout.
  if (!isLogout) throw new SignInError("invalid_response", "That isn't a logout token.");
  return claims;
};
