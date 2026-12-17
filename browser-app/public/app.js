// A Browser App: it runs only in the browser, so it has no client secret. Run it with `npm run browser-app`.
import { CLIENT_ID, ISSUER } from "./config.js";
import { finishSignIn, startSignIn } from "./oidc.js";

const REDIRECT_URI = `${location.origin}/callback`;
/** This tab's sign-in under way. sessionStorage survives the trip to Konvert and back, and no other tab reads it. */
const PENDING = "konvert-sign-in";

const $ = (id) => document.getElementById(id);
const show = (status, { signedIn = false, detail } = {}) => {
  $("status").textContent = status;
  $("sign-in").hidden = signedIn;
  $("sign-out").hidden = !signedIn;
  $("detail").hidden = !detail;
  $("detail").textContent = detail ?? "";
};
const failed = (error) => show("The sign-in failed.", { detail: error.message });

const signIn = async () => {
  if (!CLIENT_ID) throw new Error("Put the app's client ID in browser-app/public/config.js.");
  const { url, pending } = await startSignIn({
    issuer: ISSUER,
    clientId: CLIENT_ID,
    redirectUri: REDIRECT_URI,
    scope: "openid profile email",
  });
  sessionStorage.setItem(PENDING, JSON.stringify(pending));
  location.assign(url);
};

const finish = async () => {
  const query = new URLSearchParams(location.search);
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? "null");
  sessionStorage.removeItem(PENDING);
  // The code is spent: take it out of the address bar and the history.
  history.replaceState(null, "", "/");
  const user = await finishSignIn({ query, pending });
  // Kept in memory alone, so a reload forgets it. Signing in again is silent while the user's portal session lasts.
  show(`Signed in as ${user.claims.name ?? user.claims.sub}.`, {
    signedIn: true,
    detail: JSON.stringify(user, null, 2),
  });
};

$("sign-in").addEventListener("click", () => signIn().catch(failed));
$("sign-out").addEventListener("click", () => show("You're signed out."));

if (location.pathname === "/callback") finish().catch(failed);
else if (location.pathname === "/login") {
  // The app's Sign-in URL: Konvert sends people here with `iss` naming itself.
  const iss = new URLSearchParams(location.search).get("iss");
  if (iss === null || iss === ISSUER) signIn().catch(failed);
  else failed(new Error("That isn't this app's issuer."));
} else show("You're signed out.");
