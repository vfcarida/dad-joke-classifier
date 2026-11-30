/**
 * Architecture diagram as a self-contained SVG string (our own static markup, no user input).
 * Rendered inline as the never-broken fallback, and rasterized to public/architecture-diagram.png
 * by `npm run render:architecture`.
 */
const box = (x: number, y: number, w: number, h: number, stroke: string, title: string, lines: string[]) => `
  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#10142a" stroke="${stroke}" stroke-width="3"/>
    <text x="${x + 20}" y="${y + 38}" font-size="24" font-weight="800" fill="${stroke}">${title}</text>
    ${lines.map((l, i) => `<text x="${x + 20}" y="${y + 72 + i * 28}" font-size="19" fill="#d7dcf5">${l}</text>`).join("")}
  </g>`;

const arrow = (x1: number, y1: number, x2: number, y2: number, label: string, lx: number, ly: number) => `
  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#aab2d8" stroke-width="3" marker-end="url(#arrow)"/>
  <text x="${lx}" y="${ly}" font-size="17" font-weight="700" fill="#f5b301">${label}</text>`;

export const ARCHITECTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" role="img" aria-label="Dad Joke Classifier architecture">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="#aab2d8"/>
    </marker>
  </defs>
  <rect width="1600" height="900" fill="#090b14"/>
  <text x="40" y="58" font-size="34" font-weight="900" fill="#f4f6ff">Dad Joke Classifier: 4 layers + Bedrock ML vector pipeline</text>
  <text x="40" y="92" font-size="20" fill="#aab2d8">us-east-1 &#183; contracts/ frozen JSON Schema shared by Python, TypeScript and the UI</text>
  ${box(40, 130, 330, 210, "#f5b301", "1. Amazon Devices", ["Bee Frontier: spoken joke text", "Fire TV Stick 4K Max (Fire OS 8)", "Silk Browser: /tv 10-foot stage", "Laptop mic: 4 s room reaction"])}
  ${box(430, 130, 340, 210, "#22d3ee", "2. Experience (Amplify)", ["Next.js App Router + React 19", "/  Judge Control Center", "/tv  Comedy Club scoreboard", "Route handlers hold the stage key"])}
  ${box(830, 130, 340, 210, "#9b84ff", "3. Device Bridge", ["mcp-server (Node 22)", "MCP Streamable HTTP 2025-11-25", "4 tools + Bee webhook + tv-state", "Long-poll sync to Fire TV &lt; 500 ms"])}
  ${box(1230, 130, 330, 210, "#34d399", "4. Agentic Brain", ["Bedrock AgentCore Runtime", "Strands agent, 4 forced tools", "AgentCore Memory callbacks", "Seed-data stage-safe replay"])}
  ${arrow(370, 235, 428, 235, "", 0, 0)}
  ${arrow(770, 235, 828, 235, "", 0, 0)}
  ${arrow(1170, 235, 1228, 235, "", 0, 0)}
  <text x="372" y="222" font-size="16" fill="#f5b301">text</text>
  <text x="772" y="222" font-size="16" fill="#f5b301">trigger</text>
  <text x="1172" y="222" font-size="16" fill="#f5b301">invoke</text>
  <rect x="40" y="400" width="1520" height="440" rx="24" fill="none" stroke="#2a3156" stroke-width="3" stroke-dasharray="10 8"/>
  <text x="70" y="446" font-size="26" font-weight="900" fill="#f4f6ff">Bedrock ML vector pipeline (backend/ml)</text>
  ${box(70, 475, 330, 170, "#f5b301", "Nova Embeddings", ["amazon.nova-2-multimodal-", "embeddings-v1:0, 1024-dim", "CLASSIFICATION; Titan v2 fallback"])}
  ${box(450, 475, 330, 170, "#22d3ee", "Cosine + softmax", ["5 class centroids, T = 0.12", "dad_joke_probability", "online centroid learning"])}
  ${box(830, 475, 330, 170, "#ff3b5c", "k-NN cliche detector", ["corpus + session jokes", "top-1 cosine &gt;= 78%", "-5 repeat penalty"])}
  ${box(1210, 475, 330, 170, "#34d399", "Acoustic + text fusion", ["0.4 ML + 0.6 wit + 0.6 room", "8-rule verdict matrix", "SFX cue + spotlight"])}
  ${arrow(400, 560, 448, 560, "", 0, 0)}
  ${arrow(780, 560, 828, 560, "", 0, 0)}
  ${arrow(1160, 560, 1208, 560, "", 0, 0)}
  ${box(70, 675, 460, 140, "#9b84ff", "Nova 2 Lite + Bedrock Guardrails", ["us.amazon.nova-2-lite-v1:0: pun + text wit", "guardrail_redact_input=True, HOOKED OFF STAGE"])}
  ${box(570, 675, 460, 140, "#f5b301", "Claude Sonnet 4.6", ["us.anthropic.claude-sonnet-4-6", "roast, ML rationale, upgraded punchline"])}
  ${box(1070, 675, 470, 140, "#22d3ee", "State + scale path", ["DynamoDB turn mirror + online centroids", "Zero-rewrite: EventBridge, S3 Vectors"])}
</svg>`;
