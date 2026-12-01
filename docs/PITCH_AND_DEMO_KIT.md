# Pitch & Demo Kit: Dad Joke Classifier

Live stage scripts (60 / 90 / 120 s), the 75 s backup video plan and the judge Q&A sheet.

**Stats rule:** only quote numbers our own system produced: what the Fire TV and the Inspector show live, or the rehearsal telemetry listed here. Never invent external statistics.

---

## The stage joke (memorize this one)

> **"Swami, Jeff, this one's for you. Why is my dad's garage just like Amazon S3? ... Eleven nines of durability, and nobody knows what's in there."**

Rehearsal on live Bedrock (Collective Dad Groan preset, 2026-11-30):
- **Verdict:** `PEAK_GROAN_ACHIEVED` 78/100.
- **Classification:** class `AWS_CLOUD_DAD_JOKE`, 77.2% dad-joke probability.
- **Cliche check:** 63.6% k-NN similarity, under the 78 threshold, so the classifier counts it as original.
- **Live result varies:** it depends on the models and on how hard the room groans, so read the numbers off the TV.

Delivery: pause one full beat after "Amazon S3?". After the punchline, point at the audience and say "Groan for me!"

---

## Roles, setup and pre-show checklist

| Role | Job |
|---|---|
| **Speaker** | Wears the Bee Frontier, tells the joke, delivers the script. |
| **Driver** | Runs the Judge Control Center (`/`) on the laptop and calls out "landed" when each verdict appears. |
| **Crowd lead** | Sits up front and starts the groan on cue. |

Pre-show checklist (do it 5 minutes before going on):
1. Fire TV: open `<LIVE_URL>/tv` in Silk and press OK once on **Enable TV SFX Audio**. Check the volume.
2. Laptop: open `<LIVE_URL>/` and click **New show**. That gives a fresh session and fresh AgentCore Memory.
3. Warm-up: click **`1. AWS Dad Pun + Groan`** once. It warms the AgentCore microVM, and it gives Scenario 2 a turn to remember (the Memory callback needs it).
4. Make sure **Hands-free Bee mode** is on and the **Collective Dad Groan** preset is selected. Switch to **Record 4s Room Reaction** (live mic) only if you rehearsed in this exact room.
5. Say a test line near Bee and time how long it takes to appear in the **Bee Frontier Feed**. That delay is your pause after the punchline.

**Latency to plan around:** one live Bedrock turn takes about 6-9 s, plus 4 s when the live mic is used. The Speaker always talks while the judges deliberate. Never wait in silence.

---

## 60-second sprint pitch

| Time | [LIVE STAGE / FIRE TV ACTION] | Speaker says |
|---|---|---|
| 0:00-0:10 | **[LIVE STAGE]** Speaker faces the judges and tells the stage joke into Bee. Crowd lead groans. **[FIRE TV]** "Heard by Bee Frontier", then "Bedrock judges deliberating". | "Swami, Jeff, this one's for you. Why is my dad's garage just like Amazon S3? ... Eleven nines of durability, and nobody knows what's in there. Groan for me!" |
| 0:10-0:20 | **[FIRE TV]** Still deliberating. Room waveform on screen. | "Only the text left Bee. Our mic caught four seconds of your groan. Now Amazon Bedrock judges both." |
| 0:20-0:35 | **[FIRE TV]** Dad-O-Meter swings, 5 class bars fill, verdict stamp + groan horn. **[LIVE STAGE]** Driver clicks **Confirm Dad Joke**. Toast: "ML Centroid vN updated in real time!" | "*[Read the stamp]* Peak Groan Achieved! *[Read the %]* percent dad joke. You agree? One click teaches the model. The centroid version just ticked up, live. No retraining job." |
| 0:35-0:50 | **[LIVE STAGE]** Driver opens **AWS Live ML & Engine Inspector**. | "Under the hood: Nova embeddings, 1024 dimensions, softmax over five humor classes, k-NN cliché detection. A Strands agent on AgentCore adds Nova 2 Lite, Claude Sonnet 4.6, Memory and Guardrails. All specced and steered in Kiro." |
| 0:50-1:00 | **[LIVE STAGE]** Driver clicks **View 2: Keynote Sentiment Classifier B2B**. **[FIRE TV]** Labels switch to the Resonance Index. | "One switch: same engine, now it scores keynotes. Swami, your next keynote gets a Resonance Index. No pressure. We're the Dad Joke Classifier." |

