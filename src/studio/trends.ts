import type { TrendIdea, TrendSource, ViralBreakdown } from "./types";

export type TrendHit = {
  publisher: string;
  title: string;
  url: string;
  publishedAt: string;
  text: string;
  origin: "exa" | "tavily" | "x" | "youtube" | "reddit" | "trends";
};

export function trendWindowHours(raw = process.env.TREND_WINDOW_HOURS): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 72;
  return Math.min(24 * 14, Math.max(6, Math.round(parsed)));
}

export function withinWindow(publishedAt: string, now: Date, hours: number): boolean {
  const time = Date.parse(publishedAt);
  if (!Number.isFinite(time)) return false;
  const age = now.getTime() - time;
  return age >= 0 && age <= hours * 60 * 60 * 1000;
}

export function filterHits(hits: TrendHit[], now: Date, hours: number): TrendHit[] {
  const seen = new Set<string>();
  const kept: TrendHit[] = [];
  for (const hit of hits) {
    if (!withinWindow(hit.publishedAt, now, hours)) continue;
    const key = hit.url.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push(hit);
  }
  return kept;
}

export function viralScore(parts: ViralBreakdown): number {
  const capped = {
    momentum: clamp(parts.momentum, 25),
    recency: clamp(parts.recency, 20),
    demand: clamp(parts.demand, 20),
    fit: clamp(parts.fit, 15),
    evergreen: clamp(parts.evergreen, 10),
    rights: clamp(parts.rights, 10),
  };
  return capped.momentum + capped.recency + capped.demand + capped.fit + capped.evergreen + capped.rights;
}

export function usableIdea(idea: TrendIdea, now: Date, hours: number): boolean {
  const dated = idea.sources.filter((source) => source.url.startsWith("http") && withinWindow(source.publishedAt, now, hours));
  return dated.length >= 2 && idea.title.trim().length > 8 && idea.hook.trim().length > 8;
}

export function briefFromIdea(idea: TrendIdea): string {
  const links = idea.sources.map((source) => `${source.publisher} (${source.publishedAt}): ${source.title} ${source.url}`).join(" ");
  return `${idea.title}. ${idea.hook} Why now: ${idea.whyNow} Sources: ${links}`;
}

export function sampleTrends(now = new Date()): { ideas: TrendIdea[]; note: string } {
  const ideas = SAMPLE.map((item) => {
    const breakdown = item.breakdown;
    return {
      ...item,
      score: viralScore(breakdown),
      sample: true,
      estimateNote: "Sample score for the mock gate. It is an estimate of the shape, not a forecast, and these are not this week's events.",
    };
  }).sort((a, b) => b.score - a.score);
  return {
    ideas,
    note: `Sample pack generated ${now.toISOString()}. Not a live search. Nothing here claims to have happened in the last few days.`,
  };
}

export function normaliseIdeas(text: string, allowed: TrendHit[], now: Date, hours: number): TrendIdea[] {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Trend JSON was missing.");
  const parsed = JSON.parse(text.slice(start, end + 1)) as { ideas?: Partial<TrendIdea>[] };
  const urls = new Set(allowed.map((hit) => hit.url));
  const ideas: TrendIdea[] = [];
  for (const [index, raw] of (parsed.ideas ?? []).entries()) {
    const sources = (raw.sources ?? [])
      .filter((source): source is TrendSource => Boolean(source?.url && source.title && source.publishedAt && urls.has(source.url)))
      .filter((source) => withinWindow(source.publishedAt, now, hours));
    if (sources.length < 2 || !raw.title || !raw.hook || !raw.whyNow) continue;
    const breakdown = raw.breakdown ?? { momentum: 0, recency: 0, demand: 0, fit: 0, evergreen: 0, rights: 0 };
    const shelf = raw.shelfLife === "days" || raw.shelfLife === "weeks" || raw.shelfLife === "evergreen" ? raw.shelfLife : "weeks";
    ideas.push({
      id: String(raw.id || `idea-${index + 1}`),
      title: raw.title.trim(),
      hook: raw.hook.trim(),
      whyNow: raw.whyNow.trim(),
      breakdown,
      score: viralScore(breakdown),
      shelfLife: shelf,
      confidence: raw.confidence?.trim() || "The sources agree on the event. The score is still an estimate.",
      estimateNote: "This score is an estimate built from the notes above. It is not a guarantee the film will travel.",
      sources,
      sample: false,
    });
  }
  return ideas.sort((a, b) => b.score - a.score).slice(0, 12);
}

