// Skills.tsx — the entry the navigation lazy-loads.
//
// The rules, the types, the scanner, the diff, the windows and the author form
// used to be re-exported from here, because they lived in `page.tsx` and there
// was nowhere else for another surface to read them from. They live in
// `lib/skills.ts` now (V2-3e-3), which both shells read, and the author form is
// the shared dialog in `components/v2/fleet/skills-dialogs.tsx` — so this file
// exports the one thing a lazy route needs.
export { Skills } from "./page";