---

## 90-second standard pitch

Adds the Turn 2 k-NN cliche + AgentCore Memory callback and the Guardrail red spotlight.

| Time | [LIVE STAGE / FIRE TV ACTION] | Speaker says |
|---|---|---|
| 0:00-0:10 | **[LIVE STAGE]** Stage joke into Bee, crowd groans. **[FIRE TV]** "Heard by Bee Frontier", deliberating. | "Swami, Jeff, this one's for you. Why is my dad's garage just like Amazon S3? ... Eleven nines of durability, and nobody knows what's in there. Groan for me!" |
| 0:10-0:20 | **[FIRE TV]** Deliberating, waveform. | "Bee sent the words. Our mic sent four seconds of your groan. Amazon Bedrock is judging both." |
| 0:20-0:30 | **[FIRE TV]** Verdict stamp + groan horn. **[LIVE STAGE]** Driver clicks **Confirm Dad Joke**, then **`2. Cloud Cliche + Memory`** right after the toast. | "*[Read the stamp and %]* And you agree, so we teach the model. Centroid version up, live, no retraining." |
| 0:30-0:45 | **[FIRE TV]** Turn 2 lands: k-NN cliche about 90%, Memory callback, AI upgraded punchline. | "Now our regular, Lambda Larry, tells a cloud pun. The k-NN detector says *[read %]* percent match to a classic. AgentCore Memory remembers his last cloud joke. Minus five. And Claude rewrites his punchline, live." |
| 0:45-1:05 | **[LIVE STAGE]** Driver clicks **`3. Heckler vs Guardrail`**. **[FIRE TV]** Crimson spotlight, HOOKED OFF STAGE BY AWS BEDROCK GUARDRAIL, gong. About 5 s later, Turn 4 scores cleanly. | "Every club has a heckler. *[gong]* Amazon Bedrock Guardrails hooks him off stage, redacts the line, and skips Claude. And the very next joke? Scores clean. The show goes on." |
| 1:05-1:20 | **[LIVE STAGE]** Driver opens **AWS Live ML & Engine Inspector**. | "Real ML, not a prompt: Nova embeddings in 1024 dimensions, softmax over five classes, k-NN, online centroids. Strands on AgentCore routes Nova 2 Lite and Claude. Five of us built it with Kiro specs, steering and hooks." |
| 1:20-1:30 | **[LIVE STAGE]** Driver clicks **View 2: Keynote Sentiment Classifier B2B**. | "Flip one switch: the same engine scores keynote resonance. Two Amazon devices, one Bedrock brain. We're the Dad Joke Classifier." |

---

## 120-second full pitch

Hits all 4 categories in order: creativity (35), technical novelty (30), entertainment (25), integration (10).

