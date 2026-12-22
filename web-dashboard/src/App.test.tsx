import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { NOW, feed, makeItem, stubFetch } from './test-utils.ts'

const ITEMS = [
  makeItem('rust', '2026-10-03T11:00:00Z', {
    title: 'Rust 2.0 released',
    url: 'https://blog.rust-lang.org/rust-2',
    source_id: 'lobsters',
    source_name: 'Lobsters',
    summary: 'A big release.',
  }),
  makeItem('gpu', '2026-10-02T15:00:00Z', {
    title: 'GPU prices fall',
    source_id: 'wired',
    source_name: 'Wired',
  }),
]

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  window.history.replaceState(null, '', '/')
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/**
 * Render the app and wait for the stubbed feed to load and React's effects to run. Finding a
 * story on the page isn't enough: effects (key handlers, the last visit) can run after it shows.
 */
async function renderApp() {
  render(<App />)
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const titles = () => screen.queryAllByRole('link').map((a) => a.textContent)

it('renders stories grouped by day with safe external links', async () => {
  stubFetch(feed(ITEMS, '2026-10-03T11:55:00Z'))
  await renderApp()

  const link = await screen.findByRole('link', { name: 'Rust 2.0 released' })
  expect(link).toHaveProperty('href', 'https://blog.rust-lang.org/rust-2')
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  expect(screen.getByText(/Lobsters · blog\.rust-lang\.org/)).toBeTruthy()
  expect(screen.getByText('1h ago')).toBeTruthy()

  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Today',
    'Yesterday',
  ])
  expect(screen.getByText('5m ago')).toBeTruthy()
  expect(screen.queryByText(/Stale/)).toBeNull()
})

it('filters by search text and by source', async () => {
  stubFetch(feed(ITEMS))
  await renderApp()
  await screen.findByRole('link', { name: 'Rust 2.0 released' })

  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter headlines' }), {
    target: { value: 'gpu' },
  })
  expect(titles()).toEqual(['GPU prices fall'])
  expect(screen.getByText('1 of 2 stories')).toBeTruthy()

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
  const lobsters = screen.getByRole('button', { name: /Lobsters/ })
  fireEvent.click(lobsters)
  expect(lobsters.getAttribute('aria-pressed')).toBe('true')
  expect(titles()).toEqual(['Rust 2.0 released'])

  fireEvent.click(screen.getByRole('button', { name: 'All' }))
  expect(titles()).toHaveLength(2)

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing matches' } })
  expect(screen.getByText('No stories match.')).toBeTruthy()
})

it('shows nothing as new on a first visit, then remembers the visit', async () => {
  stubFetch(feed(ITEMS, '2026-10-03T11:55:00Z'))
  await renderApp()
  await screen.findByRole('link', { name: 'Rust 2.0 released' })

  expect(screen.queryByText(/new since your last visit/)).toBeNull()
  expect(document.title).toBe('CuratedBytes')
  expect(localStorage.getItem('curatedbytes:lastVisit')).toBe('2026-10-03T11:55:00Z')
})

it('lists stories fetched since the last visit first and counts them in the title', async () => {
  localStorage.setItem('curatedbytes:lastVisit', '2026-10-03T10:00:00Z')
  const items = [
    { ...ITEMS[0], fetched_at: '2026-10-03T11:00:00Z' },
    // Published long ago but only just picked up: still new to the reader.
    makeItem('late', '2026-10-01T09:00:00Z', { title: 'Late arrival', fetched_at: '2026-10-03T11:00:00Z' }),
    { ...ITEMS[1], fetched_at: '2026-10-02T15:00:00Z' },
  ]
  stubFetch(feed(items, '2026-10-03T11:00:00Z'))
  await renderApp()

  const fresh = await screen.findByRole('region', { name: '2 new since your last visit' })
  expect(within(fresh).getAllByRole('link').map((a) => a.textContent)).toEqual([
    'Rust 2.0 released',
    'Late arrival',
  ])
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    '2 new since your last visit',
    'Yesterday',
  ])
  expect(document.title).toBe('(2) CuratedBytes')
  expect(localStorage.getItem('curatedbytes:lastVisit')).toBe('2026-10-03T11:00:00Z')
})

