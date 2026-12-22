# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `saved.ts` keeps `{ item, saved_at }[]` in `localStorage` under `curatedbytes:saved`, newest first. Each item is a full copy.
- Its reader checks only the ID, title and main link, because the site wrote the data itself. `write()` ignores storage errors.
- `normaliseItem` in `news.ts` cleans feed items, but passes other fields through as they are. In a hand-edited file, an invalid `published_at` would make `toISOString()` throw, and an object as `summary` would make React throw. Either would break the Saved tab on every visit, because the bad story would be stored.
- The site is static, and AGENTS.md rules out a backend and discourages new dependencies.

## Goals / Non-Goals

**Goals:**
- Nothing from a file reaches storage without passing one strict check.
- The stored format stays the same, so rolling back needs no clean-up.

**Non-Goals:**
- Repairing or migrating what is already stored.
- Stopping a reader from deliberately importing false stories. The file is theirs.

## Decisions

**The file is an object with a version, not the bare stored array.**
`{ "app": "curatedbytes", "kind": "saved", "version": 1, "exported_at": "...", "saved": [{ "item": {...}, "saved_at": "..." }] }`.
`app` and `kind` tell an export from any other JSON file, and `version` allows a clear message if the format changes. Dumping the stored value would be simpler, but neither would be possible.

**Import rebuilds each story field by field.**
A new function in `news.ts` returns a clean `NewsItem` or null, copying only known fields. `id`, `title`, `url`, `source_id` and `fetched_at` are required and must be valid. `source_name` falls back to `source_id`, `category` to `tech`, and other fields to null or false. Unknown fields are dropped. Reusing `normaliseItem` alone was considered and rejected for the reason in Context. The feed loader keeps its own check: tightening it is a separate change.

**The merge is one pure function, separate from storage.**
It takes the current list and the parsed file, and returns the new list and the three counts. Current stories go in first, so they win over copies in the file. The result is sorted by `saved_at`, newest first, and equal dates keep their order.

**`write()` reports whether it worked.**
`setItem` either replaces the value or throws and leaves the old one, so a failed import changes nothing. Existing callers ignore the result, as today. Import reads the list just before writing, so a change made in another tab beforehand is kept.

**Plain browser features for the file.**
Export uses a `Blob` and a temporary link with `download`. Import uses a hidden file input opened by a button, reset after each use so the same file can be chosen again. The File System Access API was rejected because Safari and Firefox don't support its file pickers.

**Importing asks for persistent storage,** as saving a story does, because it is also a user action that stores something worth keeping.

## Risks / Trade-offs

- [A download may not work from an iPhone Home Screen app, whose storage is separate from Safari's] → Export elsewhere is unaffected. The user tests this on a phone after release. If it fails, a follow-up change adds the share sheet.
- [A removed story comes back when an older file is imported] → Accepted: import is for occasional moves. Out of scope in the proposal.
- [A very large file could freeze the tab while it is read] → Accepted: browsers limit this storage to about 5 MB, so a genuine export is never much larger.
- [`NewsItem` gains a field later and the import check drops it] → The round-trip test compares a full story before and after, with every field set.

## Migration Plan

Merging to main deploys it. To roll back, revert the change. Saved stories, imported ones included, still work in the old version.