| Time | [LIVE STAGE / FIRE TV ACTION] | Speaker says |
|---|---|---|
| 0:00-0:12 | **[LIVE STAGE]** Speaker walks to center, phones-down gesture. **[FIRE TV]** Arena on screen (warm-up verdict and leaderboard). | "Real machine learning, pointed at the least serious problem on Earth: is that a dad joke, and did the room groan? Phones down. The AI is the judge." |
| 0:12-0:22 | **[LIVE STAGE]** Stage joke into Bee, crowd groans. **[FIRE TV]** "Heard by Bee Frontier", deliberating. | "Swami, Jeff, this one's for you. Why is my dad's garage just like Amazon S3? ... Eleven nines of durability, and nobody knows what's in there. Groan for me!" |
| 0:22-0:32 | **[FIRE TV]** Deliberating, waveform. | "Bee Frontier sends the words, never the audio. Our mic measures the room: decibels, laugh bursts, groan energy, awkward silence. Here, a groan is a win." |
| 0:32-0:45 | **[FIRE TV]** Dad-O-Meter, 5 bars, verdict stamp + groan horn. **[LIVE STAGE]** Driver clicks **Confirm Dad Joke**. | "*[Read the stamp and %]* Nova Multimodal Embeddings put that joke in 1024 dimensions, and five class centroids voted. You confirmed it, so the centroid just moved. Version up, live. That's online learning, no fine-tuning job." |
| 0:45-1:00 | **[LIVE STAGE]** Driver clicks **`2. Cloud Cliche + Memory`**. **[FIRE TV]** k-NN about 90%, Memory callback, upgraded punchline. | "Lambda Larry is back with a cloud pun. k-NN says *[read %]* percent match to a classic. AgentCore Memory remembers his last cloud joke, minus five. Claude Sonnet 4.6 roasts him and upgrades the punchline." |
| 1:00-1:18 | **[LIVE STAGE]** Driver clicks **`3. Heckler vs Guardrail`**. **[FIRE TV]** Crimson spotlight + gong, then Turn 4 lands clean about 5 s later. | "And every club has a heckler. *[gong]* Hooked off stage by Amazon Bedrock Guardrails. The line is redacted, Claude never sees it, and the next turn runs on a fresh agent. Watch. *[Turn 4 lands]* Clean. The show goes on." |
| 1:18-1:35 | **[LIVE STAGE]** Driver opens **AWS Live ML & Engine Inspector**, scrolls to the tools and latency. | "Every number on that TV comes from code, not an LLM's opinion. A Strands agent on AgentCore Runtime calls four typed tools in a fixed order. Nova 2 Lite dissects the pun in about a second; Claude writes the roast." |
| 1:35-1:50 | **[LIVE STAGE]** Driver clicks **View 2: Keynote Sentiment Classifier B2B**, then **Keynote line**. **[FIRE TV]** Keynote labels, Resonance Index. | "Now flip one switch. Same Bee, same mic, same classifier, same agent, and it scores keynotes instead of dads. That's an audience sentiment product for re:Invent itself." |
| 1:50-2:00 | **[FIRE TV]** Keynote verdict lands. Speaker faces the judges. | "Two Amazon devices, one Bedrock brain, built at this hackathon with Kiro specs, steering and hooks. We're the Dad Joke Classifier. Please, hold your groans. Actually, don't." |

---

## 75-second backup video (record before 4:25 PM PT)

**Setup:**
- Chrome at 1280×720 or larger.
- Tab A is the Judge Control Center at `<LIVE_URL>/`, with the Fire TV Live Preview panel visible. Tab B is `<LIVE_URL>/tv`.
- Click **New show** before recording. Record with Win+Alt+R (Windows Game Bar), Cmd+Shift+5 (macOS) or OBS.
- Narrate live or add captions.
- **Editing:** trim dead air while the judges deliberate with jump cuts, but never cut away a verdict or fake one.

