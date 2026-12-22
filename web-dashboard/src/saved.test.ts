import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportSaved, importSaved, mergeSaved, parseExport, useSaved, type SavedItem } from './saved.ts'
import { makeItem } from './test-utils.ts'

const entry = (id: string, saved_at: string): SavedItem => ({
  item: makeItem(id, '2026-10-01T09:00:00Z'),
  saved_at,
})
const NEW = entry('new', '2026-10-03T09:00:00Z')
const MID = entry('mid', '2026-10-02T09:00:00Z')
const OLD = entry('old', '2026-10-01T09:00:00Z')

const exported = (overrides = {}) =>
  JSON.stringify({ app: 'curatedbytes', kind: 'saved', version: 1, saved: [NEW], ...overrides })

describe('parseExport', () => {
  it('returns the entries of an exported file', () => {
    expect(parseExport(exported())).toEqual([NEW])
  })

  it.each([
    ['text that is not JSON', 'hello'],
    ['an empty file', ''],
    ['null', 'null'],
    ['unrelated JSON', '{"items": []}'],
    ['a bare list of stories', JSON.stringify([NEW])],
    ['another app', exported({ app: 'other' })],
    ['another kind of file', exported({ kind: 'settings' })],
    ['no version', exported({ version: undefined })],
    ['no list of stories', exported({ saved: 'x' })],
  ])('refuses %s', (_, text) => {
    expect(parseExport(text)).toBe('not-an-export')
  })

  it('tells a newer version from a wrong file, even if its list has changed', () => {
    expect(parseExport(exported({ version: 2, saved: {} }))).toBe('newer-version')
  })
})

describe('mergeSaved', () => {
  it('adds every story to an empty list, in the order of the file', () => {
    const tied = { ...entry('tied', NEW.saved_at) }
    expect(mergeSaved([], [NEW, tied, OLD])).toEqual({
      saved: [NEW, tied, OLD],
      added: 3,
      existing: 0,
      skipped: 0,
    })
  })

  it('slots new stories in by saved date, newest first', () => {
    expect(mergeSaved([NEW, OLD], [MID]).saved).toEqual([NEW, MID, OLD])
  })

  it('leaves a story saved in both as it is here', () => {
    const theirs = { item: { ...NEW.item, title: 'Changed' }, saved_at: '2026-09-01T09:00:00Z' }
    expect(mergeSaved([NEW, OLD], [theirs])).toEqual({
      saved: [NEW, OLD],
      added: 0,
      existing: 1,
      skipped: 0,
    })
  })

  it('skips entries it cannot use and adds the rest', () => {
    const unsafe = { ...MID, item: { ...MID.item, url: 'javascript:alert(1)' } }
    const undated = { ...MID, saved_at: 'soon' }
    expect(mergeSaved([NEW], [unsafe, undated, null, 'text', OLD])).toEqual({
      saved: [NEW, OLD],
      added: 1,
      existing: 0,
      skipped: 4,
    })
  })

  it('adds a story listed twice in a file once', () => {
    expect(mergeSaved([], [NEW, NEW])).toMatchObject({ saved: [NEW], added: 1 })
  })

  it('adds nothing when the same entries are merged again', () => {
    const once = mergeSaved([OLD], [NEW, MID]).saved
    expect(mergeSaved(once, [NEW, MID])).toEqual({ saved: once, added: 0, existing: 2, skipped: 0 })
  })
})

describe('importSaved and exportSaved', () => {
  const KEY = 'curatedbytes:saved'
  const store = (saved: SavedItem[]) => localStorage.setItem(KEY, JSON.stringify(saved))
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown

  beforeEach(() => localStorage.clear())
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('stores and shows the merged list', () => {
    store([OLD])
    const { result } = renderHook(useSaved)
    act(() => {
      expect(importSaved(exported())).toEqual({ added: 1, existing: 0, skipped: 0 })
    })
    expect(stored()).toEqual([NEW, OLD])
    expect(result.current).toEqual([NEW, OLD])
  })

  it('asks the browser to keep the storage once something was added', () => {
    const persist = vi.fn(async () => true)
    vi.stubGlobal('navigator', { ...navigator, storage: { persist } })
    importSaved('not a file')
    expect(persist).not.toHaveBeenCalled()
    importSaved(exported())
    expect(persist).toHaveBeenCalledOnce()
  })

  it.each([
    ['a wrong file', 'hello', 'not-an-export'],
    ['a newer version', exported({ version: 2 }), 'newer-version'],
  ])('changes nothing for %s', (_, text, error) => {
    store([OLD])
    expect(importSaved(text)).toBe(error)
    expect(stored()).toEqual([OLD])
  })

  it('changes nothing when the browser refuses to store the list', () => {
    store([OLD])
    const { result } = renderHook(useSaved)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError')
    })
    act(() => {
      expect(importSaved(exported())).toBe('not-stored')
    })
    expect(stored()).toEqual([OLD])
    expect(result.current).toEqual([OLD])
  })

  it('names the file by the local date', () => {
    expect(exportSaved(new Date(2026, 0, 5, 23, 59)).name).toBe('curatedbytes-saved-2026-01-05.json')
  })

  it('carries every story to an empty browser unchanged', () => {
    // Every field set, so one added to NewsItem but not to the import check fails here.
    const complete: SavedItem = {
      item: makeItem('complete', '2026-10-01T09:00:00Z', {
        summary: 'S',
        discussion_url: 'https://lobste.rs/s/abc',
        points: 90,
        comments: 7,
        engineering: true,
        blog: true,
        importance: 5,
      }),
      saved_at: NEW.saved_at,
    }
    store([complete, NEW, OLD])
    const { text } = exportSaved()
    expect(stored()).toEqual([complete, NEW, OLD])

    localStorage.clear()
    expect(importSaved(text)).toEqual({ added: 3, existing: 0, skipped: 0 })
    expect(stored()).toEqual([complete, NEW, OLD])
  })
})
