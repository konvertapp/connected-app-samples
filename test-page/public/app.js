// The Connected Apps test page: a Browser App's whole sign-in, with nothing stored. The sign-in runs in a second tab, and
// this one keeps its `state`, `nonce` and PKCE verifier in memory until ./callback.js hands it the answer.
import { hintFor } from "./hints.js";
import { issuerProblem } from "./issuers.js";
import { finishSignIn, startSignIn } from "./oidc.js";

const REDIRECT_URI = `${location.origin}/callback`;
const STEPS = {
  answer: "Konvert sent the browser back with a code, from the right issuer and for this sign-in.",
  tokens: "The code was swapped for tokens.",
  id_token: "The ID token's signature, issuer, audience, expiry and nonce check out.",
  userinfo: "Userinfo answered, about the same user.",
};

/** Sign-ins under way, by `state`. */
const pending = new Map();
const $ = (id) => document.getElementById(id);

/** Everything shown goes in as text, never as markup. */
const element = (name, text) => Object.assign(document.createElement(name), { textContent: text });

const show = (status, message = "") => {
  $("result").hidden = false;
  $("status").textContent = status;
  $("message").textContent = message;
};
const clear = () => {
  $("steps").replaceChildren();
  $("claims").replaceChildren();
};
const failed = (error) => {
  // A browser says only "Failed to fetch" when an answer isn't for this page to read.
  const message = error.name === "SignInError" ? error.message : `This page couldn't reach Konvert: ${error.message}`;
  show("Sign-in Failed", [message, hintFor(error)].filter(Boolean).join(" — "));
};

const start = async (tab) => {
  const issuer = $("issuer").value.trim();
  const problem = issuerProblem(issuer);
  if (problem) throw Object.assign(new Error(problem), { name: "SignInError" });
  const { url, pending: started } = await startSignIn({
    issuer,
    clientId: $("client-id").value.trim(),
    redirectUri: REDIRECT_URI,
    scope: $("scope").value.trim(),
  });
  pending.set(started.state, started);
  tab.location.replace(url);
};

$("redirect-uri").textContent = REDIRECT_URI;
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  clear();
  // Opened in the click itself, or the browser blocks it.
  const tab = window.open("", "_blank");
  if (!tab)
    return show("Sign-in Failed", "The browser blocked the new tab. Allow pop-ups for this page and try again.");
  show(
    "Waiting for the Sign-in",
    "Finish signing in, in the other tab. If it stops at a page that says This App Can't Sign You In, the last lines there say what to fix: this page isn't told.",
  );
  return start(tab).catch((error) => {
    tab.close();
    failed(error);
  });
});

const channel = new BroadcastChannel("connected-app-test");
channel.addEventListener("message", async ({ data }) => {
  if (typeof data?.answer !== "string") return;
  const query = new URLSearchParams(data.answer);
  const state = query.get("state");
  // Another copy of this page started that one.
  if (!pending.has(state)) return;
  const signIn = pending.get(state);
  pending.delete(state);
  channel.postMessage({ taken: state });
  clear();
  try {
    const { claims, userinfo, scope } = await finishSignIn({
      query,
      pending: signIn,
      onStep: (step) => $("steps").append(element("li", STEPS[step])),
    });
    show("Signed In", "This is everything the app is sent about the user.");
    for (const [title, value] of [
      ["ID Token", JSON.stringify(claims, null, 2)],
      ["Userinfo", JSON.stringify(userinfo, null, 2)],
      ["Scopes Granted", scope],
    ]) {
      $("claims").append(element("h3", title), element("pre", value));
    }
  } catch (error) {
    failed(error);
  }
});
