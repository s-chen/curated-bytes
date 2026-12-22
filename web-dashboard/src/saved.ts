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

/** Whether the list was stored. If not, the previous one still is. */
function write(saved: SavedItem[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // Storage unavailable (private mode, quota): saving can't persist.
    return false
  }
  listeners.forEach((listener) => listener())
  return true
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

/** Raise when a change to the file would stop older versions of the site reading it. */
const EXPORT_VERSION = 1

export type ExportError = 'not-an-export' | 'newer-version'

/** The entries of an exported file, not yet checked, or why the file can't be used. */
export function parseExport(text: string): unknown[] | ExportError {
  let file: Record<string, unknown>
  try {
    file = (JSON.parse(text) ?? {}) as Record<string, unknown>
  } catch {
    return 'not-an-export'
  }
  if (file.app !== 'curatedbytes' || file.kind !== 'saved') return 'not-an-export'
  if (typeof file.version === 'number' && file.version > EXPORT_VERSION) return 'newer-version'
  if (file.version !== EXPORT_VERSION || !Array.isArray(file.saved)) return 'not-an-export'
  return file.saved
}

const savedTime = (entry: SavedItem) => Date.parse(entry.saved_at) || 0

/**
 * Add the entries of an exported file to `current`, newest saved first. A story already saved
 * stays as it is. `existing` counts those, and repeats within the file.
 */
export function mergeSaved(current: SavedItem[], entries: unknown[]) {
  const saved = [...current]
  const ids = new Set(current.map((s) => s.item.id))
  let existing = 0
  let skipped = 0
  for (const entry of entries) {
    const { item, saved_at } = (entry ?? {}) as Record<string, unknown>
    const story = parseImportedItem(item)
    const time = timeOrNull(saved_at)
    if (!story || !time) {
      skipped += 1
    } else if (ids.has(story.id)) {
      existing += 1
    } else {
      ids.add(story.id)
      saved.push({ item: story, saved_at: time })
    }
  }
  saved.sort((a, b) => savedTime(b) - savedTime(a))
  return { saved, added: saved.length - current.length, existing, skipped }
}

/** Every saved story as a file for another browser, named by today's date. */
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
  | { added: number; existing: number; skipped: number }
  | ExportError
  | 'not-stored'

/** Merge an exported file into the stories saved here. On an error, nothing changes. */
export function importSaved(text: string): ImportResult {
  const entries = parseExport(text)
  if (typeof entries === 'string') return entries
  const { saved, ...counts } = mergeSaved(getSnapshot(), entries)
  if (counts.added > 0) {
    if (!write(saved)) return 'not-stored'
    requestPersistence()
  }
  return counts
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
