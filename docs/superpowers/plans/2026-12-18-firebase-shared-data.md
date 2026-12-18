# Shared data on GitHub Pages (Firebase) — plan

**Goal:** the GitHub Pages site shows one shared squad to everyone; only the coach, signed in with Google, can change it.

**Decisions (Claude's call, Agnelo said go ahead):** only the coach edits; visitors need no account and see a view-only page. The coach is identified in the database rules by Google email, which stays out of this public repo (`firestore.rules` holds a placeholder).

**Architecture:** `site/firebase-db.js` adapts the Firestore web SDK to the same small `db` interface `store.js` already uses (doc/collection, set, update, delete, onSnapshot), with the SDK passed in so it is testable in Node. `site/firebase-connect.js` loads Firebase 13.5.1 from gstatic and wires auth. `app.js` uses Firebase only on `agzzgaara.github.io` (or `?backend=firebase` for tests); on claude.ai it keeps the artifact database; elsewhere, localStorage.

## Tasks
1. **Adapter (TDD, Node):** doc snapshots expose `exists` as a boolean; `update` merges via `setDoc(..., {merge: true})` so one player's availability never overwrites another's; Firestore `permission-denied` maps to `invalid_argument`, which the store already treats as read-only; collection snapshots keep ids, data and metadata.
2. **Store (TDD):** `setEditable(on, note)` switches read-only on and off.
3. **App:** coach sign-in/sign-out button; view-only visitors get no forms or edit buttons; a non-coach who signs in and tries to save sees "You can view this squad but not change it."
4. **Browser check:** a pretend Firebase served in place of gstatic; checks visitor view, sign-in, saving to `players/<id>`, merged availability, refused writes, no console errors. Earlier checks still pass.
5. **Ship:** push; Actions tests then deploys; hand over `firestore.rules` for the console.

## Review focus
- Firebase fails to load (offline, blocked): page falls back to this-browser mode with a note, never a blank page.
- Sign-in popup blocked or closed: the page stays view-only with a short message.
- Rules still in production (deny-all) mode: the page loads with an empty squad and the connection note, no crash.
