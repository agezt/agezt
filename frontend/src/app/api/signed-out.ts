// The two moments the key to the console changes while a page is open.
//
// A restart makes a new token and forgets every password session, so a page that was open
// is a stranger to the AGEZT that comes back. The event stream notices it first, because
// it is the one connection that must be opened again. The lock in front of the app
// (features/auth) listens for that, and tells the stream when there is a key again.

const signal = new EventTarget();

function listen(name: string, fn: () => void): () => void {
  signal.addEventListener(name, fn);
  return () => signal.removeEventListener(name, fn);
}

/** tellSignedOut says that the console refused this page's key. */
export const tellSignedOut = () => void signal.dispatchEvent(new Event("out"));
export const onSignedOut = (fn: () => void) => listen("out", fn);

/** tellSignedIn says that this page has a key again. */
export const tellSignedIn = () => void signal.dispatchEvent(new Event("in"));
export const onSignedIn = (fn: () => void) => listen("in", fn);