it('supports j/k to move, o to open, / to search and Esc to leave search', async () => {
  stubFetch(feed(ITEMS))
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  await renderApp()
  const [rust, gpu] = await screen.findAllByRole('link')

  fireEvent.keyDown(document.body, { key: 'j' })
  expect(document.activeElement).toBe(rust)
  fireEvent.keyDown(rust, { key: 'j' })
  expect(document.activeElement).toBe(gpu)
  fireEvent.keyDown(gpu, { key: 'j' })
  expect(document.activeElement).toBe(gpu)
  fireEvent.keyDown(gpu, { key: 'k' })
  expect(document.activeElement).toBe(rust)

  fireEvent.keyDown(rust, { key: 'o' })
  expect(open).toHaveBeenCalledWith('https://blog.rust-lang.org/rust-2', '_blank', 'noopener,noreferrer')

  fireEvent.keyDown(rust, { key: '/' })
  const search = screen.getByRole('searchbox')
  expect(document.activeElement).toBe(search)
  fireEvent.keyDown(search, { key: 'j' })
  expect(document.activeElement).toBe(search)
  fireEvent.keyDown(search, { key: 'Escape' })
  expect(document.activeElement).not.toBe(search)
})

it('shows top stories as cards and leaves them out of the list', async () => {
  const other = makeItem('other', '2026-10-03T10:00:00Z', { title: 'Unrelated story', source_id: 'hn', source_name: 'Hacker News' })
  const top = { id: 'rust', title: 'Rust 2.0 ships', summary: 'Everyone covered it.', why_it_matters: null, primary_url: null, first_shown: null, last_shown: null, item_ids: ['rust', 'gpu'] }
  stubFetch(feed([...ITEMS, other], NOW.toISOString(), [top]))
  await renderApp()

  const section = await screen.findByRole('region', { name: 'Top stories' })
  const lead = within(section).getByRole('link', { name: 'Rust 2.0 ships' })
  expect(lead).toHaveProperty('href', 'https://blog.rust-lang.org/rust-2')
  expect(within(section).getByText('Everyone covered it.')).toBeTruthy()
  expect(within(section).getByText('2 sources')).toBeTruthy()
  const coverage = within(within(section).getByRole('list', { name: 'Coverage' })).getAllByRole('link')
  expect(coverage.map((a) => a.textContent)).toEqual(['Lobsters', 'Wired'])

  expect(titles()).toEqual(['Rust 2.0 ships', 'Lobsters', 'Wired', 'Unrelated story'])

  // A single-source standout card names its source instead of a count.
  cleanup()
  const standout = { id: 'other', title: 'Unrelated story', summary: null, why_it_matters: null, primary_url: null, first_shown: null, last_shown: null, item_ids: ['other'] }
  stubFetch(feed([...ITEMS, other], NOW.toISOString(), [top, standout]))
  await renderApp()
  const cards = await screen.findByRole('region', { name: 'Top stories' })
  expect(within(cards).getByRole('link', { name: 'Unrelated story' })).toBeTruthy()
  expect(within(cards).getAllByText('Hacker News').length).toBeGreaterThan(0)
  expect(titles()).toEqual(['Rust 2.0 ships', 'Lobsters', 'Wired', 'Unrelated story', 'Hacker News'])

  // Filtering hides the cards and searches every story.
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'rust' } })
  expect(screen.queryByRole('region', { name: 'Top stories' })).toBeNull()
  expect(titles()).toEqual(['Rust 2.0 released'])
})

