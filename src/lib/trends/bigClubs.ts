import type { TrendIdea, TrendSubject } from "@/studio/types";

/**
 * Who trend scout is allowed to pitch.
 *
 * Edit the arrays below. A club, nation, or competition that is not listed
 * is dropped, unless the owner types that name in the Focus box.
 * A smaller club may still appear as the opponent in a story whose subject is a big club.
 *
 * STUDIO_BIG_CLUBS_EXTRA and STUDIO_BIG_NATIONS_EXTRA are comma-separated
 * names added on top of these lists. They do not replace the lists.
 */

export const EDITORIAL_LINE = "Big clubs & top nations only, type a team in Focus to override";

export const MIN_TREND_IDEAS = 8;

/** Hard stop. A thin list is searched again, then the desk stops. It does not keep going. */
export const MAX_TREND_PASSES = 3;

/** Caps sum to 100. Reach is the fanbase part and is set in code from the lists below. */
export const SCORE_CAPS = {
  momentum: 20,
  recency: 15,
  demand: 15,
  fit: 15,
  evergreen: 10,
  rights: 10,
  reach: 15,
} as const;

export type ClubTier = "giant" | "regular";

export type NamedEntry = {
  name: string;
  /** Other ways this name shows up in a headline. Matching is by whole word. */
  aliases: string[];
};

export type ClubEntry = NamedEntry & { tier: ClubTier };

/**
 * Giant clubs: the Premier League big six, plus the clubs with the largest global audiences.
 * Move a club to REGULAR_CLUBS if you want it kept but scored a little lower.
 */
export const GIANT_CLUBS: ClubEntry[] = [
  { name: "Manchester City", tier: "giant", aliases: ["Manchester City", "Man City"] },
  { name: "Manchester United", tier: "giant", aliases: ["Manchester United", "Man United", "Man Utd"] },
  { name: "Liverpool", tier: "giant", aliases: ["Liverpool", "Liverpool FC"] },
  { name: "Arsenal", tier: "giant", aliases: ["Arsenal", "Arsenal FC"] },
  { name: "Chelsea", tier: "giant", aliases: ["Chelsea", "Chelsea FC"] },
  { name: "Tottenham", tier: "giant", aliases: ["Tottenham", "Tottenham Hotspur", "Spurs"] },
  { name: "Real Madrid", tier: "giant", aliases: ["Real Madrid"] },
  { name: "Barcelona", tier: "giant", aliases: ["Barcelona", "FC Barcelona", "Barca"] },
  { name: "Atletico Madrid", tier: "giant", aliases: ["Atletico Madrid", "Atlético Madrid", "Atleti"] },
  { name: "Bayern Munich", tier: "giant", aliases: ["Bayern Munich", "Bayern", "FC Bayern"] },
  { name: "Borussia Dortmund", tier: "giant", aliases: ["Borussia Dortmund", "Dortmund", "BVB"] },
  { name: "Paris Saint-Germain", tier: "giant", aliases: ["Paris Saint-Germain", "Paris Saint Germain", "PSG"] },
  { name: "Juventus", tier: "giant", aliases: ["Juventus", "Juve"] },
  { name: "Inter", tier: "giant", aliases: ["Inter Milan", "Internazionale", "Inter"] },
  { name: "AC Milan", tier: "giant", aliases: ["AC Milan", "A.C. Milan", "Milan"] },
];

/**
 * Still big enough to drive a film: regular Champions League clubs, and a few giants
 * outside the big five leagues. Add or delete a line to change who counts.
 */
export const REGULAR_CLUBS: ClubEntry[] = [
  { name: "Bayer Leverkusen", tier: "regular", aliases: ["Bayer Leverkusen", "Leverkusen"] },
  { name: "Napoli", tier: "regular", aliases: ["Napoli", "SSC Napoli"] },
  { name: "Benfica", tier: "regular", aliases: ["Benfica", "SL Benfica"] },
  { name: "Porto", tier: "regular", aliases: ["FC Porto", "Porto"] },
  { name: "Ajax", tier: "regular", aliases: ["Ajax", "AFC Ajax"] },
  { name: "Galatasaray", tier: "regular", aliases: ["Galatasaray"] },
];

