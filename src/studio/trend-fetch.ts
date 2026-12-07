import { parseModelJson } from "./model-json";
import type { FetchLike } from "./providers";
import { filterHits, type TrendHit } from "./trends";

export async function gatherTrends(options: {
  fetchImpl: FetchLike;
  focus: string;
  hours: number;
  now: Date;
}): Promise<{ hits: TrendHit[]; skipped: string[] }> {
  const since = new Date(options.now.getTime() - options.hours * 60 * 60 * 1000);
  const focus = options.focus.trim() || "football";
  const skipped: string[] = [];
  const hits: TrendHit[] = [];
  const tasks: Promise<void>[] = [
    collect("Exa", () => exa(options.fetchImpl, focus, since), hits, skipped),
    collect("Grok", () => grok(options.fetchImpl, focus, since, options.now), hits, skipped),
    collect("YouTube", () => youtube(options.fetchImpl, focus, since), hits, skipped),
    collect("Reddit", () => reddit(options.fetchImpl, since), hits, skipped),
    collect("Google Trends", () => googleTrends(options.fetchImpl, options.now), hits, skipped),
  ];
  await Promise.all(tasks);
  let filtered = filterHits(hits, options.now, options.hours);
  if (!filtered.length && process.env.TAVILY_API_KEY) {
    await collect("Tavily", () => tavily(options.fetchImpl, focus), hits, skipped);
    filtered = filterHits(hits, options.now, options.hours);
  }
  return { hits: filtered, skipped };
}

async function collect(name: string, run: () => Promise<TrendHit[]>, hits: TrendHit[], skipped: string[]) {
  try {
    const found = await run();
    if (!found.length && name !== "Tavily") skipped.push(`${name} returned nothing in range.`);
    hits.push(...found);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    skipped.push(`${name} skipped: ${message}`);
  }
}

async function exa(fetchImpl: FetchLike, focus: string, since: Date): Promise<TrendHit[]> {
  if (!process.env.EXA_API_KEY) throw new Error("EXA_API_KEY is not set.");
  const response = await fetchImpl("https://api.exa.ai/search", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.EXA_API_KEY },
    body: JSON.stringify({
      query: `${focus} football transfer result injury sacking record`,
      type: "auto",
      numResults: 8,
      startPublishedDate: since.toISOString(),
      contents: { text: { maxCharacters: 400 } },
    }),
  });
  if (!response.ok) throw new Error(`Exa returned ${response.status}.`);
  const body = (await response.json()) as { results?: { title?: string; url?: string; publishedDate?: string; text?: string }[] };
  return (body.results ?? []).flatMap((item) => {
    if (!item.url || !item.title || !item.publishedDate) return [];
    return [{ publisher: "Exa", title: item.title, url: item.url, publishedAt: item.publishedDate, text: item.text ?? "", origin: "exa" as const }];
  });
}

async function tavily(fetchImpl: FetchLike, focus: string): Promise<TrendHit[]> {
  const response = await fetchImpl("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TAVILY_API_KEY,
      query: `${focus} football news today`,
      topic: "news",
      max_results: 6,
      search_depth: "advanced",
      days: 3,
    }),
  });
  if (!response.ok) throw new Error(`Tavily returned ${response.status}.`);
  const body = (await response.json()) as { results?: { title?: string; url?: string; content?: string; published_date?: string }[] };
  return (body.results ?? []).flatMap((item) => {
    if (!item.url || !item.title || !item.published_date) return [];
    return [{ publisher: "Tavily", title: item.title, url: item.url, publishedAt: item.published_date, text: item.content ?? "", origin: "tavily" as const }];
  });
}

async function grok(fetchImpl: FetchLike, focus: string, since: Date, now: Date): Promise<TrendHit[]> {
  if (!process.env.XAI_API_KEY) throw new Error("XAI_API_KEY is not set.");
  const response = await fetchImpl("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.XAI_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.XAI_TREND_MODEL || "grok-4",
      messages: [
        {
          role: "system",
          content: "List what football fans are talking about on X. JSON only: {\"posts\":[{\"title\":\"\",\"url\":\"\",\"publishedAt\":\"ISO-8601\",\"text\":\"\"}]}. Only posts inside the window. Do not invent URLs.",
        },
        { role: "user", content: `Focus: ${focus}. From ${since.toISOString()} to ${now.toISOString()}.` },
      ],
      search_parameters: {
        mode: "on",
        from_date: since.toISOString().slice(0, 10),
        to_date: now.toISOString().slice(0, 10),
        sources: [{ type: "x" }],
      },
    }),
  });
  if (!response.ok) throw new Error(`Grok returned ${response.status}.`);
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  const text = body.choices?.[0]?.message?.content ?? "";
  let parsed: { posts?: { title?: string; url?: string; publishedAt?: string; text?: string }[] };
  try {
    parsed = parseModelJson(text) as { posts?: { title?: string; url?: string; publishedAt?: string; text?: string }[] };
  } catch {
    return [];
  }
  return (parsed.posts ?? []).flatMap((post) => {
    if (!post.url || !post.publishedAt) return [];
    return [{ publisher: "X", title: post.title || post.text || "X post", url: post.url, publishedAt: post.publishedAt, text: post.text ?? "", origin: "x" as const }];
  });
}