it('links to discussion threads and shows why a top story matters', async () => {
  const hn = makeItem('hn', '2026-10-03T11:00:00Z', {
    title: 'Kernel bug found',
    source_id: 'hacker-news',
    source_name: 'Hacker News',
    discussion_url: 'https://news.ycombinator.com/item?id=1',
    points: 312,
    comments: 145,
  })
  const lob = makeItem('lob', '2026-10-03T10:00:00Z', {
    title: 'Zig released',
    discussion_url: 'https://lobste.rs/s/abc',
  })
  const top = { id: 'rust', title: 'Rust ships', summary: null, why_it_matters: 'Upgrade your toolchain.', item_ids: ['rust', 'gpu'], primary_url: 'https://blog.rust-lang.org/2026/10/03/Rust-2.0.html', first_shown: null, last_shown: null }
  stubFetch(feed([...ITEMS, hn, lob], NOW.toISOString(), [top]))
  await renderApp()

  const thread = await screen.findByRole('link', { name: '312 points · 145 comments' })
  expect(thread).toHaveProperty('href', 'https://news.ycombinator.com/item?id=1')
  expect(screen.getByRole('link', { name: 'Discussion' })).toHaveProperty('href', 'https://lobste.rs/s/abc')
  const cards = screen.getByRole('region', { name: 'Top stories' })
  expect(within(cards).getByText('Upgrade your toolchain.')).toBeTruthy()
  expect(within(cards).getByRole('link', { name: 'blog.rust-lang.org' })).toHaveProperty(
    'href',
    'https://blog.rust-lang.org/2026/10/03/Rust-2.0.html',
  )
})

it('lists blog posts on the Blogs tab, engineering blogs first, not on News', async () => {
  const items = [
    makeItem('news', '2026-10-03T11:30:00Z', { title: 'Big news', importance: 5 }),
    makeItem('post', '2026-10-03T10:00:00Z', { title: 'Understanding the borrow checker', importance: 4, blog: true }),
    makeItem('eng', '2026-10-03T09:00:00Z', { title: 'How we scaled Postgres', importance: 3, engineering: true }),
    makeItem('old', '2026-09-29T09:00:00Z', { title: 'A week-old deep dive', blog: true }),
  ]
  stubFetch(feed(items))
  await renderApp()
  await screen.findByRole('link', { name: 'Big news' })
  expect(titles()).toEqual(['Big news'])

  const tabs = within(screen.getByRole('tablist'))
  fireEvent.click(tabs.getByRole('tab', { name: /Blogs/ }))
  expect(tabs.getByRole('tab', { name: /Blogs/ }).textContent).toBe('Blogs3')
  expect(tabs.getByRole('tab', { name: /Archive/ }).textContent).toBe('Archive0')
  expect(window.location.hash).toBe('#blogs')
  expect(titles()).toEqual(['How we scaled Postgres', 'Understanding the borrow checker', 'A week-old deep dive'])
  expect(screen.getAllByText('Engineering')).toHaveLength(1)
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Today',
    'Tuesday, Sep 29',
  ])
})

it('shows earlier top stories collapsed, without hiding their stories from the list', async () => {
  const past = { id: 'gpu', title: 'GPU prices story', summary: null, why_it_matters: 'Cheaper builds.', primary_url: null, first_shown: '2026-10-02T15:00:00Z', last_shown: '2026-10-03T09:00:00Z', item_ids: ['gpu', 'rust'] }
  stubFetch({ ...feed(ITEMS), past_top_stories: [past] })
  await renderApp()

  const summary = await screen.findByText('Earlier top stories')
  const details = summary.closest('details')!
  expect(details.open).toBe(false)
  expect(within(details).getByRole('link', { name: 'GPU prices story' })).toHaveProperty('href', 'https://example.com/gpu')
  expect(within(details).getByText(/2 sources · top story until 3h ago/)).toBeTruthy()
  expect(titles()).toContain('Rust 2.0 released')

  // j/k skip the collapsed section's links rather than getting stuck on them.
  fireEvent.keyDown(document.body, { key: 'j' })
  fireEvent.keyDown(document.activeElement!, { key: 'j' })
  expect(document.activeElement?.textContent).toBe('GPU prices fall')
})

it('orders each day by importance', async () => {
  const items = [
    makeItem('minor', '2026-10-03T11:30:00Z', { title: 'Minor update', importance: 2 }),
    makeItem('major', '2026-10-03T09:00:00Z', { title: 'Major outage', importance: 5 }),
    makeItem('unscored', '2026-10-03T11:45:00Z', { title: 'Unscored item' }),
  ]
  stubFetch(feed(items))
  await renderApp()
  await screen.findByRole('link', { name: 'Major outage' })
  expect(titles()).toEqual(['Major outage', 'Minor update', 'Unscored item'])
})

