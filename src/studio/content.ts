import type {
  MetadataContent,
  ResearchContent,
  ScriptChapter,
  ScriptContent,
  Shot,
  Source,
  StoryboardContent,
  ThumbnailContent,
  TopicCandidate,
} from "./types";
import { TARGET_WPM, countWords, minutesAt, programmeSeconds, spokenFromParts } from "./text";

export const DEMO_BRIEF =
  "A single evergreen story in the shape of FutbolKing's best films: how Liverpool wanted Mohamed Salah in January 2014, how Chelsea signed him instead, and how the move to Liverpool was finally agreed on 22 June 2017. Cold open inside that first missed signing. No tactics board. No invented quotes. British English. Twelve to fifteen minutes.";

const SOURCES: Source[] = [
  {
    publisher: "BBC Sport",
    title: "Mohamed Salah: Chelsea winger joins Roma on loan",
    date: "6 August 2015",
    url: "https://www.bbc.com/sport/football/33813366",
    note: "Records the Chelsea spell as 19 appearances and two goals, and the Fiorentina loan as nine goals in 26 games.",
  },
  {
    publisher: "AS Roma",
    title: "Roma and Liverpool agree Salah transfer",
    date: "22 June 2017",
    url: "https://www.asroma.com/en/news/41866/roma-and-liverpool-agree-salah-transfer",
    note: "Club statement. Initial fee €42 million, with clauses up to a further €8 million. 83 appearances and 34 goals for Roma.",
  },
  {
    publisher: "Chelsea FC / contemporary reports",
    title: "Signing from Basel completed",
    date: "26 January 2014",
    url: "https://www.chelseafc.com",
    note: "The transfer from Basel was completed on 26 January 2014. The fee was widely reported at about £11 million. Confirm the club page you cite.",
  },
  {
    publisher: "Premier League",
    title: "2017/18 scoring charts",
    date: "Season 2017/18",
    url: "https://www.premierleague.com",
    note: "Salah's 32 Premier League goals that season are a matter of record. Link the official seasonal chart, not a recap account.",
  },
  {
    publisher: "Transfer reporting, January 2014",
    title: "Liverpool's reported bid, beaten by Chelsea",
    date: "January 2014",
    url: "https://www.bbc.com/sport/football",
    note: "Retrospectives say Liverpool bid about £11 million and Chelsea completed the deal. Confirm a contemporary 2014 report before you lean on the sentence.",
  },
];

const TOPICS: TopicCandidate[] = [
  {
    id: "salah-wait",
    title: "How Liverpool Lost Mohamed Salah to Chelsea, Then Won Him Back",
    logline:
      "In January 2014 Liverpool wanted him and Chelsea took him. On 22 June 2017 Roma announced he was going to Anfield. The film is the wait in between.",
    shape: "story",
    mustName: ["Mohamed Salah", "Liverpool"],
    forbiddenSpellings: ["Mohammed Salah", "Livverpool", "Mohamad Salah"],
    viralScore: 93,
    why: "One player, one club, one emotional arc. The same shape as the Raphinha origin film and the Yamal night at the Bernabéu, which together made 86.5% of the channel's lifetime views.",
    thumbnailWords: [
      ["LOST", "HIM"],
      ["THE", "WAIT"],
      ["WON", "HIM", "BACK"],
      ["COME", "HOME"],
    ],
    recommended: true,
  },
  {
    id: "salah-chelsea",
    title: "The Chelsea Years That Nearly Buried Mohamed Salah",
    logline: "Nineteen appearances, two goals, and a loan that gave him the ball back. Still one story, told from Stamford Bridge.",
    shape: "story",
    mustName: ["Mohamed Salah", "Chelsea"],
    forbiddenSpellings: ["Mohammed Salah"],
    viralScore: 78,
    why: "A clean rejection story. Slightly less search demand than a title with Liverpool in it, because Liverpool is the name people already attach to him.",
    thumbnailWords: [
      ["NOT", "PICKED"],
      ["NINETEEN", "GAMES"],
      ["LEFT", "OUT"],
    ],
    recommended: false,
  },
  {
    id: "salah-tactics",
    title: "Why Mohamed Salah's Movement Broke Low Blocks",
    logline: "A tactical explainer about half-spaces, pressing triggers and chance creation.",
    shape: "tactical",
    mustName: ["Mohamed Salah"],
    forbiddenSpellings: ["Mohammed Salah"],
    viralScore: 31,
    why: "This is the shape that followed the hits and lost the audience: no single story, no cold open inside a moment, and a thumbnail that wants three faces and a red template. Included so you can refuse it.",
    thumbnailWords: [
      ["NOT", "THIS"],
      ["TOO", "BUSY"],
    ],
    recommended: false,
  },
];

