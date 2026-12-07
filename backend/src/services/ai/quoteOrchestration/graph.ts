import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { MemorySaver } from "@langchain/langgraph";
import type { OrchestrationTaskId } from "../../../models/QuoteOrchestrationRun.js";
import { runGeoAgentPrepare, GEO_AGENT_LABEL } from "./agents/geoAgent.js";
import { parseShipmentIntent } from "./agents/parseShipmentIntent.js";
import {
  AGENT_LABELS,
  type QuoteOrchestrationGraphState,
  type OrchestrationStepRecord,
} from "./types.js";

function mergeDraft(
  a: QuoteOrchestrationGraphState["draft"] | undefined,
  b: Partial<QuoteOrchestrationGraphState["draft"]> | undefined
) {
  if (b == null) return a ?? {};
  return { ...(a ?? {}), ...b };
}

function appendSteps(prev: OrchestrationStepRecord[], next: OrchestrationStepRecord[]) {
  return [...prev, ...next];
}

export const OrchestrationStateAnnotation = Annotation.Root({
  runId: Annotation<string>,
  threadId: Annotation<string>,
  customerProfileId: Annotation<string>,
  ownerUserId: Annotation<string>,
  rawUserMessage: Annotation<string>,
  plan: Annotation<QuoteOrchestrationGraphState["plan"]>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  draft: Annotation<QuoteOrchestrationGraphState["draft"]>({
    reducer: (prev, next) => mergeDraft(prev, next),
    default: () => ({}),
  }),
  steps: Annotation<OrchestrationStepRecord[]>({
    reducer: (prev, next) => appendSteps(prev, next),
    default: () => [],
  }),
  taskIndex: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
  status: Annotation<QuoteOrchestrationGraphState["status"]>({
    reducer: (_, next) => next,
    default: () => "planning" as const,
  }),
  humanResume: Annotation<QuoteOrchestrationGraphState["humanResume"]>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  dispatchedQuoteId: Annotation<string | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  terminalChatMessage: Annotation<string | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
  errorMessage: Annotation<string | null>({
    reducer: (_, next) => next,
    default: () => null,
  }),
});

type State = typeof OrchestrationStateAnnotation.State;

const PLAN_TASKS: OrchestrationTaskId[] = [
  "extract_shipment",
  "price_lane",
  "evaluate_risk",
  "find_carriers",
  "negotiate",
];

async function plannerNode(state: State): Promise<Partial<State>> {
  const reasoning =
    "Geo agent confirms your lane, then pricing runs, risk and carrier matching run in parallel, followed by budget check.";
  const parsed = parseShipmentIntent(state.rawUserMessage, state.draft);
  const summaryLines = parsed.plannerBullets.join(" · ");
  const step: OrchestrationStepRecord = {
    taskId: "planner",
    agentName: AGENT_LABELS.planner,
    status: "done",
    outputSummary: `Plan: Geo → Pricing → (Risk + Carriers parallel) → Budget`,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  return {
    plan: { tasks: PLAN_TASKS, reasoning },
    draft: {
      ...parsed.draft,
      plannerSummary: summaryLines,
    },
    steps: [
      {
        ...step,
        outputSummary: summaryLines
          ? `Captured from your request: ${summaryLines}. Confirm quote priority (Normal or Urgent).`
          : "Confirm quote priority (Normal or Urgent) to continue.",
      },
    ],
    status: "awaiting_planner_input",
    taskIndex: 0,
  };
}

export async function geoPrepareNode(
  state: Pick<QuoteOrchestrationGraphState, "rawUserMessage" | "draft">
): Promise<Partial<State>> {
  const startedAt = new Date().toISOString();
  try {
    const { draft, outputSummary } = await runGeoAgentPrepare(state.rawUserMessage, state.draft);
    const waitingStep: OrchestrationStepRecord = {
      taskId: "extract_shipment",
      agentName: GEO_AGENT_LABEL,
      status: "running",
      outputSummary,
      startedAt,
    };
    return {
      draft,
      steps: [waitingStep],
      status: "awaiting_lane_input",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Geo agent failed";
    return {
      steps: [
        {
          taskId: "extract_shipment",
          agentName: GEO_AGENT_LABEL,
          status: "failed",
          error: message,
          startedAt,
          finishedAt: new Date().toISOString(),
        },
      ],
      status: "failed",
      errorMessage: message,
    };
  }
}

function buildGraph() {
  const g = new StateGraph(OrchestrationStateAnnotation)
    .addNode("planner", plannerNode)
    .addEdge(START, "planner")
    .addEdge("planner", END);

  const checkpointer = new MemorySaver();
  return g.compile({ checkpointer });
}

let compiledGraph: ReturnType<typeof buildGraph> | null = null;

export function getQuoteOrchestrationGraph() {
  if (!compiledGraph) {
    compiledGraph = buildGraph();
  }
  return compiledGraph;
}

export function graphConfig(runId: string) {
  return { configurable: { thread_id: runId } };
}
