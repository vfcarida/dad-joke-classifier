/**
 * The 4 Dad Joke Classifier MCP tools. Each result carries the 3 layers:
 *   content            one human-readable text block (works in every MCP client)
 *   structuredContent  the contract object, validated against the tool's outputSchema
 *   _meta              dispatch timing, backend mode, fallbacks and the new state_version
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { MCP_META_KEY, SEED } from "../contracts.ts";
import { RefusedError, type StageEngine } from "../engine.ts";
import {
  acousticTelemetrySchema,
  actorIdSchema,
  agentResponseOutputSchema,
  comedianNameSchema,
  crowdVibeSchema,
  crowdVoteSchema,
  entityIdSchema,
  feedbackOutputSchema,
  humorClassSchema,
  inputSourceSchema,
  jokeTextSchema,
  personaModeSchema,
  promptCategorySchema,
  promptOutputSchema,
  stageStateOutputSchema,
} from "../schemas.ts";
import { errorMessage, roundMs } from "../util.ts";

export const SERVER_INFO = { name: "dad-joke-classifier-device-bridge", version: "1.2.0" } as const;

function result(text: string, structured: object, meta: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: structured as Record<string, unknown>,
    _meta: { [MCP_META_KEY]: meta },
  };
}

function refused(error: unknown, started: number): CallToolResult {
  const message = error instanceof RefusedError ? error.message : `Unexpected error: ${errorMessage(error)}`;
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    _meta: { [MCP_META_KEY]: { error_code: error instanceof RefusedError ? error.code : "INTERNAL_ERROR", dispatch_overhead_ms: roundMs(performance.now() - started) } },
  };
}

export function createMcpServer(engine: StageEngine): McpServer {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {} },
    instructions:
      "Device bridge for the Dad Joke Classifier comedy club. Submit spoken dad jokes for live Amazon Bedrock ML judging, " +
      "read the Fire TV Stick 4K Max scoreboard state, teach the classifier with crowd votes, and fetch dad-joke prompts.",
  });
  const backendMode = engine.backend.mode;

  server.registerTool(
    "submit_spoken_dad_joke",
    {
      title: "Submit a spoken dad joke",
      description:
        "Judge a dad joke with the Bedrock embedding ML classifier, Nova 2 Lite and Claude Sonnet 4.6 (backend /invocations), " +
        "fused with room acoustics, and broadcast the verdict to the Fire TV. Omitted acoustics use the crowd_vibe preset.",
      inputSchema: {
        joke_text: jokeTextSchema.describe("The joke as spoken (1-1000 chars)."),
        comedian_name: comedianNameSchema.nullish().describe("Display name; defaults to the Bee speaker or 'Stage Comedian'."),
        actor_id: actorIdSchema.nullish().describe("Comedian slug for AgentCore Memory; derived from the name when omitted."),
        persona_mode: personaModeSchema.nullish().describe("DAD_JOKE_CLUB (View 1) or KEYNOTE_SENTIMENT_B2B (View 2); default: current stage persona."),
        crowd_vibe: crowdVibeSchema.nullish().describe("Room reaction preset used when acoustic_telemetry is omitted."),
        acoustic_telemetry: acousticTelemetrySchema.nullish().describe("Live 4-second Web Audio room features (AcousticTelemetry)."),
        scenario_id: entityIdSchema.nullish().describe("Seed demo scenario turn id (enables the matching stage-safe replay)."),
        input_source: inputSourceSchema.nullish().describe("BEE_FRONTIER, DEMO_SCENARIO or JUDGE_CONSOLE."),
      },
      outputSchema: agentResponseOutputSchema,
      annotations: { title: "Submit spoken dad joke", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const started = performance.now();
      try {
        const scored = await engine.scoreJoke(args);
        const j = scored.response.joke_judgement;
        const text =
          `${j.comedian_name}: ${scored.response.device_payload.headline} (${j.total_score}/100, ${j.sfx_cue}). ` +
          `ML: ${j.ml_classification.predicted_class} ${j.ml_classification.dad_joke_probability}% dad-joke, ` +
          `cliche ${j.ml_classification.cliche_similarity}%. Roast: ${j.standup_roast}`;
        return result(text, scored.response, {
          ...scored.timing,
          backend_mode: backendMode,
          fallback_used: scored.response.aws_telemetry.fallback_used,
          fallback_reason: scored.fallback_reason,
          state_version: scored.snapshot.state_version,
        });
      } catch (error) {
        return refused(error, started);
      }
    },
  );

  server.registerTool(
    "get_firetv_stage_state",
    {
      title: "Get Fire TV stage state",
      description: "Return the live Fire TV broadcast and ML scoreboard state (TvStateSnapshot).",
      inputSchema: {},
      outputSchema: stageStateOutputSchema,
      annotations: { title: "Get Fire TV stage state", readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const started = performance.now();
      const state = engine.store.snapshot;
      const verdict = state.latest_device_payload
        ? `${state.latest_device_payload.headline} (${state.latest_device_payload.total_score}/100)`
        : "no verdict yet";
      const text =
        `Stage ${state.stage_status}${state.is_judging ? " (judging)" : ""}, persona ${state.persona_mode}, ` +
        `state v${state.state_version}, centroid v${state.online_centroid_version}. Latest: ${verdict}. ` +
        `Bee events: ${state.bee_event_log.length}.`;
      return result(text, state, { dispatch_overhead_ms: roundMs(performance.now() - started), state_version: state.state_version });
    },
  );

  server.registerTool(
    "submit_crowd_ml_feedback",
    {
      title: "Submit crowd ML feedback",
      description:
        "Forward a Fire TV remote vote (DAD_APPROVED / NOT_A_DAD_JOKE) to backend /ml/feedback. The class centroid moves live " +
        "and online_centroid_version increments. Defaults to the latest judged joke.",
      inputSchema: {
        crowd_vote: crowdVoteSchema.describe("DAD_APPROVED or NOT_A_DAD_JOKE."),
        joke_id: entityIdSchema.nullish().describe("Judged joke id; default: the latest verdict on stage."),
        confirmed_label: humorClassSchema.nullish().describe("Class to reinforce; default: the steering 03 mapping from the vote."),
      },
      outputSchema: feedbackOutputSchema,
      annotations: { title: "Submit crowd ML feedback", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const started = performance.now();
      try {
        const fb = await engine.submitFeedback(args);
        const text =
          `${fb.response.crowd_vote} -> ${fb.response.updated_class} centroid updated ` +
          `(online_centroid_version ${fb.response.online_centroid_version}, shift ${fb.response.centroid_shift}).`;
        return result(text, fb.response, {
          ...fb.timing,
          backend_mode: backendMode,
          fallback_used: fb.response.fallback_used,
          fallback_reason: fb.fallback_reason,
          state_version: fb.snapshot.state_version,
        });
      } catch (error) {
        return refused(error, started);
      }
    },
  );

  server.registerTool(
    "get_next_dad_joke_prompt",
    {
      title: "Get next dad-joke prompt",
      description: `Pick a random AWS/cloud or everyday dad-joke topic (${SEED.dad_joke_prompts.length} curated prompts) and show it on the Fire TV.`,
      inputSchema: { category: promptCategorySchema.nullish().describe("AWS_CLOUD or EVERYDAY; default: any.") },
      outputSchema: promptOutputSchema,
      annotations: { title: "Get next dad-joke prompt", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      const started = performance.now();
      try {
        const { prompt, snapshot } = engine.nextPrompt(args.category);
        return result(`[${prompt.category}] ${prompt.topic}: ${prompt.prompt_text}`, prompt, {
          dispatch_overhead_ms: roundMs(performance.now() - started),
          state_version: snapshot.state_version,
        });
      } catch (error) {
        return refused(error, started);
      }
    },
  );

  return server;
}