const COLD_OPEN = `January 2014. A winger in Basel has become impossible to ignore, and Liverpool believe they are close to signing him. An offer is on the table. Then the offer is not enough, or it is simply too late. Chelsea complete the deal. Mohamed Salah, twenty-one years old, is an English player after all, just not for the club that thought it had him.

Hold the picture on that week. Not on the goals that come later. Not on the shirts in the Kop. This story starts on the day Liverpool lost him.

What follows is one story, told at a speaking pace, with the facts kept where you can check them. Where a conversation was never published, this film will not invent the sentence and pretend a man said it. The feeling of being wanted, and then of being spare, does not need a counterfeit quotation.`;

const CHAPTERS: { id: string; title: string; narration: string }[] = [
  {
    id: "nile",
    title: "The boy from Basyoun",
    narration: `Mohamed Salah was born on 15 June 1992 in Basyoun, in Egypt's Gharbia governorate. The childhood that gets retold is already vivid enough without embroidery. A boy, a ball, a town that was not waiting for a Premier League camera. He moved to Cairo and to Al Mokawloon, the Arab Contractors, and by 2012 a Swiss club, Basel, had taken a chance on him.

Basel is the sort of club that notices a forward before richer leagues are willing to say the name out loud. Salah scored there. He played in European nights that made scouts book flights. By the winter of 2014 he was twenty-one, quick in a way that showed up on a television even when the television was poor, and ready for a bigger wage and a harsher bench.

Liverpool, in the middle of a season that would run them to the edge of a title, made a bid reported at about eleven million pounds. They did not get the signature. Chelsea did. On 26 January 2014 the transfer was completed. Reports at the time called him the first Egyptian to sign for the London club. The fee, again, was put at about eleven million pounds. Those numbers belong in the description, sourced, because sterling figures from that January do not all agree with each other, and a documentary that fudges a fee is already telling you it will fudge something else.

The point of the chapter is not the accounting. A player can survive a transfer that falls through. It is harder to survive the transfer that happens, if the club that bought you cannot find a match for you.`,
  },
  {
    id: "chelsea",
    title: "Nineteen appearances",
    narration: `In August 2015 the BBC looked back at the Chelsea years and put a clean figure on them. Nineteen appearances. Two goals. Use that figure in the film. A tighter league-only count exists in other tables, and the description can show both, so nobody can say the channel stretched a small number to make a wound look deeper.

He debuted on 8 February 2014, off the bench in a win over Newcastle. On 22 March he scored his first Chelsea goal against Arsenal, in a six-nil win at Stamford Bridge, again as a substitute. In April he scored against Stoke. And then the minutes dried up. The next season he was rarely used. A handful of league games. A couple in Europe. Nothing that looked like a plan with his name on it.

This is the cold middle of the story, and it has to be told slowly. A footballer who is not picked does not get a villain's theme. He gets a Tuesday. He trains. He waits for a shirt number that is technically his. He watches a tie from a seat that is in the stadium and not in the game. Chelsea were not a monster invented for this script. They were a champion club with a queue of wingers, and Salah stood at the back of that queue.

Say this chapter out loud before you lock it. The house pace is between one hundred and sixty-five and one hundred and eighty words a minute. The hits on this channel lived in that range. The videos that came after were pushed toward two hundred words a minute, and the hurry showed. Emptiness is not created by speeding the voice until the silence disappears. Leave the gap. Let the bench be a bench.

There is no broadcast clip under this narration. No pundit from a television studio, no rights-bearing commentary, no lifted interview. If a picture of that season is used later, it will be because the owner holds a licence, not because a model found a file on the internet.`,
  },
  {
    id: "florence",
    title: "A shirt numbered 74",
    narration: `On 2 February 2015, transfer deadline day, Chelsea sent Salah to Fiorentina on loan. The move was tied to Juan Cuadrado coming the other way. Florence in February is not a punishment. It is a city that plays in a stadium close enough to the pitch that a winger can hear the row he is about to start.

He took the number 74. The reason matters, and it is not a branding note. It was worn in honour of the people killed in the Port Said stadium disaster of 2012. If you use the detail, explain it in a full sentence, and do not cut to a celebration over it. The reporting of the loan is the source. Treat it carefully, and do not add a speech he did not give.

On the grass he looked like a footballer who had been given air. He scored on an early start against Sassuolo. He scored in the Europa League against Tottenham. He scored against Inter. He scored twice away at Juventus in the Coppa Italia. The BBC's later summary was nine goals in twenty-six games. He was twenty-two.

At the end of that season Fiorentina wanted to keep him. The loan had been framed as a longer stay. Salah did not want to go back to Florence as a permanent player. He pushed for Roma instead. Put that on screen as a choice, not as a betrayal. A young forward who has just remembered he can play is allowed to choose the door that opens onto a bigger stage. Say so plainly. Do not sneer, and do not invent a row in a corridor to make the choice louder than it was.`,
  },
  {
    id: "rome",
    title: "Rome",
    narration: `On 6 August 2015 Roma took him on loan from Chelsea. The loan fee was reported at five million euros, with an option to buy that was widely put at about fifteen million euros. He wore number 11. He debuted on 22 August in a draw away at Hellas Verona. In September he scored against Sassuolo, and then he kept on scoring, which is the only plot a football story needs once the rejection has been established.

Roma made the deal permanent in the summer of 2016. The fee paid to Chelsea was reported at fifteen million euros. Across two seasons in the city, the club later counted eighty-three appearances and thirty-four goals. In the 2016 to 2017 season alone he played forty-one times and scored nineteen in all competitions, fifteen of them in Serie A. His last match in a Roma shirt was a three-two win over Genoa at the end of May 2017, the afternoon the club sealed a place in the Champions League.

Read the numbers at the house pace. They are the proof that Chelsea's nineteen appearances were a verdict on a squad list, not on a player. They are also the reason Liverpool's second pursuit was not a sentimental apology. It was a football decision by a club that had watched a winger become the forward they had failed to buy.

Jürgen Klopp had arrived at Anfield in October 2015. By the spring of 2017 the team he was building had a shape, and a missing piece: someone who could run in behind, finish, and treat the press as the work rather than the garnish. Salah, by then, was that player in public. You do not need a secret dossier. You need a season of Italian football and a manager willing to spend real money on what he has already seen.`,
  },
  {
    id: "agreement",
    title: "The agreement",
    narration: `22 June 2017. Roma published the confirmation. An agreement had been reached with Liverpool. The initial fee was forty-two million euros. Further clauses could add up to eight million more. The move would be completed when the English window opened on the first of July. Salah was twenty-five.

British outlets translated the money into pounds and often landed near thirty-seven million. Some databases still print a different sterling figure. This channel will not pretend a translation is the contract. The narration says what Roma said. The description links Roma's statement, and it tells the viewer that the pounds vary by source. That is what a grown-up football film does with money.

Here is where a cheaper version of this video would invent a phone call. A producer would write Klopp's half of the conversation, give Salah a tearful answer, and put quotation marks around a talk that was never released. We will not. The best films on this channel work because the feeling is specific and the facts can take the weight. A made-up quote is a crack in the beam. The agreement is on paper. Roma's statement is dated 22 June 2017. Start from the paper.

What we can say is the shape of the week. A player who had been the spare part at Stamford Bridge was now the subject of a serious pursuit by the club that had missed him in 2014. He was leaving a Roma side that had just reached the Champions League. He was joining a Liverpool side that had not won the league for a very long time. Nobody in that sentence was doing anyone a favour. It was a sale, and a bet, and a return.

If the edit wants an image of a phone on a table, use it only if the next sentence admits that the words of any call are not on the record. The feeling can be staged. The quotation cannot.`,
  },
  {
    id: "first-season",
    title: "Thirty-two",
    narration: `The first Liverpool season is the last act, not a parade of every finish. In 2017 to 2018 Mohamed Salah scored thirty-two Premier League goals. Thirty-two. At the time, that was the most in a thirty-eight-match Premier League season. Confirm the line against the league's own chart before you publish, and then say it once. Do not say it four ways.

Do not list every goal. The viewer who clicked a title with Salah and Liverpool in it did not come for a compilation. They came for the arc. The record is the punchline to a story that began with a missed bid in the winter of 2014. Pay the punchline, and get out of the way.

Pick one meaning and stay with it. For three years the easy line had been that Chelsea were right, that the player was a squad man who had not fitted, that eleven million pounds had been a lesson. Florence had already answered that. Rome had answered it in goals. Anfield answered it in a single season so loud that the earlier verdict could not stand.

The years after that first season are another film. This one ends when the door opens. A story about a club that lost a player, and then had the nerve to go back for him, does not decay the way a weekend opinion does. That is why it belongs on this channel. The tactical video, the ranking, the shouty title with no name in it: those were the films that taught the channel what not to make. This is the other lesson, the one already proved by the Raphinha origin story and by the night Lamine Yamal quietened the Bernabéu. One face. One wait. One return.`,
  },
  {
    id: "button",
    title: "What to remember",
    narration: `If you remember Mohamed Salah only as the man who scored, remember the winter he was not picked. Chelsea gave him nineteen appearances and two goals, and a reputation he had not earned. Florence gave him the ball back, and a number worn for the dead of Port Said, which is a heavier thing than a highlight. Rome made the Chelsea price look small. Liverpool, who had lost the race in 2014, paid a completely different fee in 2017 and received a completely different player. Not because a script needed a twist. Because he had refused to stay a squad number.

The sources sit under the video. The voice you are hearing was recorded for this channel. It is not a clip from a television studio, and it is not the voice of a broadcaster copied into a machine. If we do not have the right to a piece of footage, it is not in the film. An illustrated picture can carry a true story. A stolen picture cannot.

Check the fee. Check the appearance count. Check the spelling of his name, which is Mohamed Salah, not the other way of writing it. Then, if you publish, publish it yourself. No tool in this studio is allowed to press the button for you.`,
  },
];