async function youtube(fetchImpl: FetchLike, focus: string, since: Date): Promise<TrendHit[]> {
  if (!process.env.YOUTUBE_API_KEY) throw new Error("YOUTUBE_API_KEY is not set.");
  const search = new URL("https://www.googleapis.com/youtube/v3/search");
  search.searchParams.set("part", "snippet");
  search.searchParams.set("q", `${focus} football`);
  search.searchParams.set("type", "video");
  search.searchParams.set("order", "viewCount");
  search.searchParams.set("publishedAfter", since.toISOString());
  search.searchParams.set("maxResults", "8");
  search.searchParams.set("key", process.env.YOUTUBE_API_KEY);
  const response = await fetchImpl(search.toString());
  if (!response.ok) throw new Error(`YouTube returned ${response.status}.`);
  const body = (await response.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; publishedAt?: string } }[] };
  return (body.items ?? []).flatMap((item) => {
    const id = item.id?.videoId;
    const publishedAt = item.snippet?.publishedAt;
    if (!id || !publishedAt) return [];
    return [{
      publisher: item.snippet?.channelTitle || "YouTube",
      title: item.snippet?.title || "YouTube video",
      url: `https://www.youtube.com/watch?v=${id}`,
      publishedAt,
      text: "Recent football video ordered by views in the window.",
      origin: "youtube" as const,
    }];
  });
}

async function reddit(fetchImpl: FetchLike, since: Date): Promise<TrendHit[]> {
  const hits: TrendHit[] = [];
  for (const sub of ["soccer", "PremierLeague"]) {
    const response = await fetchImpl(`https://www.reddit.com/r/${sub}/hot.json?limit=25`, {
      headers: { "user-agent": "futbolking-studio/1.0" },
    });
    if (!response.ok) throw new Error(`Reddit r/${sub} returned ${response.status}.`);
    const body = (await response.json()) as { data?: { children?: { data?: { title?: string; permalink?: string; created_utc?: number; selftext?: string } }[] } };
    for (const child of body.data?.children ?? []) {
      const data = child.data;
      if (!data?.permalink || !data.created_utc || !data.title) continue;
      hits.push({
        publisher: `r/${sub}`,
        title: data.title,
        url: `https://www.reddit.com${data.permalink}`,
        publishedAt: new Date(data.created_utc * 1000).toISOString(),
        text: data.selftext?.slice(0, 280) ?? "",
        origin: "reddit",
      });
    }
  }
  return hits.filter((hit) => Date.parse(hit.publishedAt) >= since.getTime());
}

async function googleTrends(fetchImpl: FetchLike, now: Date): Promise<TrendHit[]> {
  const response = await fetchImpl("https://trends.google.com/trends/api/dailytrends?hl=en-GB&tz=0&geo=GB&ns=15");
  if (!response.ok) throw new Error(`Google Trends returned ${response.status}.`);
  const raw = await response.text();
  const json = raw.replace(/^\)\]\}',?\n?/, "");
  const parsed = JSON.parse(json) as { default?: { trendingSearchesDays?: { date?: string; trendingSearches?: { title?: { query?: string } }[] }[] } };
  const day = parsed.default?.trendingSearchesDays?.[0];
  const date = day?.date ? `${day.date.slice(0, 4)}-${day.date.slice(4, 6)}-${day.date.slice(6, 8)}T12:00:00.000Z` : now.toISOString();
  return (day?.trendingSearches ?? []).flatMap((item) => {
    const query = item.title?.query ?? "";
    if (!/football|premier|transfer|arsenal|liverpool|chelsea|manchester|goal/i.test(query)) return [];
    return [{
      publisher: "Google Trends",
      title: query,
      url: `https://trends.google.com/trends/explore?geo=GB&q=${encodeURIComponent(query)}`,
      publishedAt: date,
      text: "Daily trending search in Britain.",
      origin: "trends" as const,
    }];
  });
}
