import type { NewsFeed, NewsItem, TopStory } from './App.tsx'

/** The News list shows new stories and this many others, the most important, until asked for the rest. */
export const MAX_DISPLAYED = 100

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Only http(s) links are rendered. The scraper enforces this too; this is defence in depth. */
export function isSafeUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false
  try {
    const { protocol, hostname } = new URL(url)
    return (protocol === 'http:' || protocol === 'https:') && hostname !== ''
  } catch {
    return false
  }
}

function isRenderable(item: unknown): item is NewsItem {
  if (typeof item !== 'object' || item === null) return false
  const { id, title, url, source_id, fetched_at } = item as Record<string, unknown>
  return (
    typeof id === 'string' &&
    typeof title === 'string' &&
    typeof source_id === 'string' &&
    typeof fetched_at === 'string' &&
    isSafeUrl(url)
  )
}

function isTopStory(story: unknown): story is TopStory {
  if (typeof story !== 'object' || story === null) return false
  const { id, title, item_ids } = story as Record<string, unknown>
  return (
    typeof id === 'string' &&
    typeof title === 'string' &&
    Array.isArray(item_ids) &&
    item_ids.every((i) => typeof i === 'string')
  )
}

const countOrNull = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null

/** Fields added after the first release may be missing from older files; links must be safe. */
function normaliseItem(item: NewsItem): NewsItem {
  return {
    ...item,
    discussion_url: isSafeUrl(item.discussion_url) ? item.discussion_url : null,
    points: countOrNull(item.points),
    comments: countOrNull(item.comments),
    importance: typeof item.importance === 'number' ? item.importance : null,
    engineering: item.engineering === true,
    blog: typeof item.blog === 'boolean' ? item.blog : null,
  }
}

/**
 * Fetch and sanity-check `news.json`. Keeps only items Gemini reviewed and kept (newest first,
 * as in the file), and drops any that can't render safely.
 */
export async function loadFeed(url: string, signal?: AbortSignal): Promise<NewsFeed> {
  const response = await fetch(url, { cache: 'no-cache', signal })
  if (!response.ok) throw new Error(`HTTP ${response.status} loading news.json`)
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error('news.json is not valid JSON')
  }
  const { generated_at, items, top_stories, past_top_stories } = (data ?? {}) as Record<
    string,
    unknown
  >
  if (typeof generated_at !== 'string' || !Array.isArray(items)) {
    throw new Error('news.json is not in the expected format')
  }
  // Optional fields: absent in files written before they existed.
  const top = normaliseStories(top_stories)
  const past = normaliseStories(past_top_stories)
  return {
    generated_at,
    items: items
      .filter((item) => isRenderable(item) && item.review === 'kept')
      .map(normaliseItem),
    top_stories: top,
    past_top_stories: past,
  }
}

export const timeOrNull = (value: unknown) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null

const textOrNull = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value : null

/**
 * A story from a file someone imports, which could hold anything: every known field is checked
 * and the rest dropped. Null if it lacks what's needed to show it. Stricter than the check on
 * news.json, because a story that breaks the page would be stored and break every visit.
 */
export function parseImportedItem(value: unknown): NewsItem | null {
  if (typeof value !== 'object' || value === null) return null
  const item = value as Record<string, unknown>
  const id = textOrNull(item.id)
  const title = textOrNull(item.title)
  const source_id = textOrNull(item.source_id)
  const fetched_at = timeOrNull(item.fetched_at)
  if (!id || !title || !source_id || !fetched_at || !isSafeUrl(item.url)) return null
  return {
    id,
    title,
    url: item.url,
    source_id,
    source_name: textOrNull(item.source_name) ?? source_id,
    category: textOrNull(item.category) ?? 'tech',
    summary: textOrNull(item.summary),
    published_at: timeOrNull(item.published_at),
    fetched_at,
    discussion_url: isSafeUrl(item.discussion_url) ? item.discussion_url : null,
    points: countOrNull(item.points),
    comments: countOrNull(item.comments),
    engineering: item.engineering === true,
    blog: typeof item.blog === 'boolean' ? item.blog : null,
    review: 'kept',
    importance: typeof item.importance === 'number' ? item.importance : null,
  }
}

function normaliseStories(value: unknown): TopStory[] {
  if (!Array.isArray(value)) return []
  return value.filter(isTopStory).map((story) => ({
    ...story,
    why_it_matters: typeof story.why_it_matters === 'string' ? story.why_it_matters : null,
    primary_url: isSafeUrl(story.primary_url) ? story.primary_url : null,
    first_shown: timeOrNull(story.first_shown),
    last_shown: timeOrNull(story.last_shown),
  }))
}

/** Start of yesterday, local time: older stories move to the archive. */
export function archiveCutoff(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
}

/** Engineering-blog posts and other sources' blog posts: the Blogs tab. */
export function isBlog(item: NewsItem): boolean {
  return item.engineering || item.blog === true
}