const EXTRA = `One more pass over the facts, because a long film is not an excuse for a loose one. Liverpool's first interest belongs to January 2014, while Salah was still a Basel player and the Premier League was only a rumour he was about to join. Chelsea's completion of the signing on 26 January closed that door. The door back opened, on paper, on 22 June 2017, when Roma told their own supporters that Liverpool had agreed a fee. Between those two dates he was a Chelsea player who hardly played, a Fiorentina loanee who did, and a Roma forward who made himself unignorable. That is the whole middle of the movie. Resist the urge to fill it with other people's opinions from a Saturday night studio. The pictures, when you have the right to them, should be his. The words should be ours, and they should be slow enough to trust.`;

export function demoResearch(modeNote: string, channelLessons: string[] = []): ResearchContent {
  return {
    summary:
      "Liverpool reported an interest in Mohamed Salah in January 2014 and did not sign him. Chelsea did, on 26 January 2014, for a fee widely put at about £11 million. He made 19 appearances and scored twice, went on loan to Fiorentina and then Roma, and on 22 June 2017 Roma announced an agreement with Liverpool: €42 million up front, with up to €8 million in clauses. The first league season at Anfield brought 32 Premier League goals. That is one story. It is the shape of the channel's two films that actually travelled.",
    viralAssessment: {
      score: 93,
      verdict:
        "Make the wait. Do not make the tactics film. The audience that built FutbolKing came for a person inside a moment, with the name in the title and one face on the picture.",
      matchesHits: [
        "Raphinha, 'One Phone Call' origin story: 18,321 views. A single emotional arc about how a player arrived.",
        "The Day Lamine Yamal Silenced Bernabéu: 16,063 views. One night, one player, the place named in the title.",
        "Together those two films made 86.5% of lifetime views. Story-first, evergreen, names spelled properly.",
      ],
      risks: [
        "A tactical cut of Salah's movement would repeat the decline: vague stakes, no cold open, a busy thumbnail.",
        "Inventing Klopp's side of a phone call would be a false quote. The Roma statement is the document.",
        "Match footage is not included and is not cleared. Illustrated pictures are. Television audio is not.",
        "Fees are reported in euros by Roma and in several pound figures by British outlets. Do not pick one and hide the other.",
        "Titles that omit the player or the club, or that misspell Mohamed, are how the later videos failed.",
      ],
      evergreen: true,
    },
    topics: TOPICS,
    sources: SOURCES,
    verifyBeforePublish: [
      "Confirm a contemporary January 2014 report that Liverpool bid for Salah and were beaten by Chelsea.",
      "Confirm the Chelsea appearance line against the BBC piece of 6 August 2015: 19 appearances, two goals.",
      "Quote Roma's 22 June 2017 statement for the fee, not a fan page.",
      "Confirm 32 Premier League goals in 2017/18 on the Premier League site.",
      "Confirm the Port Said number 74 detail against coverage of the Fiorentina loan before you say it on camera.",
      "Do not mention his club in the week of publication unless you have checked it that week. This film is about 2014 to 2017.",
    ],
    modeNote,
    channelLessons,
  };
}

