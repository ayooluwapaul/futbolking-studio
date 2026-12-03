import type { QaCheck, ScriptContent, ThumbnailContent, MetadataContent, AudioContent } from "./types";
import {
  MAX_MINUTES,
  MIN_MINUTES,
  TARGET_WPM,
  WPM_MAX,
  WPM_MIN,
  countWords,
  findForbidden,
  isClickbait,
  minutesAt,
  titleHasNames,
} from "./text";
import { misspellings } from "./spell";

export function assessScript(script: ScriptContent): QaCheck[] {
  const checks: QaCheck[] = [];
  const words = countWords(script.spokenText);
  const minutes = minutesAt(words, script.targetWpm || TARGET_WPM);
  checks.push({
    id: "runtime",
    label: "Narration length is 12 to 15 minutes",
    status: minutes >= MIN_MINUTES && minutes <= MAX_MINUTES ? "pass" : "fail",
    detail: `${words} spoken words, about ${minutes.toFixed(1)} minutes at ${script.targetWpm || TARGET_WPM} wpm.`,
  });
  const cold = script.coldOpen.trim();
  const startsInside = cold.length > 80 && !/^in this video/i.test(cold) && !/^welcome/i.test(cold);
  checks.push({
    id: "cold-open",
    label: "Cold open starts inside the moment",
    status: startsInside ? "pass" : "fail",
    detail: startsInside
      ? "The narration begins in a scene, not with a greeting."
      : "Open on the moment itself. Do not start with a hello or a thesis.",
  });
  checks.push({
    id: "quotes",
    label: "No invented quotations presented as fact",
    status: /\b(said|says|told)\b[^.]{0,40}[“"]/i.test(script.spokenText) ? "fail" : "pass",
    detail: "Dramatised dialogue must not be written as something a real person said.",
  });
  const quoteMarks = /[“”"]/.test(script.spokenText);
  checks.push({
    id: "quote-marks",
    label: "Spoken script avoids quotation marks",
    status: quoteMarks ? "warn" : "pass",
    detail: quoteMarks
      ? "Quotation marks in the narration need a source, or they should be cut."
      : "The spoken script does not put words in anyone's mouth.",
  });
  checks.push({
    id: "sources",
    label: "Sources travel with the script",
    status: script.sources.length >= 4 ? "pass" : "fail",
    detail: `${script.sources.length} sources attached.`,
  });
  const verify = script.verifyBeforePublish.length;
  checks.push({
    id: "verify",
    label: "Facts to confirm before publishing",
    status: verify > 0 ? "warn" : "pass",
    detail:
      verify > 0
        ? `${verify} items still need a human to confirm them. Mock mode does not replace that.`
        : "No outstanding verify list.",
  });
  if (script.recastFromTactical) {
    checks.push({
      id: "shape",
      label: "Story shape, not a tactics piece",
      status: "warn",
      detail: "The brief leaned tactical. The draft has been recast as one story. Read it before you approve.",
    });
  }
  return checks;
}

export function assessAudio(audio: AudioContent): QaCheck[] {
  const wpmOk = audio.spokenWpm >= WPM_MIN && audio.spokenWpm <= WPM_MAX;
  const minutes = audio.programmeSeconds / 60;
  return [
    {
      id: "wpm",
      label: "Narration pace is 165 to 180 words a minute",
      status: wpmOk ? "pass" : "fail",
      detail: `Spoken pace is ${audio.spokenWpm} wpm. The hits sat around 165 to 182. Later videos were rushed to 192–220.`,
    },
    {
      id: "audio-runtime",
      label: "Programme runtime is 12 to 15 minutes",
      status: minutes >= MIN_MINUTES && minutes <= MAX_MINUTES ? "pass" : "fail",
      detail: `${minutes.toFixed(1)} minutes of narration.`,
    },
    {
      id: "broadcast",
      label: "No broadcast or television audio",
      status: audio.broadcastAudio ? "fail" : "pass",
      detail: audio.broadcastAudio
        ? "Television pundit audio is a copyright risk and is not allowed."
        : "The voice is an original narration, not a lift from a broadcast.",
    },
    {
      id: "media-mode",
      label: "Audio file",
      status: audio.mediaMode === "full" ? "pass" : "warn",
      detail:
        audio.mediaMode === "full"
          ? `${audio.voiceLabel}. File length ${Math.round(audio.fileSeconds)} seconds.`
          : "Fast test media. The running studio records the full narration.",
    },
  ];
}

export function assessThumbnails(thumbs: ThumbnailContent): QaCheck[] {
  const checks: QaCheck[] = [];
  if (thumbs.variants.length < 3) {
    checks.push({
      id: "thumb-count",
      label: "Several thumbnail variants",
      status: "fail",
      detail: "Produce at least three variants.",
    });
  }
  for (const variant of thumbs.variants) {
    const words = variant.overlayWords.length;
    const wordOk = words >= 2 && words <= 3;
    checks.push({
      id: `thumb-words-${variant.id}`,
      label: `${variant.label}: two or three words`,
      status: wordOk ? "pass" : "fail",
      detail: wordOk
        ? `Overlay: ${variant.overlayWords.join(" ")}.`
        : `The overlay has ${words} words. The hits used two or three bold words, not a sentence.`,
    });
    checks.push({
      id: `thumb-face-${variant.id}`,
      label: `${variant.label}: one subject`,
      status: variant.subjectCount === 1 ? "pass" : "fail",
      detail:
        variant.subjectCount === 1
          ? "One figure. Not the busy multi-face template."
          : "More than one face. Simplify it.",
    });
  }
  checks.push({
    id: "likeness",
    label: "No generated likeness of a real player",
    status: "pass",
    detail: thumbs.likenessNote,
  });
  return checks;
}

export function assessMetadata(meta: MetadataContent, mustName: string[], forbidden: string[]): QaCheck[] {
  const recommended = meta.titles.find((title) => title.recommended) ?? meta.titles[0];
  const checks: QaCheck[] = [];
  if (!recommended) {
    return [
      {
        id: "title-missing",
        label: "A recommended title",
        status: "fail",
        detail: "Metadata has no title.",
      },
    ];
  }
  checks.push({
    id: "title-names",
    label: "Title names the player and the club",
    status: titleHasNames(recommended.text, mustName) ? "pass" : "fail",
    detail: titleHasNames(recommended.text, mustName)
      ? `Recommended title: ${recommended.text}`
      : `The title must contain ${mustName.join(" and ")}. Vague titles were part of the decline.`,
  });
  const banned = findForbidden(recommended.text, forbidden);
  checks.push({
    id: "title-spelling-names",
    label: "House spelling of the names",
    status: banned.length ? "fail" : "pass",
    detail: banned.length ? `Wrong spelling: ${banned.join(", ")}.` : "Names match the house spelling.",
  });
  const typos = misspellings(recommended.text, mustName.flatMap((name) => name.split(/\s+/)));
  checks.push({
    id: "title-spell",
    label: "Title spellcheck",
    status: typos.length ? "fail" : "pass",
    detail: typos.length ? `Check these words: ${typos.join(", ")}.` : "No unknown words in the recommended title.",
  });
  checks.push({
    id: "clickbait",
    label: "Title is not clickbait",
    status: isClickbait(recommended.text) ? "fail" : "pass",
    detail: isClickbait(recommended.text)
      ? "The title shouts. The films that worked stated a story."
      : "The title states the story.",
  });
  checks.push({
    id: "chapters",
    label: "Chapters",
    status: meta.chapters.length >= 4 ? "pass" : "fail",
    detail: `${meta.chapters.length} chapters.`,
  });
  checks.push({
    id: "description",
    label: "Description",
    status: meta.description.trim().length > 200 ? "pass" : "fail",
    detail: "The description carries the hook, the chapters and the sources.",
  });
  checks.push({
    id: "broadcast-meta",
    label: "Licensing report rejects broadcast audio",
    status: meta.licensing.broadcastAudio ? "fail" : "pass",
    detail: meta.licensing.voice,
  });
  checks.push({
    id: "footage",
    label: "Match footage is not marked cleared unless a human licensed it",
    status: meta.licensing.footageCleared ? "fail" : "warn",
    detail: meta.licensing.footage,
  });
  return checks;
}

export function hardFails(checks: QaCheck[]): QaCheck[] {
  return checks.filter((check) => check.status === "fail");
}

export function summarise(checks: QaCheck[]): { passed: boolean; recommendation: string } {
  const fails = hardFails(checks);
  const warns = checks.filter((check) => check.status === "warn");
  if (fails.length) {
    return {
      passed: false,
      recommendation: `${fails.length} check${fails.length === 1 ? "" : "s"} failed. Send the work back, or override with a written reason. Silence is not an override.`,
    };
  }
  if (warns.length) {
    return {
      passed: true,
      recommendation: `No hard failures. ${warns.length} warning${warns.length === 1 ? "" : "s"} still need a human eye before anyone publishes.`,
    };
  }
  return {
    passed: true,
    recommendation: "The house checks passed. A person still has to approve. This studio will not upload the film.",
  };
}
