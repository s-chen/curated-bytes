import { useSyncExternalStore } from 'react'
import type { NewsItem } from './App.tsx'
import { isSafeUrl, parseImportedItem, timeOrNull } from './news.ts'

const KEY = 'curatedbytes:saved'

/** A story saved for later. The item is copied, so it outlives its week in news.json. */
export interface SavedItem {
  item: NewsItem
  /** ISO 8601. */
  saved_at: string
}

const EMPTY: SavedItem[] = []
let cache: { raw: string | null; saved: SavedItem[] } | undefined
const listeners = new Set<() => void>()

function isSaved(entry: unknown): entry is SavedItem {
  if (typeof entry !== 'object' || entry === null) return false
  const { item, saved_at } = entry as Record<string, unknown>
  if (typeof saved_at !== 'string' || typeof item !== 'object' || item === null) return false
  const { id, title, url } = item as Record<string, unknown>
  return typeof id === 'string' && typeof title === 'string' && isSafeUrl(url)
}

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** Newest saved first. Stable between changes, as `useSyncExternalStore` requires. */
function getSnapshot(): SavedItem[] {
  const raw = readRaw()
  if (cache?.raw === raw) return cache.saved
  let saved = EMPTY
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) saved = parsed.filter(isSaved)
  } catch {
    // Corrupt value: treat as nothing saved, and overwrite it on the next save.
  }
  cache = { raw, saved }
  return saved
}

/** Returns whether it was stored. If not, the old value is still there. */
function write(saved: SavedItem[]): boolean {
  let stored = true
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Storage unavailable (private mode, quota): saving can't persist.
    stored = false
  }
  listeners.forEach((listener) => listener())
  return stored
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Other tabs: the storage event only fires for changes made elsewhere.
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

/**
 * Ask the browser not to clear this site's storage when it frees space. Browsers decide for
 * themselves (Chrome grants it to sites you use, Firefox and Safari may ask), so it's
 * requested on a save, a user gesture, and failure just leaves storage best-effort.
 */
function requestPersistence() {
  navigator.storage?.persist?.().catch(() => {})
}

export function toggleSaved(item: NewsItem, now = new Date()) {
  const saved = getSnapshot()
  if (saved.some((s) => s.item.id === item.id)) {
    write(saved.filter((s) => s.item.id !== item.id))
  } else {
    write([{ item, saved_at: now.toISOString() }, ...saved])
    requestPersistence()
  }
}

export function removeSaved(id: string) {
  write(getSnapshot().filter((s) => s.item.id !== id))
}

/** Raise when the format changes in a way older versions of the site can't read. */
const EXPORT_VERSION = 1

/** Every saved story as a file to import in another browser. The name has today's local date. */
export function exportSaved(now = new Date()): { name: string; text: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const file = {
    app: 'curatedbytes',
    kind: 'saved',
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    saved: getSnapshot(),
  }
  return { name: `curatedbytes-saved-${date}.json`, text: JSON.stringify(file, null, 2) }
}

export type ImportResult =
  | { ok: true; added: number; existing: number; skipped: number }
  | { ok: false; error: 'not-an-export' | 'newer-version' | 'not-stored' }

/** The entries of an exported file, still unchecked, or why it can't be used. */
function parseExport(text: string): unknown[] | 'not-an-export' | 'newer-version' {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return 'not-an-export'
  }
  const { app, kind, version, saved } = (data ?? {}) as Record<string, unknown>
  if (app !== 'curatedbytes' || kind !== 'saved') return 'not-an-export'
  if (typeof version === 'number' && version > EXPORT_VERSION) return 'newer-version'
  return version === EXPORT_VERSION && Array.isArray(saved) ? saved : 'not-an-export'
}

/** Add the entries `current` doesn't have. Stories already saved stay as they are. */
export function mergeSaved(current: SavedItem[], entries: unknown[]) {
  const merged = [...current]
  const ids = new Set(current.map((s) => s.item.id))
  let skipped = 0
  for (const entry of entries) {
    const { item, saved_at } = (entry ?? {}) as Record<string, unknown>
    const story = parseImportedItem(item)
    const savedAt = timeOrNull(saved_at)
    if (!story || !savedAt) {
      skipped++
    } else if (!ids.has(story.id)) {
      ids.add(story.id)
      merged.push({ item: story, saved_at: savedAt })
    }
  }
  const added = merged.length - current.length
  // Newest first. Ties keep their order, so a file imported into an empty browser keeps its own.
  merged.sort((a, b) => (Date.parse(b.saved_at) || 0) - (Date.parse(a.saved_at) || 0))
  return { saved: merged, added, existing: entries.length - added - skipped, skipped }
}

/** Merge an exported file into the stories saved here. On an error, nothing changes. */
export function importSaved(text: string): ImportResult {
  const entries = parseExport(text)
  if (typeof entries === 'string') return { ok: false, error: entries }
  const { saved, added, existing, skipped } = mergeSaved(getSnapshot(), entries)
  if (added > 0) {
    if (!write(saved)) return { ok: false, error: 'not-stored' }
    requestPersistence()
  }
  return { ok: true, added, existing, skipped }
}

/** Stories saved in this browser, newest saved first. Kept until removed. */
export function useSaved(): SavedItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY)
}

/** Whether one story is saved. A boolean snapshot, so only that story re-renders on a change. */
export function useIsSaved(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getSnapshot().some((s) => s.item.id === id),
    () => false,
  )
}
