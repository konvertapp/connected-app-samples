// What to check for each way a sign-in fails. The setup guide has the same table.
const HINTS = {
  invalid_client: "The app was disabled or deleted after the sign-in started. Ask the portal's admin.",
  invalid_request: "The request was missing something, which the message names. Every sign-in needs the openid scope.",
  invalid_grant: "The code was used already, or took more than a minute to come back. Try again.",
  invalid_scope: "The scopes must include openid, with one space between each.",
  login_required: "The user's session in the portal ended before the sign-in finished. Try again.",
  access_denied: "This user can't sign in to this app.",
  invalid_response: "The answer didn't pass this page's checks. If it happens again, tell Konvert.",
};

/** What to check, or an empty string. */
export const hintFor = ({ error, description }) => {
  // The sign-in came back here, so the redirect URI is the app's: only a Server App's origin is refused now.
  if (/^origin .* not allowed/.test(description)) {
    return "This is a Server App, and this page works with a Browser App only. Ask the portal's admin to add a Browser App to test with.";
  }
  return HINTS[error] ?? "";
};
