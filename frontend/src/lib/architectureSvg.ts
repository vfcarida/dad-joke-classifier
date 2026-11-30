/**
 * Official architecture diagram as a self-contained SVG string (our own static markup, no user input).
 * One source for the Architecture modal (inline fallback), frontend/public/architecture-diagram.svg,
 * docs/architecture-diagram.svg and the PNG; `npm run render:architecture` writes all three files.
 *
 * Left to right: devices + room -> experience + device bridge -> AgentCore -> Bedrock ML & AI + data,
 * with the Zero-Rewrite Enterprise Scale Path as the right-hand callout. Every connector is a straight
 * horizontal (or short vertical) arrow carrying a numbered badge; the legend explains each flow.
 * Badges use the AWS architecture-icon category colors; the official icon artwork is not bundled.
 */

const W = 1920;
const H = 1080;
const INK = "#f4f6ff";
const MUTED = "#b4bce0";
const PANEL = "#10142a";
const LINE = "#2a3156";
const AMBER = "#f5b301";

/** AWS architecture icon category colors. */
const COLOR = {
  device: AMBER,
  frontend: "#DD344C",
  integration: "#E7157B",
  compute: "#ED7100",
  ml: "#01A88D",
  database: "#C925D1",
  storage: "#7AA116",
  security: "#DD344C",
  scale: "#8C4FFF",
} as const;

/** Column x positions and widths (45 px gaps carry the arrows). */
const X = { devices: 30, edge: 405, agentcore: 780, bedrock: 1155, scale: 1560 } as const;
const CW = 330;
const BW = 360; // Bedrock column is a little wider for the model ids
const TOP = 150;
const BOTTOM = 990;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function badge(x: number, y: number, color: string, glyph: string): string {
  return `<rect x="${x}" y="${y}" width="44" height="44" rx="9" fill="${color}"/>
    <text x="${x + 22}" y="${y + 28}" font-size="${glyph.length > 2 ? 14 : 18}" font-weight="900" fill="#ffffff" text-anchor="middle">${esc(glyph)}</text>`;
}

interface Card {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  glyph: string;
  title: string;
  lines: string[];
}

function card({ x, y, w, h, color, glyph, title, lines }: Card): string {
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${PANEL}" stroke="${color}" stroke-width="2.5"/>
    ${badge(x + 16, y + 16, color, glyph)}
    <text x="${x + 72}" y="${y + 45}" font-size="${title.length > 19 ? 19 : 21}" font-weight="800" fill="${INK}">${esc(title)}</text>
    ${lines.map((l, i) => `<text x="${x + 18}" y="${y + 90 + i * 27}" font-size="17" fill="${MUTED}">${esc(l)}</text>`).join("\n    ")}
  </g>`;
}

/** AWS-group-style container: tinted fill, colored border, title in the top-left corner. */
function group(x: number, y: number, w: number, h: number, color: string, title: string, dashed = false): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="20" fill="${color}12" stroke="${color}" stroke-width="2"${dashed ? ' stroke-dasharray="10 7"' : ""}/>
  <text x="${x + 18}" y="${y + 32}" font-size="18" font-weight="900" fill="${color}" letter-spacing="0.5">${esc(title)}</text>`;
}

