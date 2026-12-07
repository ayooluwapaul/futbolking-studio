import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EDITORIAL_LINE,
  collectEditorial,
  judgeIdea,
  reachFor,
  searchFocus,
} from "../src/lib/trends/bigClubs";
import { sampleTrends } from "../src/studio/trends";
import type { TrendIdea, TrendSubject } from "../src/studio/types";

function idea(title: string, subjects: TrendSubject[], id = title): TrendIdea {
  return {
    id,
    title,
    hook: "A story long enough to keep on the desk.",
    whyNow: "The sources are dated and inside the window.",
    score: 0,
    breakdown: { momentum: 10, recency: 8, demand: 8, fit: 10, evergreen: 6, rights: 5, reach: 0 },
    shelfLife: "weeks",
    confidence: "The sources agree on the event.",
    estimateNote: "This score is an estimate, not a guarantee.",
    sources: [],
    subjects,
    sample: false,
  };
}

const liverpool = idea("How Liverpool agreed the deal", [{ name: "Liverpool", kind: "club", role: "primary" }], "liverpool");
const elche = idea("How Elche spent the week", [{ name: "Elche", kind: "club", role: "primary" }], "elche");
const betis = idea("How Real Betis changed the side", [{ name: "Real Betis", kind: "club", role: "primary" }], "betis");

describe("big club editorial filter", () => {
  it("keeps a big club and drops Elche and Real Betis", () => {
    expect(judgeIdea(liverpool, "").keep).toBe(true);
    expect(judgeIdea(elche, "").keep).toBe(false);
    expect(judgeIdea(betis, "").keep).toBe(false);
    expect(judgeIdea(elche, "").reason).toMatch(/Elche/);
    expect(judgeIdea(betis, "").reason).toMatch(/Real Betis/);
  });

  it("lets Real Betis through only when Focus names that club", () => {
    expect(judgeIdea(betis, "Real Betis").keep).toBe(true);
    expect(judgeIdea(betis, "Betis").keep).toBe(true);
    expect(judgeIdea(elche, "Real Betis").keep).toBe(false);
    expect(judgeIdea(betis, "Real").keep).toBe(false);
  });

  it("keeps a breakout nation when the global story is explained", () => {
    const morocco = idea("The night Morocco removed Spain", [
      {
        name: "Morocco",
        kind: "nation",
        role: "primary",
        breakout: "Morocco's 2022 World Cup run reached the semi-finals and became a global story.",
      },
    ]);
    const quiet = idea("Morocco played a friendly", [{ name: "Morocco", kind: "nation", role: "primary" }]);
    const fakeNation = idea("Elche as a nation", [
      { name: "Elche", kind: "nation", role: "primary", breakout: "This sentence is long enough to look like a justification but Elche is a club." },
    ]);
    expect(judgeIdea(morocco, "").keep).toBe(true);
    expect(judgeIdea(quiet, "").keep).toBe(false);
    expect(judgeIdea(fakeNation, "").keep).toBe(false);
  });

  it("keeps a major competition and a player at a big club", () => {
    const cup = idea("How the Champions League final turned", [{ name: "Champions League", kind: "competition", role: "primary" }]);
    const player = idea("The week Pedri stayed", [
      { name: "Pedri", kind: "player", role: "primary" },
      { name: "Barcelona", kind: "club", role: "linked" },
    ]);
    const smallPlayer = idea("A winger at Elche", [
      { name: "A winger", kind: "player", role: "primary" },
      { name: "Elche", kind: "club", role: "linked" },
    ]);
    expect(judgeIdea(cup, "").keep).toBe(true);
    expect(judgeIdea(player, "").keep).toBe(true);
    expect(judgeIdea(smallPlayer, "").keep).toBe(false);
  });

  it("allows a small club only as the opponent", () => {
    const bigNight = idea("How Liverpool beat Elche", [
      { name: "Liverpool", kind: "club", role: "primary" },
      { name: "Elche", kind: "club", role: "opponent" },
    ]);
    const smallNight = idea("How Elche beat Liverpool", [
      { name: "Elche", kind: "club", role: "primary" },
      { name: "Liverpool", kind: "club", role: "opponent" },
    ]);
    expect(judgeIdea(bigNight, "").keep).toBe(true);
    expect(judgeIdea(smallNight, "").keep).toBe(false);
  });

  it("scores a giant club's reach above a Focus override", () => {
    const madrid = idea("Real Madrid", [{ name: "Real Madrid", kind: "club", role: "primary" }]);
    const ajax = idea("Ajax", [{ name: "Ajax", kind: "club", role: "primary" }]);
    expect(reachFor(madrid, "")).toBe(15);
    expect(reachFor(ajax, "")).toBe(12);
    expect(reachFor(betis, "Real Betis")).toBe(4);
    expect(reachFor(madrid, "")).toBeGreaterThan(reachFor(betis, "Real Betis"));
  });

  it("uses a later pass to reach eight ideas instead of keeping small clubs", () => {
    const more = ["Arsenal", "Chelsea", "Bayern Munich", "Barcelona", "Juventus", "Paris Saint-Germain", "Inter"].map((name) =>
      idea(name, [{ name, kind: "club", role: "primary" }], name),
    );
    const first = [liverpool, elche, betis];
    const desk = collectEditorial([first, more], "");
    expect(desk.ideas).toHaveLength(8);
    expect(desk.ideas.some((item) => item.id === "elche" || item.id === "betis")).toBe(false);
    expect(desk.dropped.some((reason) => reason.includes("Elche"))).toBe(true);
    expect(desk.dropped.some((reason) => reason.includes("Real Betis"))).toBe(true);
  });

  it("treats an env extra as an allowed club", () => {
    const previous = process.env.STUDIO_BIG_CLUBS_EXTRA;
    process.env.STUDIO_BIG_CLUBS_EXTRA = "Elche";
    expect(judgeIdea(elche, "").keep).toBe(true);
    if (previous === undefined) delete process.env.STUDIO_BIG_CLUBS_EXTRA;
    else process.env.STUDIO_BIG_CLUBS_EXTRA = previous;
    expect(judgeIdea(elche, "").keep).toBe(false);
  });

  it("keeps the sample pack inside the filter", () => {
    const sample = sampleTrends();
    expect(sample.ideas.length).toBeGreaterThanOrEqual(8);
    for (const item of sample.ideas) {
      expect(judgeIdea(item, "").keep, item.title).toBe(true);
      expect(item.breakdown.reach).toBeGreaterThan(0);
    }
    expect(sample.ideas.map((item) => item.id)).not.toContain("leicester-2016");
    expect(EDITORIAL_LINE).toBe("Big clubs & top nations only, type a team in Focus to override");
    expect(readFileSync("src/components/job-desk.tsx", "utf8")).toContain("EDITORIAL_LINE");
  });

  it("still searches the typed focus on a later pass", () => {
    expect(searchFocus("Real Betis", 1)).toContain("Real Betis");
    expect(searchFocus("", 0)).toContain("Liverpool");
  });
});