it('hides the least important stories behind a button, but still finds them by search', async () => {
  const minor = [0, 1].map((n) => makeItem(`m${n}`, '2026-10-03T11:30:00Z', { title: `Minor ${n}`, importance: 1 }))
  const major = Array.from({ length: 100 }, (_, n) =>
    makeItem(`k${n}`, '2026-10-03T09:00:00Z', { title: `Major ${n}`, importance: 4 }),
  )
  stubFetch(feed([...minor, ...major]))
  await renderApp()
  expect(screen.getByRole('tab', { name: /News/ }).textContent).toBe('News102')
  expect(titles()).toHaveLength(100)
  expect(titles()).not.toContain('Minor 0')

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'minor' } })
  expect(titles()).toEqual(['Minor 0', 'Minor 1'])

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Show 2 less important stories' }))
  expect(titles()).toHaveLength(102)
  expect(screen.queryByRole('button', { name: /less important/ })).toBeNull()
  expect(document.activeElement?.textContent).toBe('Minor 0')
  fireEvent.keyDown(document.activeElement!, { key: 'j' })
  expect(document.activeElement?.textContent).toBe('Minor 1')
})

it('always lists stories new since the last visit, however minor', async () => {
  localStorage.setItem('curatedbytes:lastVisit', '2026-10-03T10:00:00Z')
  const fresh = [0, 1].map((n) => makeItem(`f${n}`, '2026-10-03T11:30:00Z', { title: `Fresh ${n}`, importance: 1 }))
  const seen = Array.from({ length: 101 }, (_, n) =>
    makeItem(`k${n}`, '2026-10-03T09:00:00Z', { title: `Major ${n}`, importance: 4 }),
  )
  stubFetch(feed([...fresh, ...seen]))
  await renderApp()
  const section = screen.getByRole('region', { name: '2 new since your last visit' })
  expect(within(section).getAllByRole('link')).toHaveLength(2)
  expect(titles()).toHaveLength(102)
  expect(screen.getByRole('button', { name: 'Show 1 less important story' })).toBeTruthy()
})

it('flags stale data', async () => {
  stubFetch(feed(ITEMS, '2026-10-03T06:00:00Z'))
  await renderApp()
  expect(await screen.findByText(/Stale: updated/)).toBeTruthy()
})

it('explains an empty dashboard when nothing has been reviewed yet', async () => {
  stubFetch(feed([makeItem('p', NOW.toISOString(), { review: 'pending' })]))
  await renderApp()
  expect(await screen.findByText('Nothing to show yet')).toBeTruthy()
})

it('shows an error when news.json cannot be loaded', async () => {
  stubFetch('missing', { status: 404 })
  await renderApp()
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('HTTP 404')
})

it('switches tabs, with the selection kept in the URL hash', async () => {
  stubFetch(feed(ITEMS))
  await renderApp()
  await screen.findByRole('link', { name: 'Rust 2.0 released' })

  const tabs = within(screen.getByRole('tablist'))
  fireEvent.click(tabs.getByRole('tab', { name: /Saved/ }))

  expect(tabs.getByRole('tab', { name: /Saved/ }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('tabpanel').textContent).toContain("Nothing saved yet")
  expect(window.location.hash).toBe('#saved')

  fireEvent.keyDown(tabs.getByRole('tab', { name: /Saved/ }), { key: 'ArrowRight' })
  expect(tabs.getByRole('tab', { name: /News/ }).getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(tabs.getByRole('tab', { name: /News/ }))
})

it('opens on the tab named in the URL hash', async () => {
  stubFetch(feed(ITEMS))
  window.history.replaceState(null, '', '/#saved')
  await renderApp()
  expect(screen.getByRole('tab', { name: /Saved/ }).getAttribute('aria-selected')).toBe('true')
})

it('moves stories from before yesterday to the archive tab', async () => {
  const old = makeItem('old', '2026-09-30T10:00:00Z', { title: 'Last week story', importance: 2 })
  const older = makeItem('older', '2026-09-30T08:00:00Z', { title: 'Big old story', importance: 5 })
  stubFetch(feed([...ITEMS, old, older]))
  await renderApp()
  await screen.findByRole('link', { name: 'Rust 2.0 released' })

  expect(titles()).toEqual(['Rust 2.0 released', 'GPU prices fall'])
  const tabs = within(screen.getByRole('tablist'))
  expect(tabs.getByRole('tab', { name: /News/ }).textContent).toBe('News2')
  fireEvent.click(tabs.getByRole('tab', { name: /Archive/ }))
  expect(tabs.getByRole('tab', { name: /Archive/ }).textContent).toBe('Archive2')
  expect(window.location.hash).toBe('#archive')

  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Wednesday, Sep 30',
  ])
  expect(titles()).toEqual(['Big old story', 'Last week story'])
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'big' } })
  expect(titles()).toEqual(['Big old story'])
})