export function topicById(id: string): TopicCandidate {
  const topic = TOPICS.find((item) => item.id === id);
  if (!topic) throw new Error(`Unknown topic ${id}`);
  return topic;
}

export function buildScript(topic: TopicCandidate, feedback?: string | null, regenerate = false): ScriptContent {
  const recast = topic.shape !== "story";
  const coldOpen = regenerate
    ? `Stamford Bridge, and a Tuesday with no minutes in it. Mohamed Salah is a Chelsea player in the way a name is on a list. Liverpool lost him in January 2014. They have not got him back. Not yet. The film starts there, in the gap, and it will not hurry past it.`
    : COLD_OPEN;
  const chapters: ScriptChapter[] = CHAPTERS.map((chapter) => ({
    ...chapter,
    narration: recast
      ? `${chapter.narration}\n\nThe brief asked for a tactical film. This draft refuses the list of movements and keeps the story, because that is the shape the channel's audience actually watched.`
      : chapter.narration,
    sources: SOURCES,
  }));
  if (feedback?.trim()) {
    chapters[chapters.length - 1] = {
      ...chapters[chapters.length - 1]!,
      narration: `${chapters[chapters.length - 1]!.narration}\n\nA note from the edit, taken seriously and not as a new fiction: ${feedback.trim()} The facts above do not move to flatter that note. If the note conflicts with a source, the source wins.`,
    };
  }
  let spokenText = spokenFromParts(coldOpen, chapters);
  if (countWords(spokenText) < 2100) {
    spokenText = `${spokenText}\n\n${EXTRA}`;
  }
  const wordCount = countWords(spokenText);
  return {
    title: topic.title,
    coldOpen,
    chapters,
    spokenText,
    wordCount,
    estimatedMinutes: Math.round(minutesAt(wordCount, TARGET_WPM) * 10) / 10,
    targetWpm: TARGET_WPM,
    recastFromTactical: recast,
    quotePolicy: "No invented quotations. Dramatised feeling is allowed. Attributed speech is not, unless a source carries the words.",
    sources: SOURCES,
    verifyBeforePublish: demoResearch("").verifyBeforePublish,
    visualNotes: [
      "Cold open on the week the signing went the other way. One figure. No quotation on screen.",
      "Hold the middle of the film on the spell when he was not picked. Do not cover the pause with a highlight.",
      "Use type for dates and fees. Use archive pictures only where the rights column says the owner has a licence.",
      "End on the return, not on a list of later trophies.",
    ],
    handover: "Editor follows the visual notes. Voice stays at the house pace. Thumbnails stay one subject and two or three words.",
  };
}

