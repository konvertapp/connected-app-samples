// The only issuers this page talks to: today, Konvert's one. netlify.toml's connect-src lists the same, so the browser
// refuses any other even if this list were bypassed. test/test-page.test.js holds them together.
export const ISSUERS = ["https://auth.konvertapp.com/"];

/** What's wrong with an issuer someone typed, or null when it's Konvert's. */
export const issuerProblem = (issuer) => {
  if (ISSUERS.includes(issuer)) return null;
  if (ISSUERS.includes(`${issuer}/`)) return `The issuer ends with a slash: ${issuer}/`;
  return "That isn't one of Konvert's issuers, and this page works with no other. Copy it from the app's Setup Details.";
};