/**
 * Top footballing nations. A story about one of these does not need a special justification.
 * Uruguay and Croatia are the usual extras beyond the brief. Delete a line to drop a nation.
 */
export const TOP_NATIONS = [
  "Brazil",
  "Argentina",
  "France",
  "England",
  "Spain",
  "Germany",
  "Portugal",
  "Italy",
  "Netherlands",
  "Belgium",
  "Uruguay",
  "Croatia",
];

/**
 * Other countries. These are not offered on their own.
 * They are kept only when the idea explains why this is a breakout global story
 * (Morocco at the 2022 World Cup is the example). Add a country here so the desk can recognise it.
 * A club name will not pass just because someone called it a nation.
 */
export const OTHER_NATIONS = [
  "Morocco",
  "Senegal",
  "Nigeria",
  "Ghana",
  "Cameroon",
  "Algeria",
  "Tunisia",
  "Egypt",
  "Japan",
  "South Korea",
  "United States",
  "Mexico",
  "Colombia",
  "Ecuador",
  "Switzerland",
  "Denmark",
  "Wales",
  "Scotland",
  "Australia",
  "Canada",
  "Turkey",
  "Greece",
  "Poland",
  "Serbia",
  "Sweden",
  "Norway",
  "Austria",
  "Iceland",
  "Cape Verde",
];

/** Leagues and major competitions. A story whose subject is the competition itself is allowed. */
export const COMPETITIONS: NamedEntry[] = [
  { name: "Premier League", aliases: ["Premier League", "EPL"] },
  { name: "La Liga", aliases: ["La Liga"] },
  { name: "Serie A", aliases: ["Serie A"] },
  { name: "Bundesliga", aliases: ["Bundesliga"] },
  { name: "Ligue 1", aliases: ["Ligue 1"] },
  { name: "UEFA Champions League", aliases: ["UEFA Champions League", "Champions League", "UCL"] },
  { name: "FIFA World Cup", aliases: ["FIFA World Cup", "World Cup"] },
  { name: "UEFA European Championship", aliases: ["UEFA European Championship", "European Championship", "Euros"] },
  { name: "Copa America", aliases: ["Copa America", "Copa América"] },
  { name: "Africa Cup of Nations", aliases: ["Africa Cup of Nations", "AFCON"] },
  { name: "UEFA Europa League", aliases: ["UEFA Europa League", "Europa League"] },
  { name: "UEFA Nations League", aliases: ["UEFA Nations League", "Nations League"] },
];

const WEAK_FOCUS = new Set(["real", "fc", "cf", "ac", "club", "the", "de", "football"]);
const GENERIC_FOCUS = new Set(["city", "united", "hotspur", "athletic", "sporting", "rovers", "wanderers", "town", "county"]);

export function squash(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function hasPhrase(text: string, phrase: string): boolean {
  const needle = squash(phrase);
  if (!needle) return false;
  return ` ${squash(text)} `.includes(` ${needle} `);
}

function extraList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 1);
}

function allClubs(): ClubEntry[] {
  const extras = extraList(process.env.STUDIO_BIG_CLUBS_EXTRA).map((name) => ({
    name,
    tier: "regular" as const,
    aliases: [name],
  }));
  return [...GIANT_CLUBS, ...REGULAR_CLUBS, ...extras];
}

export function matchClub(name: string): ClubEntry | null {
  let best: { club: ClubEntry; len: number } | null = null;
  for (const club of allClubs()) {
    for (const alias of club.aliases) {
      if (squash(alias) === "milan" && hasPhrase(name, "inter")) continue;
      if (!hasPhrase(name, alias)) continue;
      const len = squash(alias).length;
      if (!best || len > best.len) best = { club, len };
    }
  }
  return best?.club ?? null;
}

function matchNamed(name: string, entries: NamedEntry[]): NamedEntry | null {
  let best: { entry: NamedEntry; len: number } | null = null;
  for (const entry of entries) {
    for (const alias of entry.aliases) {
      if (!hasPhrase(name, alias)) continue;
      const len = squash(alias).length;
      if (!best || len > best.len) best = { entry, len };
    }
  }
  return best?.entry ?? null;
}