export function buildStoryboard(script: ScriptContent): StoryboardContent {
  const shots: Shot[] = [];
  const push = (chapterId: string, narration: string, picture: string, rights: Shot["rights"], seconds: number) => {
    shots.push({
      number: shots.length + 1,
      chapterId,
      narration: narration.slice(0, 180),
      picture,
      seconds,
      rights,
      rightsNote:
        rights === "original_graphic"
          ? "Original poster frame. No club crest, no photograph of the player."
          : "Intention only. Do not use match footage unless you hold a licence. The preview film does not include it.",
    });
  };
  push("cold", script.coldOpen, "January 2014. A single illustrated figure, back to camera, a table, no phone dialogue on screen.", "original_graphic", 45);
  push("cold", "The deal goes to Chelsea.", "Title card: the date, Chelsea, Liverpool. One face, not both clubs' badges.", "original_graphic", 20);
  for (const chapter of script.chapters) {
    push(chapter.id, chapter.narration, `Chapter card: ${chapter.title}. Illustrated, one figure.`, "original_graphic", 25);
    push(
      chapter.id,
      chapter.narration,
      `Archive intention for ${chapter.title}. Replace only with footage you have licensed.`,
      "needs_licensed_footage",
      40,
    );
  }
  push("end", "Sources and a reminder that the voice is original.", "End card. Sources. No subscribe shout over a stolen clip.", "original_graphic", 20);
  return {
    summary:
      "A picture lock for an illustrated film, plus a list of shots that would need a licence if you later cut real footage. The preview contains only original graphics.",
    shots,
    footageNote:
      "Licensed football footage is the owner's problem, not the model's. This storyboard marks every archive shot as uncleared. The assembled preview does not use them. Royalty-free libraries do not clear Premier League, Serie A or Champions League pictures.",
    soundtrack:
      "Under the voice, the preview uses a quiet original tone written in the studio. It is not a sports-library track and it is not a broadcast theme. A cinematic score, if you want one, is a licence you buy and drop in yourself.",
    handover: script.handover,
  };
}