/** Two-headed arrow with a numbered flow badge at its midpoint. */
function flow(x1: number, y1: number, x2: number, y2: number, n: number): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#aab2d8" stroke-width="3" marker-start="url(#tip)" marker-end="url(#tip)"/>
  <circle cx="${mx}" cy="${my}" r="13" fill="${AMBER}" stroke="#090b14" stroke-width="2"/>
  <text x="${mx}" y="${my + 5}" font-size="14" font-weight="900" fill="#090b14" text-anchor="middle">${n}</text>`;
}

// ---------------------------------------------------------------- column 1: Amazon devices + room

const acoustics: Card = { x: X.devices, y: 200, w: CW, h: 190, color: COLOR.device, glyph: "FFT", title: "Live room acoustics",
  lines: ["Web Audio AnalyserNode, 4 s FFT", "dB, laugh bursts, groan, silence", "+ 4 reaction presets"] };
const fireTv: Card = { x: X.devices, y: 410, w: CW, h: 290, color: COLOR.device, glyph: "TV", title: "Fire TV Stick 4K Max",
  lines: ["Fire OS 8, Amazon Silk: /tv", "1920x1080 10-foot scoreboard", "D-pad remote, Back guard", "synthesized Web Audio SFX", "Dad-O-Meter + verdict stamp"] };
const bee: Card = { x: X.devices, y: 720, w: CW, h: 270, color: COLOR.device, glyph: "BEE", title: "Bee Frontier wearable",
  lines: ["`bee stream` new-utterance", "webhook with the stage key", "text transcripts only:", "raw audio never leaves Bee"] };

// ---------------------------------------------------------------- column 2: experience + device bridge

const amplify: Card = { x: X.edge, y: 200, w: CW, h: 250, color: COLOR.frontend, glyph: "AMP", title: "AWS Amplify Hosting",
  lines: ["Next.js 16 SSR on CloudFront", "/    Judge Control Center", "/tv  Comedy Club scoreboard", "monorepo appRoot: frontend"] };
const mcp: Card = { x: X.edge, y: 500, w: CW, h: 490, color: COLOR.integration, glyph: "MCP", title: "MCP Server",
  lines: ["device bridge, MCP Streamable HTTP", "spec 2025-11-25", "4 tools + Bee webhook + tv-state", "long-poll Fire TV sync < 500 ms", "stage key on every write route", "busy guard, show session ids", "seed-data stage-safe replay", "Node 22 on EC2, behind CloudFront", "(origin admits CloudFront only)"] };

// ---------------------------------------------------------------- column 3: Amazon Bedrock AgentCore

const runtime: Card = { x: X.agentcore + 15, y: 195, w: CW - 30, h: 565, color: COLOR.compute, glyph: "RT", title: "AgentCore Runtime",
  lines: ["CodeZip, Python 3.12, ARM64", "one microVM per show session", "", "Strands Agents: 4 forced tools", "1 comedian profile + history", "2 Bedrock ML classifier", "    (parallel with Nova 2 Lite)", "3 leaderboard + metrics", "4 Fire TV broadcast", "", "deterministic fusion:", "0.4 ML + 0.6 wit + 0.6 room", "8-rule verdict ladder", "least-privilege IAM role"] };
const memory: Card = { x: X.agentcore + 15, y: 780, w: CW - 30, h: 195, color: COLOR.ml, glyph: "MEM", title: "AgentCore Memory",
  lines: ["Claude session manager", "summary, preference and", "semantic strategies"] };

// ---------------------------------------------------------------- column 4: Bedrock ML & AI + data

const embeddings: Card = { x: X.bedrock + 15, y: 195, w: BW - 30, h: 182, color: COLOR.ml, glyph: "EMB", title: "Nova Embeddings",
  lines: ["Nova Multimodal Embeddings v1", "1024-dim CLASSIFICATION vectors", "cosine-softmax 5-class classifier", "k-NN cliche + online centroids"] };
const nova: Card = { x: X.bedrock + 15, y: 385, w: BW - 30, h: 100, color: COLOR.ml, glyph: "N2L", title: "Nova 2 Lite", lines: ["pun dissection + Text Wit /50"] };
const guardrail: Card = { x: X.bedrock + 15, y: 510, w: BW - 30, h: 100, color: COLOR.security, glyph: "GR", title: "Bedrock Guardrails",
  lines: ["PG-13 bouncer v1 on Nova 2 Lite"] };
const claude: Card = { x: X.bedrock + 15, y: 625, w: BW - 30, h: 100, color: COLOR.ml, glyph: "CS", title: "Claude Sonnet 4.6",
  lines: ["roast, ML rationale, punchline"] };
const dynamo: Card = { x: X.bedrock, y: 760, w: BW, h: 105, color: COLOR.database, glyph: "DDB", title: "Amazon DynamoDB",
  lines: ["turn mirror, leaderboard, centroids"] };
const s3: Card = { x: X.bedrock, y: 880, w: BW, h: 110, color: COLOR.storage, glyph: "S3", title: "Amazon S3",
  lines: ["ML centroid snapshot, deploy bundle"] };

// ---------------------------------------------------------------- column 5: zero-rewrite scale path

const SCALE_ITEMS: ReadonlyArray<readonly [string, string, string, string]> = [
  [COLOR.storage, "S3V", "Amazon S3 Vectors", "k-NN index beyond NumPy"],
  [COLOR.ml, "CTX", "AWS Context", "shared enterprise context"],
  [COLOR.security, "CON", "AWS Continuum", "security at machine speed"],
  [COLOR.ml, "PRI", "Bedrock Service Tiers", "Priority on stage, Flex batch"],
  [COLOR.security, "SSO", "IAM Identity Center", "operator and judge sign-in"],
  [COLOR.integration, "OPS", "AWS DevOps Agent", "on-call triage for the stack"],
];

function scaleItem(i: number): string {
  const [color, glyph, title, detail] = SCALE_ITEMS[i]!;
  const y = TOP + 115 + i * 122;
  return `<g>
    <rect x="${X.scale + 15}" y="${y}" width="${CW - 30}" height="108" rx="14" fill="${PANEL}" stroke="${color}" stroke-width="2"/>
    ${badge(X.scale + 29, y + 14, color, glyph)}
    <text x="${X.scale + 85}" y="${y + 42}" font-size="17.5" font-weight="800" fill="${INK}">${esc(title)}</text>
    <text x="${X.scale + 31}" y="${y + 88}" font-size="16.5" fill="${MUTED}">${esc(detail)}</text>
  </g>`;
}

// ---------------------------------------------------------------- flows (all straight)

const right = (c: Card) => c.x + c.w;
const FLOWS = [
  flow(right(acoustics), 300, amplify.x, 300, 1),
  flow(right(fireTv), 430, amplify.x, 430, 2),
  flow(right(fireTv), 640, mcp.x, 640, 3),
  flow(right(bee), 860, mcp.x, 860, 4),
  flow(amplify.x + CW / 2, amplify.y + amplify.h, mcp.x + CW / 2, mcp.y, 5),
  flow(right(mcp), 600, runtime.x, 600, 6),
  flow(right(runtime), 280, embeddings.x, 280, 7),
  flow(right(runtime), 435, nova.x, 435, 8),
  flow(right(runtime), 675, claude.x, 675, 9),
  flow(runtime.x + runtime.w / 2, runtime.y + runtime.h, memory.x + memory.w / 2, memory.y, 10),
  flow(right(memory), 812, dynamo.x, 812, 11),
].join("\n  ");

const LEGEND = [
  "1 room FFT telemetry -> Judge Control Center",
  "2 /tv page in Silk",
  "3 tv-state long-poll",
  "4 bee stream webhook",
  "5 route handlers add the stage key",
  "6 InvokeAgentRuntime (show session = microVM)",
  "7 InvokeModel: 1024-dim embeddings",
  "8 Converse + guardrail",
  "9 Converse: narrative",
  "10 Memory events",
  "11 turn mirror + online centroids",
];

export const ARCHITECTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" role="img" aria-label="Dad Joke Classifier AWS architecture">
  <defs>
    <marker id="tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="#aab2d8"/>
    </marker>
  </defs>
  <rect width="${W}" height="${H}" fill="#090b14"/>
  <text x="30" y="56" font-size="38" font-weight="900" fill="${INK}">Dad Joke Classifier on AWS</text>
  <text x="30" y="94" font-size="20" fill="${MUTED}">us-east-1 &#183; Bee Frontier + live room acoustics in &#183; Bedrock embeddings ML + Strands agents on AgentCore &#183; Fire TV Stick 4K Max out &#183; frozen contracts/ shared by Python, TypeScript and the UI</text>
  <line x1="30" y1="116" x2="${W - 30}" y2="116" stroke="${LINE}" stroke-width="2"/>
  <text x="${X.devices}" y="${TOP + 30}" font-size="18" font-weight="900" fill="${COLOR.device}" letter-spacing="0.5">AMAZON DEVICES + ROOM</text>
  <text x="${X.edge}" y="${TOP + 30}" font-size="18" font-weight="900" fill="${COLOR.frontend}" letter-spacing="0.5">EXPERIENCE + DEVICE BRIDGE</text>
  ${group(X.agentcore, TOP, CW, BOTTOM - TOP, COLOR.compute, "AMAZON BEDROCK AGENTCORE")}
  ${group(X.bedrock, TOP, BW, 590, COLOR.ml, "AMAZON BEDROCK ML & AI")}
  ${group(X.scale, TOP, CW, BOTTOM - TOP, COLOR.scale, "ZERO-REWRITE ENTERPRISE", true)}
  <text x="${X.scale + 18}" y="${TOP + 58}" font-size="18" font-weight="900" fill="${COLOR.scale}" letter-spacing="0.5">SCALE PATH</text>
  <text x="${X.scale + 18}" y="${TOP + 90}" font-size="16" fill="${MUTED}">same contracts, adapter swaps only</text>
  ${[acoustics, fireTv, bee, amplify, mcp, runtime, memory, embeddings, nova, guardrail, claude, dynamo, s3].map(card).join("\n  ")}
  <line x1="${nova.x + 60}" y1="${nova.y + nova.h}" x2="${guardrail.x + 60}" y2="${guardrail.y}" stroke="${COLOR.security}" stroke-width="3" stroke-dasharray="5 4"/>
  ${SCALE_ITEMS.map((_, i) => scaleItem(i)).join("\n  ")}
  <line x1="${X.bedrock + BW}" y1="420" x2="${X.scale}" y2="420" stroke="${COLOR.scale}" stroke-width="3" stroke-dasharray="8 6" marker-end="url(#tip)"/>
  ${FLOWS}
  <text x="30" y="1026" font-size="15.5" fill="${MUTED}">${LEGEND.slice(0, 6).map(esc).join("   &#183;   ")}</text>
  <text x="30" y="1054" font-size="15.5" fill="${MUTED}">${LEGEND.slice(6).map(esc).join("   &#183;   ")}   &#183;   badges: AWS architecture-icon category colors</text>
</svg>`;