export function isTopNation(name: string): boolean {
  const extras = extraList(process.env.STUDIO_BIG_NATIONS_EXTRA);
  return [...TOP_NATIONS, ...extras].some((nation) => hasPhrase(name, nation));
}

export function isOtherNation(name: string): boolean {
  return OTHER_NATIONS.some((nation) => hasPhrase(name, nation));
}

export function matchCompetition(name: string): NamedEntry | null {
  return matchNamed(name, COMPETITIONS);
}

/** True when Focus names this subject. "Real" alone does not unlock every Real club. */
export function focusOverrides(names: string[], focus: string): boolean {
  const tokens = squash(focus)
    .split(" ")
    .filter((token) => token.length >= 3 && !WEAK_FOCUS.has(token));
  const distinctive = tokens.filter((token) => !GENERIC_FOCUS.has(token));
  if (!distinctive.length) return false;
  return names.some((name) => distinctive.every((token) => hasPhrase(name, token)));
}

export function primarySubject(subjects: TrendSubject[] | undefined): TrendSubject | null {
  if (!subjects?.length) return null;
  return subjects.find((subject) => subject.role === "primary") ?? subjects[0] ?? null;
}

export function judgeIdea(idea: Pick<TrendIdea, "title" | "subjects">, focus: string): { keep: boolean; reason: string } {
  const subjects = idea.subjects ?? [];
  const primary = primarySubject(subjects);
  if (!primary) return { keep: false, reason: `${idea.title}: no subject declared` };
  if (focusOverrides([primary.name, idea.title], focus)) return { keep: true, reason: `Focus names ${primary.name}` };
  if (primary.kind === "club") {
    const club = matchClub(primary.name);
    if (club) return { keep: true, reason: club.name };
    return { keep: false, reason: `${primary.name} is not a big club` };
  }
  if (primary.kind === "nation") {
    if (isTopNation(primary.name)) return { keep: true, reason: primary.name };
    const note = primary.breakout?.trim() ?? "";
    if (isOtherNation(primary.name) && note.length >= 40) return { keep: true, reason: `${primary.name} breakout` };
    return { keep: false, reason: `${primary.name} is not a top nation and has no breakout case` };
  }
  if (primary.kind === "league" || primary.kind === "competition") {
    const competition = matchCompetition(primary.name);
    if (competition) return { keep: true, reason: competition.name };
    return { keep: false, reason: `${primary.name} is not a major competition` };
  }
  if (primary.kind === "player" || primary.kind === "manager") {
    const club = subjects.find((subject) => subject.kind === "club" && subject.role !== "opponent" && matchClub(subject.name));
    if (club) return { keep: true, reason: `${primary.name} at ${club.name}` };
    return { keep: false, reason: `${primary.name} is not linked to a big club` };
  }
  return { keep: false, reason: `${primary.name} is not an allowed subject` };
}

/** Fanbase part of the score. Giants outrank a Focus override of a small club. */
export function reachFor(idea: Pick<TrendIdea, "title" | "subjects">, focus: string): number {
  const subjects = idea.subjects ?? [];
  const primary = primarySubject(subjects);
  if (!primary) return 0;
  if (primary.kind === "club") {
    const club = matchClub(primary.name);
    if (club) return club.tier === "giant" ? SCORE_CAPS.reach : 12;
  }
  if (primary.kind === "player" || primary.kind === "manager") {
    const linked = subjects.find((subject) => subject.kind === "club" && subject.role !== "opponent" && matchClub(subject.name));
    const club = linked ? matchClub(linked.name) : null;
    if (club) return club.tier === "giant" ? SCORE_CAPS.reach : 12;
  }
  if (primary.kind === "nation" && isTopNation(primary.name)) return 13;
  if ((primary.kind === "league" || primary.kind === "competition") && matchCompetition(primary.name)) return 13;
  if (primary.kind === "nation" && isOtherNation(primary.name) && (primary.breakout?.trim().length ?? 0) >= 40) return 8;
  if (focusOverrides([primary.name, idea.title], focus)) return 4;
  return 0;
}