function clamp(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
}

const SAMPLE: Omit<TrendIdea, "score" | "sample" | "estimateNote">[] = [
  {
    id: "salah-wait",
    title: "How Liverpool Lost Mohamed Salah to Chelsea, Then Won Him Back",
    hook: "Liverpool wanted him in January 2014. Chelsea signed him. The way back took three years.",
    whyNow: "Sample trigger, not this week's news: Roma announced the Liverpool agreement on 22 June 2017.",
    breakdown: { momentum: 8, recency: 4, demand: 12, fit: 15, evergreen: 10, rights: 6 },
    shelfLife: "evergreen",
    confidence: "Both sources are club or broadcaster records of the real transfers. The score is only a sample.",
    sources: [
      { publisher: "BBC Sport", title: "Mohamed Salah joins Roma on loan from Chelsea", url: "https://www.bbc.com/sport/football/33813366", publishedAt: "2015-08-06T12:00:00.000Z" },
      { publisher: "AS Roma", title: "Roma and Liverpool agree Salah transfer", url: "https://www.asroma.com/en/news/41866/roma-and-liverpool-agree-salah-transfer", publishedAt: "2017-06-22T16:00:00.000Z" },
    ],
  },
  {
    id: "leicester-2016",
    title: "How Leicester Won the League Nobody Thought They Could Touch",
    hook: "A club that had nearly gone down spent the next spring being introduced as champions.",
    whyNow: "Sample trigger: the title was confirmed on 2 May 2016, when Chelsea could no longer catch them.",
    breakdown: { momentum: 6, recency: 2, demand: 10, fit: 14, evergreen: 10, rights: 5 },
    shelfLife: "evergreen",
    confidence: "The date is the title-clinching day, from contemporary reports. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Leicester City win Premier League title", url: "https://www.bbc.com/sport/football/36173278", publishedAt: "2016-05-02T21:00:00.000Z" },
      { publisher: "The Guardian", title: "Leicester City crowned Premier League champions", url: "https://www.theguardian.com/football/2016/may/02/leicester-city-win-premier-league-title-after-chelsea-draw", publishedAt: "2016-05-02T22:00:00.000Z" },
    ],
  },
  {
    id: "bale-2013",
    title: "The Night Gareth Bale Stopped Being Tottenham's Player",
    hook: "A world-record fee, a club that did not want to sell, and a winger who had already outgrown the lane.",
    whyNow: "Sample trigger: Real Madrid announced the signing on 1 September 2013.",
    breakdown: { momentum: 5, recency: 2, demand: 9, fit: 13, evergreen: 9, rights: 5 },
    shelfLife: "evergreen",
    confidence: "Club announcement plus contemporary reporting. Sample only.",
    sources: [
      { publisher: "Real Madrid", title: "Bale signs for Real Madrid", url: "https://www.realmadrid.com/en-US/news/club/latest-news/acordado-el-traspaso-de-gareth-bale-01-09-2013", publishedAt: "2013-09-01T18:00:00.000Z" },
      { publisher: "BBC Sport", title: "Gareth Bale joins Real Madrid from Tottenham", url: "https://www.bbc.com/sport/football/23903439", publishedAt: "2013-09-01T20:00:00.000Z" },
    ],
  },
  {
    id: "suarez-2014",
    title: "How Liverpool Lost Luis Suarez the Summer After the Title Race",
    hook: "They had come closer than anyone expected. Then the forward who did it asked to leave.",
    whyNow: "Sample trigger: Barcelona confirmed the signing on 11 July 2014.",
    breakdown: { momentum: 7, recency: 3, demand: 11, fit: 14, evergreen: 9, rights: 4 },
    shelfLife: "evergreen",
    confidence: "The fee and the date are in the club and BBC reports. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Luis Suarez: Barcelona sign Liverpool striker", url: "https://www.bbc.com/sport/football/28272821", publishedAt: "2014-07-11T12:00:00.000Z" },
      { publisher: "Liverpool FC", title: "Luis Suarez joins Barcelona", url: "https://www.liverpoolfc.com/news/first-team/164141-luis-suarez-joins-barcelona", publishedAt: "2014-07-11T15:00:00.000Z" },
    ],
  },
  {
    id: "invincibles-2004",
    title: "The Season Arsenal Refused to Lose",
    hook: "Thirty-eight games, and the league table never got to write a defeat next to their name.",
    whyNow: "Sample trigger: the unbeaten run was completed at White Hart Lane on 25 April 2004.",
    breakdown: { momentum: 4, recency: 1, demand: 8, fit: 15, evergreen: 10, rights: 4 },
    shelfLife: "evergreen",
    confidence: "The date of the Tottenham draw is in the contemporary reports. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Arsenal complete unbeaten season", url: "https://news.bbc.co.uk/sport2/hi/football/eng_prem/3653467.stm", publishedAt: "2004-05-15T18:00:00.000Z" },
      { publisher: "The Guardian", title: "Arsenal's unbeaten season", url: "https://www.theguardian.com/football/2004/may/15/newsstory.sport14", publishedAt: "2004-05-15T20:00:00.000Z" },
    ],
  },
  {
    id: "aguero-2012",
    title: "The Afternoon Sergio Aguero Took the Title in Added Time",
    hook: "Manchester City needed a goal, the clock was gone, and QPR were already celebrating someone else's party.",
    whyNow: "Sample trigger: the title was decided on 13 May 2012.",
    breakdown: { momentum: 6, recency: 2, demand: 12, fit: 14, evergreen: 10, rights: 3 },
    shelfLife: "evergreen",
    confidence: "The date is the final day of the 2011-12 season. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Manchester City win Premier League after Aguero goal", url: "https://www.bbc.com/sport/football/18044780", publishedAt: "2012-05-13T18:00:00.000Z" },
      { publisher: "The Guardian", title: "Manchester City win title in stoppage time", url: "https://www.theguardian.com/football/2012/may/13/manchester-city-qpr-premier-league", publishedAt: "2012-05-13T19:00:00.000Z" },
    ],
  },
  {
    id: "leicester-vangaurd",
    title: "The Goalkeeper Who Left Leicester Before the Fairy Tale",
    hook: "Kasper Schmeichel stayed. The story of the title is also the story of who was trusted to stand in front of it.",
    whyNow: "Sample trigger: Schmeichel's place in the 2015-16 side is in the season record, clinched 2 May 2016.",
    breakdown: { momentum: 3, recency: 1, demand: 6, fit: 12, evergreen: 8, rights: 6 },
    shelfLife: "evergreen",
    confidence: "Tied to the same title-winning week as the Leicester reports. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Leicester City: Premier League champions", url: "https://www.bbc.com/sport/football/36202627", publishedAt: "2016-05-07T12:00:00.000Z" },
      { publisher: "Premier League", title: "2015/16 champions Leicester City", url: "https://www.premierleague.com/news/59520", publishedAt: "2016-05-03T10:00:00.000Z" },
    ],
  },
  {
    id: "henry-2006",
    title: "The Last Season Thierry Henry Played as Arsenal's Centre Forward",
    hook: "He had been the league's best forward. Then Barcelona called, and Highbury was already coming down.",
    whyNow: "Sample trigger: Arsenal confirmed the Barcelona move on 23 June 2006.",
    breakdown: { momentum: 4, recency: 1, demand: 8, fit: 14, evergreen: 9, rights: 4 },
    shelfLife: "evergreen",
    confidence: "The announcement date is in the contemporary reports. Sample only.",
    sources: [
      { publisher: "BBC Sport", title: "Henry completes Barcelona move", url: "https://news.bbc.co.uk/sport2/hi/football/europe/5106858.stm", publishedAt: "2006-06-25T16:00:00.000Z" },
      { publisher: "Arsenal", title: "Thierry Henry joins Barcelona", url: "https://www.arsenal.com/news/news-archive/20060625/henry-joins-barcelona", publishedAt: "2006-06-25T12:00:00.000Z" },
    ],
  },
];
