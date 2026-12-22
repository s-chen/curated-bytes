# Tasks

Run the dashboard checks with `docker compose run --rm dashboard npm test`, and the same with `npm run lint` and `npm run build`. Rebuild the image first if dependencies changed.

## Task 1: Check and merge an imported file

Files: `web-dashboard/src/news.ts`, `web-dashboard/src/saved.ts`, `web-dashboard/src/news.test.ts`, new `web-dashboard/src/saved.test.ts`.
Proves: "Imported stories are checked", "Import merges saved stories", and the wrong-file and newer-format scenarios.

- [x] 1.1 Add the strict story check to `news.ts`, and verify with tests for each required field missing or invalid, an unsafe discussion link, a non-text summary, an invalid publish date and an unknown field
- [x] 1.2 Add file parsing to `saved.ts` that tells "not an export" from "newer version", and verify with tests for text that isn't JSON, unrelated JSON and version 2
- [x] 1.3 Add the merge function with its three counts, and verify with tests for an empty list, a story saved in both, order, a duplicate inside the file and importing twice

## Task 2: Store and export

Files: `web-dashboard/src/saved.ts`, `web-dashboard/src/saved.test.ts`.
Proves: "Export saved stories" (file contents and name) and "Storage is full or unavailable".

- [x] 2.1 Make `write()` return whether it worked and add the import function that uses it, and verify with a test where `setItem` throws: the result is an error, and the stored value and shown list are unchanged
- [x] 2.2 Add the function that builds the export file and its dated name, and verify with a round-trip test that exports a story with every field set, imports it into an empty browser and compares the two lists

## Task 3: Saved tab buttons and messages

Files: `web-dashboard/src/NewsTab.tsx`, `web-dashboard/src/App.test.tsx`, `AGENTS.md`.
Proves: "Import reports its result", "Nothing to export", "Exporting", and Import being offered when nothing is saved.

- [ ] 3.1 Add Export and Import to the Saved tab, with only Import when nothing is saved, and verify with tests for both states and for Export starting a download
- [ ] 3.2 Show the result or error in a `role="status"` line that stays when the tab changes from empty to filled, and verify with tests for a mixed result, a wrong file and choosing the same file twice
- [ ] 3.3 Update the Saved entry in `AGENTS.md`, and verify it covers export, import and merging

## Task 4: Whole-site check

- [ ] 4.1 Run the full dashboard tests, lint and build, and verify all pass
- [ ] 4.2 In a real browser, export, clear the site's data, import the file and reload, and verify the same stories, saved dates and order return

## Workflow follow-up

- After release, the user tests Export and Import on an iPhone, in Safari and in the Home Screen app. If the Home Screen app can't download, plan the share sheet as a new change.
- Archive the change once it is merged.
