# The Connected Apps test page

Static files for `https://connected-app-test.konvert.dev`, which is coming soon. Someone types an issuer, a Browser App's client ID and scopes, and
signs in; the page shows what the app is sent. It stores nothing, has no server, and talks only to Konvert.

- The issuer it accepts is in `public/issuers.js` and, for the browser to enforce, in `netlify.toml`'s `connect-src`. Change both:
  `npm test` fails if they differ.
- It takes a Browser App only. A Server App's secret must never be typed into a web page.

## Run it on this machine

From the folder above: `npm run test-page`, then open `http://localhost:3002`. The app needs the redirect URI
`http://localhost:3002/callback`.