/**
 * Split stories (newest first) into the Blogs tab (every blog post in news.json, which keeps
 * them for months), the News list (other stories from after `cutoff`, epoch ms, see `archiveCutoff`:
 * plus any story a top-story card needs) and the archive (other stories before `cutoff`). Every
 * story is in one of them.
 */
export function splitArchive(
  feed: NewsFeed,
  cutoff: number,
): { recent: NewsItem[]; blogs: NewsItem[]; archive: NewsItem[] } {
  const inCards = new Set(
    [...feed.top_stories, ...feed.past_top_stories].flatMap((story) => story.item_ids),
  )
  const recent: NewsItem[] = []
  const blogs: NewsItem[] = []
  const archive: NewsItem[] = []
  for (const item of feed.items) {
    if (isBlog(item)) {
      blogs.push(item)
      continue
    }
    // By the later of published and first seen, so an old article we only just found still
    // gets its time on the News tab.
    const arrived = Math.max(itemDate(item).getTime(), new Date(item.fetched_at).getTime())
    if (arrived < cutoff) archive.push(item)
    else recent.push(item)
  }
  const shown = new Set(recent.map((item) => item.id))
  // Card members from before the cutoff, or blog posts, so the cards stay complete.
  const extra = feed.items.filter((item) => inCards.has(item.id) && !shown.has(item.id))
  return { recent: [...recent, ...extra], blogs, archive }
}

export interface ResolvedStory {
  story: TopStory
  /** Lead first. */
  items: NewsItem[]
}

/** Attach items to top stories, dropping any story none of whose items are shown. */
export function resolveTopStories(stories: TopStory[], items: NewsItem[]): ResolvedStory[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  const resolved: ResolvedStory[] = []
  for (const story of stories) {
    const members = story.item_ids.flatMap((id) => byId.get(id) ?? [])
    if (members.length > 0) resolved.push({ story, items: members })
  }
  return resolved
}

export function itemDate(item: NewsItem): Date {
  return new Date(item.published_at ?? item.fetched_at)
}

/** Whether the scraper first saw `item` after the reader's last visit. Never true on a first visit. */
export function isNewSince(item: NewsItem, lastVisit: Date | null): boolean {
  return lastVisit !== null && new Date(item.fetched_at).getTime() > lastVisit.getTime()
}

export function hostname(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '')
}

export interface SourceCount {
  id: string
  name: string
  count: number
}

/** Sources present in `items`, most items first. */
export function sourceCounts(items: NewsItem[]): SourceCount[] {
  const counts = new Map<string, SourceCount>()
  for (const item of items) {
    const entry = counts.get(item.source_id)
    if (entry) entry.count++
    else counts.set(item.source_id, { id: item.source_id, name: item.source_name, count: 1 })
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** Case-insensitive match on title, summary and source; an empty `sources` set means all. */
export function filterItems(
  items: NewsItem[],
  query: string,
  sources: ReadonlySet<string>,
): NewsItem[] {
  const needle = query.trim().toLowerCase()
  return items.filter((item) => {
    if (sources.size > 0 && !sources.has(item.source_id)) return false
    if (!needle) return true
    return [item.title, item.summary ?? '', item.source_name].some((text) =>
      text.toLowerCase().includes(needle),
    )
  })
}

/**
 * Engineering-blog posts first, then most important (unscored last). Ties keep their order,
 * i.e. newest first.
 */
export function byImportance(items: NewsItem[]): NewsItem[] {
  return items.toSorted(
    (a, b) =>
      Number(b.engineering) - Number(a.engineering) || (b.importance ?? 0) - (a.importance ?? 0),
  )
}

/** The `limit` most important items (the newest of equals), in their original order. */
export function mostImportant(items: NewsItem[], limit: number): NewsItem[] {
  const top = new Set(byImportance(items).slice(0, limit))
  return items.filter((item) => top.has(item))
}

export interface DayGroup {
  key: string
  label: string
  items: NewsItem[]
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
}

/** Group items (already newest first) by local calendar day, keeping their order. */
export function groupByDay(items: NewsItem[], now: Date): DayGroup[] {
  const today = localDayKey(now)
  const yesterday = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const groups = new Map<string, DayGroup>()
  for (const item of items) {
    const date = itemDate(item)
    const key = localDayKey(date)
    let group = groups.get(key)
    if (!group) {
      const label =
        key === today
          ? 'Today'
          : key === yesterday
            ? 'Yesterday'
            : date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
      group = { key, label, items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}

/** Compact age: "just now", "5m ago", "3h ago", "2d ago". */
export function formatAge(date: Date, now: Date): string {
  const elapsed = Math.max(0, now.getTime() - date.getTime())
  if (elapsed < MINUTE) return 'just now'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h ago`
  return `${Math.floor(elapsed / DAY)}d ago`
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