it('explains an empty archive', async () => {
  stubFetch(feed(ITEMS))
  window.history.replaceState(null, '', '/#archive')
  await renderApp()
  expect(await screen.findByText(/Nothing archived yet/)).toBeTruthy()
})

it('saves stories until they are removed, even after they leave news.json', async () => {
  const persist = vi.fn(async () => true)
  vi.stubGlobal('navigator', { ...navigator, storage: { persist } })
  stubFetch(feed(ITEMS))
  await renderApp()
  await screen.findByRole('link', { name: 'Rust 2.0 released' })

  const [rustSave] = screen.getAllByRole('button', { name: 'Save for later' })
  fireEvent.click(rustSave)
  expect(rustSave.getAttribute('aria-pressed')).toBe('true')
  expect(JSON.parse(localStorage.getItem('curatedbytes:saved')!)).toEqual([
    { item: ITEMS[0], saved_at: NOW.toISOString() },
  ])
  expect(screen.getByRole('tab', { name: /Saved/ }).textContent).toBe('Saved1')
  expect(persist).toHaveBeenCalledOnce()

  // Pruned from the feed: still on the Saved tab.
  cleanup()
  stubFetch(feed([ITEMS[1]]))
  window.history.replaceState(null, '', '/#saved')
  await renderApp()
  const panel = screen.getByRole('tabpanel')
  expect(within(panel).getByRole('link', { name: 'Rust 2.0 released' })).toHaveProperty(
    'href',
    'https://blog.rust-lang.org/rust-2',
  )
  expect(within(panel).getByText(/saved just now/)).toBeTruthy()

  fireEvent.click(within(panel).getByRole('button', { name: 'Remove from saved' }))
  expect(within(panel).getByText(/Nothing saved yet/)).toBeTruthy()
  expect(localStorage.getItem('curatedbytes:saved')).toBe('[]')
})

it('saves the focused story with s, and a top story under its headline', async () => {
  const top = { id: 'rust', title: 'Rust 2.0 ships', summary: 'Everyone covered it.', why_it_matters: null, primary_url: null, first_shown: null, last_shown: null, item_ids: ['rust'] }
  stubFetch(feed(ITEMS, NOW.toISOString(), [top]))
  await renderApp()
  await screen.findByRole('region', { name: 'Top stories' })

  fireEvent.keyDown(document.body, { key: 'j' })
  fireEvent.keyDown(document.activeElement!, { key: 's' })
  fireEvent.keyDown(document.activeElement!, { key: 'j' })
  fireEvent.keyDown(document.activeElement!, { key: 's' })
  const saved = JSON.parse(localStorage.getItem('curatedbytes:saved')!)
  expect(saved.map((s: { item: { title: string } }) => s.item.title)).toEqual([
    'GPU prices fall',
    'Rust 2.0 ships',
  ])
  expect(saved[1].item).toMatchObject({ url: 'https://blog.rust-lang.org/rust-2', summary: 'Everyone covered it.' })
})

it('shows saved stories when news.json cannot be loaded', async () => {
  localStorage.setItem('curatedbytes:saved', JSON.stringify([
    { item: ITEMS[1], saved_at: '2026-10-01T12:00:00Z' },
    { item: { ...ITEMS[0], url: 'javascript:alert(1)' }, saved_at: NOW.toISOString() },
    'junk',
  ]))
  stubFetch('missing', { status: 404 })
  window.history.replaceState(null, '', '/#saved')
  await renderApp()
  expect(screen.getByRole('link', { name: 'GPU prices fall' })).toBeTruthy()
  expect(screen.getByText(/saved 2d ago/)).toBeTruthy()
  expect(titles()).toEqual(['GPU prices fall'])
})

