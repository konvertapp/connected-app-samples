// The test page's redirect URI: hands Konvert's answer to the tab that started the sign-in, which alone can use it.
const answer = location.search.slice(1);
const state = new URLSearchParams(answer).get("state");
// Out of the address bar and the history: it holds the code.
history.replaceState(null, "", location.pathname);

const message = document.getElementById("message");
const channel = new BroadcastChannel("connected-app-test");
const nobody = setTimeout(() => {
  message.textContent =
    "The tab that started this sign-in is closed, or was reloaded. Open the test page and start again.";
}, 3000);
channel.addEventListener("message", ({ data }) => {
  if (!state || data?.taken !== state) return;
  clearTimeout(nobody);
  message.textContent = "Done. The result is in the tab you started from, and you can close this one.";
  window.close();
});
channel.postMessage({ answer });
