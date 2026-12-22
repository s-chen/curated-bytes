import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportSaved, importSaved, mergeSaved, type SavedItem } from './saved.ts'
import { NOW, makeItem } from './test-utils.ts'

const KEY = 'curatedbytes:saved'
const entry = (id: string, saved_at: string): SavedItem => ({
  item: makeItem(id, '2026-10-01T09:00:00Z'),
  saved_at,
})
const A = entry('a', '2026-10-03T09:00:00Z')
const B = entry('b', '2026-10-02T09:00:00Z')
const C = entry('c', '2026-10-01T09:00:00Z')

const store = (saved: SavedItem[]) => localStorage.setItem(KEY, JSON.stringify(saved))
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedItem[]
const file = (saved: unknown[], overrides = {}) =>
  JSON.stringify({ app: 'curatedbytes', kind: 'saved', version: 1, saved, ...overrides })

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('mergeSaved', () => {
  it('adds new stories in order of saved date and leaves saved ones alone', () => {
    const later = { ...B, saved_at: '2026-10-03T11:00:00Z' }
    expect(mergeSaved([A, C], [later, { ...A, saved_at: '2026-09-01T09:00:00Z' }])).toEqual({
      saved: [later, A, C],
      added: 1,
      existing: 1,
      skipped: 0,
    })
    expect(mergeSaved([A, C], [B]).saved).toEqual([A, B, C])
  })

  it('skips unusable stories and imports the rest', () => {
    const unsafe = { ...B, item: { ...B.item, url: 'javascript:alert(1)' } }
    const undated = { ...B, saved_at: 'soon' }
    expect(mergeSaved([], [unsafe, undated, null, 'junk', C])).toEqual({
      saved: [C],
      added: 1,
      existing: 0,
      skipped: 4,
    })
  })

  it('adds a story listed twice only once', () => {
    expect(mergeSaved([], [A, A])).toMatchObject({ saved: [A], added: 1, existing: 1 })
  })
})

describe('exportSaved and importSaved', () => {
  it('names the file by date and leaves the saved list alone', () => {
    store([A, B])
    const { name, text } = exportSaved(NOW)
    expect(name).toBe('curatedbytes-saved-2026-10-03.json')
    expect(JSON.parse(text)).toEqual({
      app: 'curatedbytes',
      kind: 'saved',
      version: 1,
      exported_at: NOW.toISOString(),
      saved: [A, B],
    })
    expect(stored()).toEqual([A, B])
  })

  it('carries the whole list to an empty browser, and adds nothing the second time', () => {
    // Every field set, so a field added to NewsItem but not to the import check shows up here.
    const full = {
      item: makeItem('full', '2026-10-01T09:00:00Z', {
        summary: 'S',
        discussion_url: 'https://lobste.rs/s/abc',
        points: 90,
        comments: 7,
        engineering: true,
        blog: true,
        importance: 5,
      }),
      saved_at: A.saved_at,
    }
    store([full, A, B])
    const { text } = exportSaved(NOW)
    localStorage.clear()

    expect(importSaved(text)).toEqual({ ok: true, added: 3, existing: 0, skipped: 0 })
    expect(stored()).toEqual([full, A, B])
    expect(importSaved(text)).toEqual({ ok: true, added: 0, existing: 3, skipped: 0 })
    expect(stored()).toEqual([full, A, B])
  })

  it.each([
    ['text that is not JSON', 'hello', 'not-an-export'],
    ['null', 'null', 'not-an-export'],
    ['unrelated JSON', '{"items": []}', 'not-an-export'],
    ['a bare list', JSON.stringify([A]), 'not-an-export'],
    ['no stories', file([], { saved: 'x' }), 'not-an-export'],
    ['no version', file([A], { version: undefined }), 'not-an-export'],
    ['a newer version', file([A], { version: 2 }), 'newer-version'],
  ])('changes nothing for %s', (_, text, error) => {
    store([B])
    expect(importSaved(text)).toEqual({ ok: false, error })
    expect(stored()).toEqual([B])
  })

  it('changes nothing when the browser refuses to store the list', () => {
    store([B])
    vi.stubGlobal('localStorage', {
      getItem: () => JSON.stringify([B]),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    })
    expect(importSaved(file([A]))).toEqual({ ok: false, error: 'not-stored' })
    vi.unstubAllGlobals()
    expect(stored()).toEqual([B])
  })
})