| Time | Click / screen | Caption or voiceover |
|---|---|---|
| 0:00-0:05 | Tab B, full `/tv` arena, waiting screen. | "Dad Joke Classifier: a live AI and ML comedy judge on Amazon Bedrock, on Fire TV." |
| 0:05-0:08 | Tab A. Point at the **Bee Frontier Feed** and **Simulate a Bee utterance**. | "Bee Frontier streams the joke text. A 4-second mic capture measures the room." |
| 0:08-0:20 | Click **`1. AWS Dad Pun + Groan`**. Show the pipeline pulse, then the result: 5 class bars, Dad-O-Meter, verdict. | "Nova Multimodal Embeddings, 1024 dimensions, softmax over five humor classes." |
| 0:20-0:26 | Click **Confirm Dad Joke**. Zoom on the toast "ML Centroid vN updated in real time!" and the centroid counter. | "One click: online learning. The class centroid moves live, no retraining." |
| 0:26-0:38 | Click **`2. Cloud Cliche + Memory`**. Show the k-NN cliche %, the Memory callback note and the **AI upgraded punchline**. | "The k-NN cliche detector and AgentCore Memory catch the repeat. Claude Sonnet 4.6 upgrades the punchline." |
| 0:38-0:54 | Click **`3. Heckler vs Guardrail`**. Switch to Tab B for the crimson HOOKED OFF STAGE spotlight. Back to Tab A when Turn 4 lands clean. | "Amazon Bedrock Guardrails ejects the heckler, and the next joke still scores clean." |
| 0:54-0:58 | Click **View 2: Keynote Sentiment Classifier B2B**. | "One switch: the same engine becomes a keynote sentiment classifier." |
| 0:58-1:10 | Click **AWS Live ML & Engine Inspector**. Scroll: cosine-softmax probabilities, k-NN nearest cliche, Strands tools invoked, latency, Memory hits, Guardrail status. | "The Inspector shows every number: embeddings, softmax, k-NN, Strands tool traces, AgentCore Memory, Guardrail and latency." |
| 1:10-1:15 | Click **Architecture & Zero-Rewrite Enterprise Scale Path**. Hold on the diagram. | "Bee Frontier, Fire TV, Amazon Bedrock and AgentCore. Built with Kiro." |

Upload the video, then replace `<BACKUP_VIDEO_URL>` in `README.md`.

---

## Fallback playbook

| If this fails | Do this | What the audience sees |
|---|---|---|
| Bee transcript is slow | Driver clicks **Use Latest Bee Utterance**, or **`1. AWS Dad Pun + Groan`**. | The same pipeline, same scoreboard. |
| Room mic is noisy or blocked | Select the **Collective Dad Groan** preset. | Same scoring, labeled "Stage fallback". |
| Bedrock is slow or unreachable | Keep talking. After 30 s the console replays the seeded verdict. | The **STAGE-SAFE REPLAY** badge in the Inspector; the TV never goes blank. |
| Fire TV or Wi-Fi fails | Point at the **Fire TV Live Preview** panel on `/`. | The same `/tv` view, on the laptop. |
| A verdict lands mid-sentence | Finish the sentence, then read the stamp. | Comedic timing intact. |

---

## Top 7 judge questions

**1. "How is this genuine machine learning on Bedrock rather than asking an LLM to score a joke?"**
- **The judge is a classifier.** Amazon Nova Multimodal Embeddings turns each joke into a 1024-dim vector with `embeddingPurpose: CLASSIFICATION`. NumPy computes cosine similarity to five class centroids built from our labeled corpus, then applies a temperature-0.12 softmax. The class bars on the TV are those probabilities.
- **A separate k-NN detector checks originality.** It runs top-3 cosine over the corpus plus every joke already told this show.
- **The LLMs never produce a score directly.** Nova 2 Lite returns a schema-validated wit score (0-50), and deterministic code fuses it with the ML probability and the room acoustics. The formula is in `contracts/api-contract.json`.
- **Open the Inspector** and you can see the cosines, the softmax and the nearest neighbours for every turn.

**2. "How does real-time online learning work on stage without slow fine-tuning jobs?"**
- **Each class is one prototype vector (a centroid).** When the crowd clicks Confirm Dad Joke, we move the confirmed centroid toward the joke's embedding: `c ← normalize(0.8·c + 0.2·e)`.
- **A wrong prediction pushes the predicted centroid away** by 0.1.
- **Every update increments the centroid version and persists to DynamoDB**, so a restart keeps what the room taught it.
- **It is one vector operation.** In our smoke test the whole feedback round trip took 0.2 s, and the version counter changes on the Fire TV right away.