/** Choose a file on the Saved tab. Its `text()` settles without real I/O, so one tick is enough. */
async function chooseFile(text: () => Promise<string>) {
  const file = Object.assign(new File([], 'saved.json'), { text })
  fireEvent.change(screen.getByLabelText('File to import'), { target: { files: [file] } })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

const savedFile = (saved: unknown[], version = 1) => async () =>
  JSON.stringify({ app: 'curatedbytes', kind: 'saved', version, saved })

async function openSaved(saved: unknown[]) {
  localStorage.setItem('curatedbytes:saved', JSON.stringify(saved))
  stubFetch(feed(ITEMS))
  window.history.replaceState(null, '', '/#saved')
  await renderApp()
}

const RUST = { item: ITEMS[0], saved_at: '2026-10-01T12:00:00Z' }
const GPU = { item: ITEMS[1], saved_at: '2026-10-02T12:00:00Z' }

it('downloads the saved stories as a dated file', async () => {
  await openSaved([GPU, RUST])
  const files: Blob[] = []
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: (blob: Blob) => `blob:${files.push(blob)}`,
    revokeObjectURL: () => {},
  }))
  const downloads: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(`${this.href} ${this.download}`)
  })

  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  expect(downloads).toEqual(['blob:1 curatedbytes-saved-2026-10-03.json'])
  expect(JSON.parse(await files[0].text())).toMatchObject({ version: 1, saved: [GPU, RUST] })
  expect(titles()).toEqual(['GPU prices fall', 'Rust 2.0 released'])
})

it('offers only Import when nothing is saved, and opens the file picker', async () => {
  await openSaved([])
  expect(screen.queryByRole('button', { name: 'Export' })).toBeNull()
  const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  expect(opened).toHaveBeenCalledOnce()
})

it('announces the import result in the same place as the first stories arrive', async () => {
  await openSaved([])
  const status = screen.getByRole('status') // must be there first, or it isn't read out
  await chooseFile(savedFile([RUST, GPU]))
  expect(titles()).toEqual(['GPU prices fall', 'Rust 2.0 released'])
  expect(screen.getByRole('status')).toBe(status)
  expect(status.textContent).toBe('2 added, 0 already saved, 0 skipped')

  await chooseFile(savedFile([RUST, GPU]))
  expect(status.textContent).toBe('0 added, 2 already saved, 0 skipped')
})

it('still shows the Saved tab after importing a story with the wrong kinds of value', async () => {
  await openSaved([RUST])
  const odd = { item: { ...ITEMS[1], summary: { not: 'text' }, published_at: 'soon' }, saved_at: GPU.saved_at }
  await chooseFile(savedFile([odd, RUST, 'junk']))
  expect(screen.getByRole('status').textContent).toBe('1 added, 1 already saved, 1 skipped')
  expect(titles()).toEqual(['GPU prices fall', 'Rust 2.0 released'])
})

it.each([
  ['a wrong file', async () => 'hello', /isn't a CuratedBytes export/],
  ['a file that cannot be read', async () => Promise.reject(new Error('gone')), /isn't a CuratedBytes export/],
  ['a newer version', savedFile([GPU], 2), /newer version/],
])('says why it cannot import %s, and changes nothing', async (_, text, message) => {
  await openSaved([RUST])
  await chooseFile(text)
  expect(screen.getByRole('status').textContent).toMatch(message)
  expect(titles()).toEqual(['Rust 2.0 released'])
})

it('clears the last result before the next import, so the same one is announced again', async () => {
  await openSaved([RUST])
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
  const status = screen.getByRole('status')
  await chooseFile(async () => 'hello')
  expect(status.textContent).toMatch(/isn't a CuratedBytes export/)

  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  expect(status.textContent).toBe('')
  await chooseFile(async () => 'hello')
  expect(status.textContent).toMatch(/isn't a CuratedBytes export/)
})

it('says when the browser could not store the imported stories', async () => {
  await openSaved([RUST])
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError')
  })
  await chooseFile(savedFile([GPU]))
  expect(screen.getByRole('status').textContent).toMatch(/couldn't be saved/)
  expect(titles()).toEqual(['Rust 2.0 released'])
})
