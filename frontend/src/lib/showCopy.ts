/**
 * All on-screen arcade copy, keyed by persona, in one module (components never hardcode show text).
 * View 1 is the 1987 garage game show. View 2 (B2B) takes its verdict headlines, class labels and
 * reaction labels from contracts/seed-data.json -> persona_profiles, so the persona swap stays a
 * config change over the same engine.
 */
import { PERSONA_PROFILES, type CrowdVibe, type HumorClass, type PersonaMode, type VerdictTag } from "./contracts";

export interface ShowCopy {
  marquee: string;
  logo: [string, string];
  subtitle: string;
  footer: string;
  poweredBy: string;
  readyHeadline: string;
  instruction: string;
  listeningHeadline: string;
  listeningSubtitle: string;
  reactionHeadline: string;
  judgingHeadline: string;
  finalHeadline: string;
  finalSubtitle: string;
  scoreUnit: string;
  mlPercentLabel: string;
  approve: string;
  reject: string;
  classLabels: Record<HumorClass, string>;
  reactionLabels: Record<CrowdVibe, string>;
  verdictStamps: Record<Exclude<VerdictTag, "HOOKED_OFF_STAGE">, string>;
  /** Headline when the real Amazon Bedrock Guardrail intervened. */
  guardrailHeadline: string;
  /** Headline when the local heckler list ejected the line (guardrail unreachable). */
  localBouncerHeadline: string;
}

export const REACTION_EMOJI: Record<CrowdVibe, string> = {
  ROARING_LAUGH: "😂",
  COLLECTIVE_DAD_GROAN: "😩",
  PITY_CHUCKLE: "😬",
  DEAD_SILENCE_CRICKETS: "🦗",
};

export const VERDICT_EMOJI: Record<VerdictTag, string> = {
  CERTIFIED_DAD_JOKE_GOLD: "★",
  PEAK_GROAN_ACHIEVED: "😩",
  PITY_LAUGH_DETECTED: "😬",
  UNDERAPPRECIATED_GENIUS: "🧠",
  CRICKETS_BOMB: "🦗",
  HOOKED_OFF_STAGE: "🚨",
};

/** Stamp colors (1987 palette). */
export const VERDICT_COLOR: Record<VerdictTag, string> = {
  CERTIFIED_DAD_JOKE_GOLD: "#FFD147",
  PEAK_GROAN_ACHIEVED: "#3DE0D0",
  PITY_LAUGH_DETECTED: "#FF5C6C",
  UNDERAPPRECIATED_GENIUS: "#3DE0D0",
  CRICKETS_BOMB: "#C79BFF",
  HOOKED_OFF_STAGE: "#FF2E43",
};

const upper = <K extends string>(labels: Record<K, string>): Record<K, string> =>
  Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, String(v).toUpperCase()])) as Record<K, string>;

const keynote = PERSONA_PROFILES.KEYNOTE_SENTIMENT_B2B;