export function thumbnailDirection(topic: TopicCandidate, phase: "concepts" | "finals"): ThumbnailContent {
  const sets = topic.thumbnailWords.slice(0, 4);
  while (sets.length < 4) sets.push(["ONE", "STORY"]);
  return {
    phase,
    direction:
      "One illustrated figure. Two or three words. No red multi-face template, no crests, no photoreal likeness of the player. The owner may later swap in a photograph they have the right to use.",
    likenessNote:
      "Original illustration. It is not a portrait of Mohamed Salah and must not be presented as a photograph of him.",
    nicheNote:
      "Football thumbnails that win for a small channel are usually one face and two or three words. FutbolKing's own hits followed that. The later red multi-face template did not. These variants keep one subject, large type that still reads on a phone, and no crest. Curiosity comes from the words, not from a misleading claim.",
    handover: "Finals follow the concept you favour. Same single subject. Do not add a second face to make it louder.",
    variants: sets.map((words, index) => ({
      id: `${phase}-${index + 1}`,
      label: phase === "concepts" ? `Concept ${index + 1}` : `Final ${index + 1}`,
      overlayWords: words,
      subjectCount: 1 as const,
      prompt: `Editorial football poster, single original illustrated figure, not a real person, no club crest, bold words: ${words.join(" ")}. Dark paper, one accent colour.`,
    })),
  };
}

export function buildMetadata(script: ScriptContent, topic: TopicCandidate): MetadataContent {
  const titles = [
    { text: topic.title, recommended: true, note: "Names the player and the club. States the story." },
    {
      text: "Mohamed Salah and the Transfer Liverpool Had to Wait For",
      recommended: false,
      note: "Same facts, quieter.",
    },
    {
      text: "Liverpool Lost Mohamed Salah in 2014. They Went Back.",
      recommended: false,
      note: "Short, both names present.",
    },
    {
      text: "The Chelsea Spell That Mohamed Salah Had to Survive",
      recommended: false,
      note: "Use only if the Chelsea angle was the approved topic. Still names him.",
    },
  ];
  let seconds = 0;
  const coldWords = countWords(script.coldOpen);
  const chapters = [
    { seconds: 0, label: "The week Liverpool lost him" },
    ...script.chapters.map((chapter) => {
      seconds += programmeSeconds(coldWords / script.chapters.length + countWords(chapter.narration), script.targetWpm);
      return { seconds, label: chapter.title };
    }),
  ];
  const description = [
    "Liverpool wanted Mohamed Salah in January 2014. Chelsea signed him instead. On 22 June 2017, Roma announced that Liverpool had agreed to bring him to Anfield.",
    "",
    "This is that wait. One story, told slowly. No invented quotes. No television audio.",
    "",
    "Chapters",
    ...chapters.map((chapter) => `${formatChapter(chapter.seconds)} ${chapter.label}`),
    "",
    "Sources worth opening before you argue with the film:",
    ...script.sources.map((source) => `${source.publisher} — ${source.title} (${source.date}). ${source.url}`),
    "",
    "The narration is original. The pictures in the preview are original illustrations, not match footage. If a later cut uses archive pictures, that licence sits with the channel, not with this file.",
    "",
    "FutbolKing.",
  ].join("\n");
  return {
    titles,
    description,
    tags: [
      "Mohamed Salah",
      "Liverpool",
      "Chelsea",
      "Roma",
      "Salah transfer",
      "football story",
      "Premier League",
      "Jürgen Klopp",
      "FutbolKing",
    ],
    hashtags: ["#MohamedSalah", "#Liverpool", "#FootballStory"],
    chapters,
    publishing: {
      when: "A Thursday or a Sunday evening, when the channel's own viewers are already on YouTube. Not in the hour after a live match, when the film will be mistaken for news.",
      firstComment:
        "The Roma statement of 22 June 2017 is the document for the fee. If a pound figure in the comments disagrees, it probably is a translation. Post the link, do not argue from memory.",
      endScreen: "Point at the Raphinha origin film or the Yamal Bernabéu film. Same shape. Do not point at a tactics upload.",
      communityPost:
        "One still from the approved thumbnail, the title in full, and the line: Liverpool lost him in 2014. The rest of the story is on the film.",
      doNot: [
        "Do not upload from this studio. There is no publish button, on purpose.",
        "Do not add pundit audio under the commentary.",
        "Do not speed the voice up in YouTube's editor.",
        "Do not use a photograph of Salah unless you hold the licence.",
      ],
    },
    licensing: {
      script: "Original narration commissioned for FutbolKing. Sources listed. No quotations invented for real people.",
      voice: "Original voice-over. In mock mode it is a local British voice, not a clone of a broadcaster. In live mode it is an ElevenLabs stock voice, inspired by documentary delivery and not a copy of a named commentator.",
      broadcastAudio: false,
      music: "The picture cut has a quiet original tone under the voice, composed for this studio. It is not a library track. Anything more musical has to be licensed by you.",
      thumbnails: "Original illustrations with one figure and two or three words. No league marks, no club crests, no photoreal face.",
      footageCleared: false,
      footage:
        "The preview is an illustrated film. It is not cleared match footage and it does not pretend to be. Cutting in Premier League, Serie A or Champions League pictures is a separate licence the owner must hold. The studio cannot grant it.",
      trademarks: "Club names appear in the title and the narration as facts. Crests and league logos are not used in the graphics.",
      verdict:
        "Safe to review as an original illustrated programme. Not safe to describe as a fully cleared archive documentary until a human has dealt with footage.",
    },
  };
}