export function viralScore(parts: TrendIdea["breakdown"]): number {
  const capped = {
    momentum: clamp(parts.momentum, SCORE_CAPS.momentum),
    recency: clamp(parts.recency, SCORE_CAPS.recency),
    demand: clamp(parts.demand, SCORE_CAPS.demand),
    fit: clamp(parts.fit, SCORE_CAPS.fit),
    evergreen: clamp(parts.evergreen, SCORE_CAPS.evergreen),
    rights: clamp(parts.rights, SCORE_CAPS.rights),
    reach: clamp(parts.reach, SCORE_CAPS.reach),
  };
  return capped.momentum + capped.recency + capped.demand + capped.fit + capped.evergreen + capped.rights + capped.reach;
}

function clamp(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
}

export function collectEditorial(batches: TrendIdea[][], focus: string): { ideas: TrendIdea[]; dropped: string[] } {
  const ideas: TrendIdea[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const batch of batches) {
    for (const idea of batch) {
      const verdict = judgeIdea(idea, focus);
      if (!verdict.keep) {
        dropped.push(verdict.reason);
        continue;
      }
      const key = (idea.id || idea.title).trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const breakdown = { ...idea.breakdown, reach: reachFor(idea, focus) };
      ideas.push({ ...idea, breakdown, score: viralScore(breakdown) });
      if (ideas.length >= 12) return { ideas: ideas.sort(byScore), dropped };
    }
    if (ideas.length >= MIN_TREND_IDEAS) break;
  }
  return { ideas: ideas.sort(byScore), dropped };
}

function byScore(a: TrendIdea, b: TrendIdea): number {
  return b.score - a.score;
}

export function searchFocus(owner: string, pass: number): string {
  const big =
    pass === 0
      ? "Manchester City Manchester United Liverpool Arsenal Chelsea Tottenham Real Madrid Barcelona Bayern Munich Champions League"
      : "Real Madrid Barcelona Bayern Liverpool Arsenal Chelsea Manchester City World Cup European Championship";
  const typed = owner.trim();
  return typed ? `${typed} ${big}` : big;
}

export function editorialPrompt(focus: string, dropped: string[]): string {
  const clubs = [...GIANT_CLUBS, ...REGULAR_CLUBS].map((club) => club.name).join(", ");
  const extras = extraList(process.env.STUDIO_BIG_CLUBS_EXTRA);
  const nations = [...TOP_NATIONS, ...extraList(process.env.STUDIO_BIG_NATIONS_EXTRA)].join(", ");
  const competitions = COMPETITIONS.map((item) => item.name).join(", ");
  const retry = dropped.length
    ? `The last pass was filtered. Do not repeat these: ${dropped.slice(0, 12).join("; ")}.`
    : "";
  const focusLine = focus.trim()
    ? `Owner focus: ${focus.trim()}. That name is allowed even if it is not on the lists. Every other idea still has to clear the lists.`
    : "No club was typed in Focus. Do not centre a story on a smaller club.";
  return [
    "Editorial filter. Ideas that fail it are thrown away. Do not pad the list with smaller clubs.",
    `Big clubs: ${clubs}${extras.length ? `, ${extras.join(", ")}` : ""}.`,
    `Top nations: ${nations}.`,
    `Other nations are allowed only as a breakout global story, with subjects[].breakout explaining why. Example: Morocco at the 2022 World Cup.`,
    `Competitions and leagues: ${competitions}.`,
    "Players and managers count only when a subject names the big club they are at, joining, or linked to.",
    "A smaller club may be role opponent. It must not be the primary subject.",
    focusLine,
    retry,
    'Each idea needs subjects: [{ "name", "kind": "club"|"nation"|"league"|"competition"|"player"|"manager", "role": "primary"|"opponent"|"linked", "breakout": "only for a breakout nation" }]. Exactly one primary.',
  ]
    .filter(Boolean)
    .join("\n");
}