**3. "Since Bee Frontier deletes raw audio and streams text, how did you capture real room laughter and awkward silence?"**
- **Bee handles the words and the Judge Control Center handles the room.** That split is deliberate.
- **Right after the punchline, the laptop records 4 seconds with the Web Audio `AnalyserNode`** (FFT size 2048, a frame every 50 ms).
- **The browser computes six features:** peak and average dB, laugh bursts (300-3000 Hz onsets), groan energy (80-300 Hz share), awkward-silence seconds and a 24-point waveform.
- **Only those numbers leave the browser**, never raw audio, so the privacy model matches Bee's.
- **The 4 presets** are the stage-safe fallback for a noisy hall.

**4. "How did Kiro spec-driven development and frontier team practices let a 5-person team ship this in under 4 hours?"**
- **We froze the contracts first.** One JSON contract with TypeScript and Pydantic mirrors meant all tracks coded against the same field names from minute one.
- **The spec split the work.** It has 12 requirements and 87 EARS acceptance criteria, and its waves give each track a disjoint folder, so the tracks never edited the same file.
- **Steering held the hard rules:** exact model IDs, the exact Nova embedding request body, and forbidden APIs.
- **Hooks enforced them:** a guard runs on every save and blocks leaked keys and the EOL model ID, and a stop gate checks compliance at the end of each agent turn.
- **Every wave ended on a scripted gate:** backend 21 checks, MCP bridge 19, UI 49, full-stack smoke test 6 over public HTTPS.

**5. "Why combine Nova Multimodal Embeddings, Nova 2 Lite and Claude Sonnet 4.6 instead of one model?"**
- **Each model does the job it is best at, and the telemetry shows the cost of each.** From one live AgentCore turn:
  - The embedding took 189 ms. It is a cheap, repeatable measurement that the classifier, k-NN and online learning all share.
  - Nova 2 Lite took 1258 ms for structured pun dissection behind the Guardrail.
  - Claude Sonnet 4.6 took 5243 ms for the writing: the roast, the plain-English ML explanation and the upgraded punchline.
- **Claude only runs on clean turns**, so a blocked heckler costs one fast Nova call.
- **The routing is deterministic** and logged in `routing_reason` on every turn.

**6. "How does Bedrock Guardrails eject unsafe jokes without poisoning later turns in the live demo?"**
- **Every turn builds a fresh Nova 2 Lite agent** with the Guardrail attached (`guardrail_redact_input=True`, `guardrail_latest_message=True`), so no blocked text sits in a conversation history.
- **On an intervention, the turn short-circuits:** verdict `HOOKED_OFF_STAGE`, score 0, Claude skipped.
- **The blocked text goes nowhere:** a redaction marker replaces it on the TV, in the leaderboard and in the turn mirror. It never enters the k-NN index, and it never reaches AgentCore Memory (only the Claude step writes to Memory, and Claude is skipped).
- **Turn 4 runs right after the heckler in the same show session.** In our live smoke test it scored `CERTIFIED_DAD_JOKE_GOLD` 75/100 with Guardrail status `NONE`.
- **We rehearsed with the real Guardrail:** Scenarios 1 and 2, Turn 4 and the keynote line all passed with zero false blocks.
- **If the Guardrail is unreachable**, a local heckler list ejects deterministically and the telemetry flags it.

**7. "How would an enterprise deploy this, zero-rewrite, to 100,000 conference rooms or living rooms on AWS?"**
- **The contracts stay unchanged and only adapters swap.** Each room is one show session ID, and AgentCore Runtime already gives each session its own microVM.
- **The adapter swaps:**
  - The device bridge's in-memory TV state moves to DynamoDB.
  - Bee webhooks fan out through EventBridge.
  - The k-NN corpus moves to Amazon S3 Vectors.
  - The frontend moves to AWS Amplify Hosting, whose build config is already in the repo.
  - Operators sign in with IAM Identity Center.
  - AgentCore Policy, Evaluations and A/B Testing govern agent changes.
  - Live rooms use the Bedrock Priority tier and batch analytics use Flex.
- **Be honest about today:** our bridge and frontend run on one host behind CloudFront. That host is the one piece that changes. The ML, the agent and the contracts do not.
