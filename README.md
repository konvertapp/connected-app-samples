# Konvert Connected App samples

Two small apps that sign in with Konvert, and the source of the Connected Apps test page. They use Node.js 22.1 or later and
nothing else: there are no packages to install.

| Folder        | What it is                                                                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server-app`  | A **Server App**: it has a server, which keeps a client secret. Most products are this kind.                                                                   |
| `browser-app` | A **Browser App**: it runs only in the browser, so it has no secret.                                                                                           |
| `test-page`   | The page at [connected-app-test.konvert.dev](https://connected-app-test.konvert.dev), which shows what a sign-in sends. See its [README](test-page/README.md). |

The [setup guide](https://docs.konvertapp.com/connected-apps-setup) explains each step. These are samples to read and try,
not a library: for your own product, use the OpenID Connect library your platform already has.

## Before you start

Check your version with `node -v`, download or clone this repository, and run every command below from its top folder.

You need a portal admin to add your app in Konvert, in **Settings > Connected Apps > Add App**, and to send you its Setup
Details. If they don't see Connected Apps there, they should ask Konvert. Ask for an app of its own for this, separate from
your live one.

The samples use Konvert's production issuer, `https://auth.konvertapp.com/`. If the Issuer in your Setup Details is another
one, use it instead, with its slash at the end: in `.env` for the Server App, and in `browser-app/public/config.js` for the
Browser App.

## Run the Server App

1. Ask the admin for a **Server App** with the redirect URI `http://localhost:3000/callback` and, if you like, the Sign-in
   URL `http://localhost:3000/login`.
2. Copy `.env.example` to `.env` and fill in the client ID and client secret. Git ignores `.env`: keep the secret there.
   If the app's Token Endpoint Authentication is In the Request Body, set `SERVER_APP_SECRET_IN=body`.
3. Run `npm run server-app`, open `http://localhost:3000` and sign in.

### Try back-channel logout

Konvert's servers call the app for this, so it needs a public https address, such as a tunnel's:

1. Set `SERVER_APP_URL` in `.env` to that address, with no slash at the end, and start the app again.
2. Ask the admin to add `<that address>/callback` to the app's Redirect URIs, and to set its Back-Channel Logout URI to
   `<that address>/backchannel-logout`.
3. Open the app at that address and sign in. Then sign out of the portal, and reload the app: you're signed out there too.

Some portals don't send this yet. If nothing arrives, ask Konvert.

## Run the Browser App

1. Ask the admin for a **Browser App** with the redirect URI `http://localhost:3001/callback` and, if you like, the Sign-in
   URL `http://localhost:3001/login`.
2. Put the client ID in `browser-app/public/config.js`. It isn't a secret.
3. Run `npm run browser-app`, open `http://localhost:3001` and sign in.

## Use another port

Set `SERVER_APP_PORT` in `.env` for the Server App. For the others, set it in the environment: `BROWSER_APP_PORT` or
`TEST_PAGE_PORT`. The app's redirect URI in Konvert has to change with it.

## What to read

- `server-app/oidc.js` is the whole sign-in, with the checks on what comes back. The other two apps have the same file: copy
  it over theirs when you change it.
- `server-app/server.js` is where a real app differs: it keeps its sessions in memory, so they end when it stops. It listens
  on this machine only.
- `npm test` runs the checks against a stand-in for Konvert.

Never commit a client secret. If one gets out, ask the portal's admin to choose **Rotate Secret** and then **End Old
Secret**: after a rotation alone, the old one works for another 24 hours.

## License

[MIT](LICENSE).