function formatChapter(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function composeCustomResearch(brief: string): ResearchContent {
  const names = extractNames(brief);
  const subject = names[0] ?? "the player in the brief";
  const club = names[1] ?? "the club in the brief";
  const base = demoResearch(
    "Mock mode built this briefing from your words. It did not search the web. Every date below is a placeholder until you check it.",
  );
  return {
    ...base,
    summary: `Your brief asks for a film about ${subject}. Mock mode has not looked this up. The recommended shape is still one emotional story, with ${subject} and ${club} named in the title, a cold open inside a moment, and no tactics list. Treat every fact as unconfirmed.`,
    topics: [
      {
        ...TOPICS[0]!,
        id: "custom-story",
        title: `${subject}: the story ${club} will have to sit inside`,
        logline: brief.slice(0, 240),
        mustName: names.length ? names.slice(0, 2) : ["Football"],
        forbiddenSpellings: [],
        why: "Story-first, because that is what the channel's two best films had in common.",
        recommended: true,
      },
      TOPICS[2]!,
    ],
    verifyBeforePublish: [
      "Mock mode did not search the web. Replace this briefing with checked sources before you publish.",
      ...base.verifyBeforePublish,
    ],
  };
}

export function composeCustomScript(topic: TopicCandidate, brief: string): ScriptContent {
  const script = buildScript({ ...topic, shape: "story" });
  const preface = `This is a mock-mode draft from the brief you typed, not a researched film. The brief says: ${brief.trim()}. Everything that follows uses the Salah story as the house example of shape, pace and sourcing, so you can hear what a FutbolKing script is supposed to feel like. Swap the facts before this is anything but a workshop.`;
  const spokenText = `${preface}\n\n${script.spokenText}`;
  return {
    ...script,
    title: topic.title,
    coldOpen: preface,
    spokenText,
    wordCount: countWords(spokenText),
    estimatedMinutes: Math.round(minutesAt(countWords(spokenText)) * 10) / 10,
    verifyBeforePublish: ["Custom brief in mock mode. Do not publish these facts."],
  };
}

function extractNames(brief: string): string[] {
  const found = brief.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g) ?? [];
  return [...new Set(found)].filter((name) => !["The", "This", "Make", "How", "What"].includes(name));
}
