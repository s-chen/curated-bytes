import { describe, expect, it } from 'vitest'
import { mergeSaved, parseExport, type SavedItem } from './saved.ts'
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
