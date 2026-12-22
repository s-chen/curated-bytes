# Proposal

## Why

Saved stories live in one browser's storage. There is no way to back them up or take them to a new laptop or phone, and the site has no backend that could sync them.

## What Changes

- The Saved tab gets an **Export** button that downloads every saved story as a JSON file.
- The Saved tab gets an **Import** button, also shown when nothing is saved, that reads such a file.
- Import merges. It adds stories this browser doesn't have, and never removes or changes the ones it has.
- After an import, the tab says how many stories were added, already saved and skipped, or why the file couldn't be used.

Out of scope: syncing browsers, remembering removals (a story removed here comes back if an older file is imported), replacing the whole list, and importing from other apps.

## Capabilities

### New Capabilities

- `saved-stories`: keeping stories for later in the browser. This change adds only its export and import requirements. Saving, listing and removing already work and are not specified here.

### Modified Capabilities

None.

## Impact

- **Code:** `web-dashboard/src/saved.ts`, `news.ts` and `NewsTab.tsx`, with their tests.
- **Docs:** the Saved entry in `AGENTS.md`.
- **Not affected:** the scraper, `news.json`, the workflows, and the stored format of saved stories. No new dependency.