export const SHOW_COPY: Record<PersonaMode, ShowCopy> = {
  DAD_JOKE_CLUB: {
    marquee: "★ LIVE FROM THE GARAGE · 11:35 PM ★",
    logo: ["GET IT?", "GET IT?!"],
    subtitle: "THE DAD JOKE RATER · EVERYBODY LOSES",
    footer: "© 1987 GARAGE ENTERTAINMENT · CREDITS: 1 DAD",
    poweredBy: "POWERED BY AMAZON BEDROCK ML & BEE",
    readyHeadline: "STEP UP TO THE MIC",
    instruction: "PRESS LISTEN, THEN TELL YOUR JOKE",
    listeningHeadline: "LISTENING...",
    listeningSubtitle: "TELL YOUR BEST WORST JOKE",
    reactionHeadline: "LAUGH... OR GROAN!",
    judgingHeadline: "THE DAD COUNCIL IS JUDGING...",
    finalHeadline: "TONIGHT'S CHAMPION DAD!",
    finalSubtitle: "EVERYBODY LOSES... ESPECIALLY THE AUDIENCE",
    scoreUnit: "DAD-O-METER",
    mlPercentLabel: "DAD JOKE",
    approve: "DAD APPROVED",
    reject: "NOT A DAD",
    classLabels: {
      CERTIFIED_DAD_PUN: "DAD PUN",
      GROAN_WORDPLAY: "GROAN WORDPLAY",
      AWS_CLOUD_DAD_JOKE: "AWS CLOUD DAD",
      OBSERVATIONAL_STANDUP: "STAND-UP",
      NON_JOKE_ANTI_JOKE: "NON-JOKE",
    },
    reactionLabels: {
      ROARING_LAUGH: "ROARING LAUGH",
      COLLECTIVE_DAD_GROAN: "DAD GROAN",
      PITY_CHUCKLE: "PITY CHUCKLE",
      DEAD_SILENCE_CRICKETS: "CRICKETS",
    },
    verdictStamps: {
      CERTIFIED_DAD_JOKE_GOLD: "★ CERTIFIED DAD GOLD! ★",
      PEAK_GROAN_ACHIEVED: "😩 PEAK GROAN ACHIEVED!",
      PITY_LAUGH_DETECTED: "😬 PITY LAUGH DETECTED!",
      UNDERAPPRECIATED_GENIUS: "🧠 UNDERAPPRECIATED GENIUS!",
      CRICKETS_BOMB: "🦗 CRICKETS BOMB!",
    },
    guardrailHeadline: "🚨 HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL! 🚨",
    localBouncerHeadline: `🚨 ${PERSONA_PROFILES.DAD_JOKE_CLUB.local_bouncer_headline}! 🚨`,
  },
  KEYNOTE_SENTIMENT_B2B: {
    marquee: "★ LIVE FROM THE KEYNOTE STAGE ★",
    logo: ["GET IT?", "GET IT?!"],
    subtitle: `${keynote.view_title.toUpperCase()} · B2B`,
    footer: keynote.tagline.toUpperCase(),
    poweredBy: "POWERED BY AMAZON BEDROCK ML & BEE",
    readyHeadline: "STEP UP TO THE PODIUM",
    instruction: "PRESS LISTEN, THEN DELIVER YOUR LINE",
    listeningHeadline: "LISTENING...",
    listeningSubtitle: "DELIVER YOUR KEYNOTE LINE",
    reactionHeadline: "APPLAUSE... OR SILENCE?",
    judgingHeadline: "THE AUDIENCE MODEL IS SCORING...",
    finalHeadline: "TONIGHT'S TOP SPEAKER!",
    finalSubtitle: "THE AUDIENCE HAS SPOKEN",
    scoreUnit: keynote.score_label.toUpperCase(),
    mlPercentLabel: "HOOK SIGNAL",
    approve: "RESONATED",
    reject: "MISSED",
    classLabels: upper(keynote.class_display_labels),
    reactionLabels: upper(keynote.crowd_vibe_display_labels),
    verdictStamps: {
      CERTIFIED_DAD_JOKE_GOLD: `★ ${keynote.verdict_headlines.CERTIFIED_DAD_JOKE_GOLD}! ★`,
      PEAK_GROAN_ACHIEVED: `${keynote.verdict_headlines.PEAK_GROAN_ACHIEVED}!`,
      PITY_LAUGH_DETECTED: `${keynote.verdict_headlines.PITY_LAUGH_DETECTED}!`,
      UNDERAPPRECIATED_GENIUS: `🧠 ${keynote.verdict_headlines.UNDERAPPRECIATED_GENIUS}!`,
      CRICKETS_BOMB: `🦗 ${keynote.verdict_headlines.CRICKETS_BOMB}!`,
    },
    guardrailHeadline: `🚨 ${keynote.verdict_headlines.HOOKED_OFF_STAGE}! 🚨`,
    localBouncerHeadline: `🚨 ${keynote.local_bouncer_headline}! 🚨`,
  },
};

/** Scale path cards for the Inspector (descriptions checked against AWS docs). */
export const SCALE_PATH: ReadonlyArray<{ service: string; today: string; scale: string }> = [
  { service: "Amazon S3 Vectors", today: "NumPy k-NN over the corpus + session jokes", scale: "Million-joke k-NN and clustering, up to 2 billion vectors per index" },
  { service: "AWS Context", today: "Persona config in seed-data.json", scale: "Shared business context and ontologies for every agent" },
  { service: "AWS Continuum", today: "Commit hooks block keys and EOL model IDs", scale: "Code vulnerability discovery, validation and fixes" },
  { service: "Bedrock Service Tiers", today: "Converse on the Standard tier", scale: "Priority for live stages, Flex for batch analytics" },
  { service: "IAM Identity Center", today: "Shared server-side stage key", scale: "Operator sign-in for every venue and team" },
  { service: "AWS DevOps Agent", today: "Inspector + structured logs", scale: "Incident triage across the show fleet" },
];
