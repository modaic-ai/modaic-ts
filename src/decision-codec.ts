import { ModaicConnectionError } from "./errors.js";
import { hydrateAnswer, Nullable, questionBody } from "./questions.js";
import type {
  Answer,
  DecisionQuestions,
  DecisionResponse,
  Question,
} from "./types.js";

export interface WireDecisionResponse
  extends Omit<DecisionResponse, "answers" | "usage" | "thinking" | "exampleId" | "predictionId"> {
  answers: Record<string, (Answer & { p_null?: number }) | null>;
  usage: { input_tokens: number; output_tokens: number; reasoning_tokens?: number };
  thinking?: Record<string, {
    max_tokens: number | null;
    reasoning_tokens: number;
    generated_tokens: number;
    finish_reason: "natural" | "budget_exhausted" | "context_exhausted";
    generation_ms: number;
    scoring_ms: number;
    cached_tokens: number | null;
  }>;
  example_id?: string;
  prediction_id?: string;
}

export interface ExpandedQuestions {
  questions: Record<string, Question> | undefined;
  definitions: Record<string, Question> | undefined;
  gates: Map<string, { id: string; threshold: number }>;
}

export function mapDecision(response: WireDecisionResponse): DecisionResponse {
  return {
    model: response.model,
    answers: Object.fromEntries(Object.entries(response.answers).map(([name, answer]) => {
      if (answer === null || answer.p_null === undefined) return [name, answer];
      const { p_null: pNull, ...rest } = answer;
      return [name, { ...rest, pNull }];
    })),
    ...(response.predictions === undefined ? {} : { predictions: response.predictions }),
    usage: {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      ...(response.usage.reasoning_tokens === undefined
        ? {} : { reasoningTokens: response.usage.reasoning_tokens }),
    },
    ...(response.thinking === undefined ? {} : {
      thinking: Object.fromEntries(Object.entries(response.thinking).map(([id, result]) => [id, {
        maxTokens: result.max_tokens,
        reasoningTokens: result.reasoning_tokens,
        generatedTokens: result.generated_tokens,
        finishReason: result.finish_reason,
        generationMs: result.generation_ms,
        scoringMs: result.scoring_ms,
        cachedTokens: result.cached_tokens,
      }])),
    }),
    ...(response.example_id === undefined ? {} : { exampleId: response.example_id }),
    ...(response.prediction_id === undefined ? {} : { predictionId: response.prediction_id }),
    ...(response.checkpoint === undefined ? {} : { checkpoint: response.checkpoint }),
    ...(response.revision === undefined ? {} : { revision: response.revision }),
    ...(response.captured === undefined ? {} : { captured: response.captured }),
  };
}

export function expandQuestions(input: DecisionQuestions | undefined): ExpandedQuestions {
  const gates = new Map<string, { id: string; threshold: number }>();
  if (input === undefined) return { questions: undefined, definitions: undefined, gates };
  if (input === null || typeof input !== "object" || Array.isArray(input) ||
      input instanceof Nullable || typeof Reflect.get(input, "type") === "string") {
    throw new TypeError("questions must be a dictionary");
  }
  const questions = input;
  const wire: Record<string, Question> = Object.create(null);
  const definitions: Record<string, Question> = Object.create(null);
  for (const [id, value] of Object.entries(questions)) {
    const question = questionBody(value instanceof Nullable ? value.question : value);
    definitions[id] = question;
    wire[id] = question;
    if (!(value instanceof Nullable)) continue;
    const gate = `__modaic_answerable_${id}`;
    if (Object.hasOwn(questions, gate)) throw new Error(`Nullable gate ID conflicts with question ${gate}`);
    wire[gate] = { type: "noul", instructions: {
      task: "Does the supplied state contain enough information to answer this question?",
      question: JSON.parse(JSON.stringify(question)),
    } };
    gates.set(id, { id: gate, threshold: value.threshold });
  }
  return { questions: wire, definitions, gates };
}

export function resolveNullable(
  response: DecisionResponse,
  gates: Map<string, { id: string; threshold: number }>,
): void {
  if (gates.size === 0) return;
  response.answers = { ...response.answers };
  for (const [id, gate] of gates) {
    const answers = response.answers as Record<string, Answer | null>;
    const answer = answers[gate.id];
    if (!answer || answer.type !== "noul" || typeof answer.noul !== "number" ||
        !Number.isFinite(answer.noul) || answer.noul < 0 || answer.noul > 1 ||
        !Object.hasOwn(response.answers, id)) {
      throw new ModaicConnectionError(`Missing or malformed answerability gate for ${id}.`);
    }
    delete answers[gate.id];
    if (answer.noul < gate.threshold) answers[id] = null;
  }
}

export function hydrateDecisionResponse(
  wire: WireDecisionResponse,
  expanded?: Pick<ExpandedQuestions, "definitions" | "gates">,
): DecisionResponse {
  const response = mapDecision(wire);
  if (expanded) resolveNullable(response, expanded.gates);
  for (const [name, answer] of Object.entries(response.answers)) {
    if (answer !== null) {
      try {
        response.answers[name] = hydrateAnswer(answer, name, expanded?.definitions?.[name]);
      } catch (cause) {
        throw new ModaicConnectionError("Modaic API returned an unexpected answer shape.", { cause });
      }
    }
  }
  return response;
}
