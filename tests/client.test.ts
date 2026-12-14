import { describe, expect, test } from "bun:test";

import { Modaic, ModaicAPIError, ModaicTimeoutError } from "../src/index.js";
import type { Answer, BatchSelection, ClientOptions, Question, DecisionResponse } from "../src/index.js";

const MODEL_ID = "farouk1/support-triage";
const EXAMPLE_ID = "31fcc86c-7f49-4daa-a8b1-577db0c8fe76";
const JOB_ID = "9e3d5d17-a8db-4e61-b3c6-c8834f8faf12";

function modelJson() {
  return {
    id: MODEL_ID,
    workspace: {
      id: "workspace-1", kind: "user", slug: "farouk1", name: "Farouk",
      description: null, avatarUrl: null,
    },
    slug: "support-triage",
    description: "Support model",
    defaultBranch: "main",
    visibility: "private",
    createdAt: "2026-09-22T00:00:00Z",
    updatedAt: "2026-09-22T00:00:00Z",
  };
}

function exampleJson() {
  return {
    id: EXAMPLE_ID,
    state: { ticket: "charged twice" },
    source: "ingest",
    imageUrls: [],
    annotation: {
      groundTruth: { refund: true },
      groundReasoning: "duplicate charge",
      split: "train",
    },
    latestPrediction: null,
    predictionCount: 0,
    createdAt: "2026-09-22T00:00:00Z",
    updatedAt: "2026-09-22T00:00:00Z",
  };
}

function batchJson(status = "completed") {
  return {
    id: JOB_ID,
    repositoryId: MODEL_ID,
    status,
    phase: status === "completed" ? "done" : "queued",
    branch: "main",
    sourceCommitSha: "abc1234",
    progress: { total: 1, completed: 1, failed: 0 },
    result: { completed: 1 },
    error: null,
    createdAt: "2026-09-22T00:00:00Z",
    updatedAt: "2026-09-22T00:00:00Z",
    startedAt: "2026-09-22T00:00:00Z",
    finishedAt: "2026-09-22T00:01:00Z",
  };
}

function alignmentJson(status = "completed") {
  return {
    id: JOB_ID,
    repositoryId: MODEL_ID,
    status,
    phase: status === "completed" ? "done" : "queued",
    branch: "main",
    sourceCommitSha: "abc1234",
    resultCommitSha: "def5678",
    result: { improved: true },
    progress: { stage: "done", metricCalls: 10, maxMetricCalls: 10 },
    error: null,
    createdAt: "2026-09-22T00:00:00Z",
    updatedAt: "2026-09-22T00:00:00Z",
    startedAt: "2026-09-22T00:00:00Z",
    finishedAt: "2026-09-22T00:01:00Z",
  };
}

function responseFor(request: Request): Response {
  const { pathname } = new URL(request.url);
  const method = request.method;
  if (pathname === "/api/v1/systemone") {
    return Response.json({
      model: "typesafe/jev-latest",
      answers: { refund: { type: "noul", noul: 0.9 } },
      usage: { input_tokens: 10, output_tokens: 2 },
      example_id: EXAMPLE_ID,
    });
  }
  if (pathname === "/api/v1/models" && method === "GET") {
    return Response.json({
      models: [
        {
          name: "farouk1/support-triage",
          description: "Support model",
          type: "repository",
          repository_id: MODEL_ID,
          model_id: "farouk1/support-triage",
          display_name: "support-triage",
          model_api_supported: false,
          serverless_supported: true,
          training_supported: true,
          is_custom: true,
        },
      ],
    });
  }
  if (pathname === "/api/v1/models" && method === "POST") {
    return Response.json({ ...modelJson(), workspace: "farouk1" }, { status: 201 });
  }
  if (pathname === "/api/v1/models/farouk1/support-triage") {
    return Response.json(modelJson());
  }
  if (pathname === `/api/v1/models/${MODEL_ID}` && method === "PATCH") {
    return Response.json(modelJson());
  }
  if (pathname === `/api/v1/models/${MODEL_ID}` && method === "DELETE") {
    return new Response(null, { status: 204 });
  }
  if (pathname === `/api/v1/models/${MODEL_ID}/examples` && method === "POST") {
    return Response.json({ examples: [exampleJson()] }, { status: 201 });
  }
  if (pathname === `/api/v1/models/${MODEL_ID}/examples` && method === "GET") {
    return Response.json({
      items: [exampleJson()],
      page: 1,
      pageSize: 30,
      total: 1,
      totalPages: 1,
    });
  }
  if (pathname === `/api/v1/examples/${EXAMPLE_ID}/predictions`) {
    return Response.json({ predictions: [] });
  }
  if (pathname === `/api/v1/examples/${EXAMPLE_ID}`) {
    return Response.json(exampleJson());
  }
  if (pathname === `/api/v1/examples/${EXAMPLE_ID}/annotation`) {
    return Response.json(exampleJson());
  }
  if (pathname === `/api/v1/models/${MODEL_ID}/batch-predictions`) {
    return method === "GET"
      ? Response.json({ batchPredictions: [batchJson()] })
      : Response.json(batchJson("queued"), { status: 202 });
  }
  if (pathname === `/api/v1/batch-predictions/${JOB_ID}` && method === "GET") {
    return Response.json(batchJson());
  }
  if (pathname === `/api/v1/batch-predictions/${JOB_ID}` && method === "DELETE") {
    return new Response(null, { status: 204 });
  }
  if (pathname === "/api/v1/instruction-optimizations" && method === "POST") return Response.json(alignmentJson("queued"));
  if (pathname === "/api/v1/models/farouk1/support-triage/instruction-optimizations") {
    return method === "GET"
      ? Response.json({ instructionOptimizations: [alignmentJson()] })
      : Response.json(alignmentJson("queued"), { status: 202 });
  }
  if (pathname === `/api/v1/instruction-optimizations/${JOB_ID}` && method === "GET") {
    return Response.json(alignmentJson());
  }
  if (pathname === `/api/v1/instruction-optimizations/${JOB_ID}` && method === "DELETE") {
    return new Response(null, { status: 204 });
  }
  if (pathname === `/api/v1/instruction-optimizations/${JOB_ID}/logs`) {
    return Response.json({ logs: ["done"], available: true, running: false });
  }
  return Response.json({ code: "not_found", detail: pathname }, { status: 404 });
}

function setup(handler: (request: Request) => Response = responseFor) {
  const requests: Request[] = [];
  const fetcher: NonNullable<ClientOptions["fetch"]> = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return handler(request);
  };
  return {
    modaic: new Modaic({
      apiKey: "test-key",
      baseUrl: "https://example.test/api/v1",
      fetch: fetcher,
    }),
    requests,
  };
}

describe("regressions for model-bound resources", () => {
  const questions: Record<string, Question> = {
    refund: { type: "noul", instructions: "Refund eligibility", criteria: { true: "Eligible", false: "Not eligible" } },
    priority: { type: "choice", instructions: { goal: "Prioritize" }, criteria: { low: "Routine", high: "Urgent" } },
    quality: { type: "score", criteria: ["Poor", "Good", "Excellent"] },
  };

  test("reasoning and image blocks round-trip through direct and bound decisions", async () => {
    const image = { type: "image_url", image_url: { url: "https://example.test/photo.png" } };
    const state = { messages: ["Check this photo", image, false, 0, null] };
    const thinking = {
      max_tokens: null, reasoning_tokens: 0, generated_tokens: 1,
      finish_reason: "natural", generation_ms: 0, scoring_ms: 0.5, cached_tokens: null,
    };
    const { modaic, requests } = setup((request) => {
      if (new URL(request.url).pathname.endsWith("/systemone")) {
        return Response.json({
          model: "mo-2.1", answers: { refund: { type: "noul", noul: 0.9 } },
          usage: { input_tokens: 10, output_tokens: 1, reasoning_tokens: 0 },
          thinking: { refund: thinking },
        });
      }
      return responseFor(request);
    });
    const params = { state, model: "mo-2.1", questions: { refund: { type: "noul" as const } }, reasoningEffort: "low" as const };
    const result = await modaic.predictions.create(params);
    expect(await requests[0]!.json()).toEqual({
      state, model: "mo-2.1", questions: params.questions, reasoning_effort: "low",
    });
    expect(params.reasoningEffort).toBe("low");
    expect(result.usage.reasoningTokens).toBe(0);
    expect(result.thinking?.refund).toEqual({
      maxTokens: null, reasoningTokens: 0, generatedTokens: 1,
      finishReason: "natural", generationMs: 0, scoringMs: 0.5, cachedTokens: null,
    });
    const model = await modaic.models.get("farouk1", "support-triage");
    const bound = await model.predictions.create({ state, reasoningEffort: "xhigh" });
    expect(await requests[2]!.json()).toEqual({
      state, model: "farouk1/support-triage", reasoning_effort: "xhigh",
    });
    expect(bound.thinking?.refund?.maxTokens).toBeNull();
    await modaic.predictions.create({ model: "mo-2.1", state, questions: params.questions });
    expect(await requests[3]!.json()).toEqual({ model: "mo-2.1", state, questions: params.questions });
    const noReasoning = setup();
    const plain = await noReasoning.modaic.predictions.create({ model: "mo-2.1", state, questions: params.questions });
    expect(plain.usage.reasoningTokens).toBeUndefined();
    expect(plain.thinking).toBeUndefined();
  });

  test("image validation errors are preserved", async () => {
    const { modaic } = setup(() => Response.json(
      { code: "invalid_image", detail: "Invalid image" }, { status: 422 },
    ));
    await expect(modaic.predictions.create({
      model: "mo-2.1", state: { type: "image_url", image_url: { url: "bad" } },
      questions: { refund: { type: "noul" } },
    })).rejects.toMatchObject({ status: 422, code: "invalid_image" });
  });

  test("create forwards all question types and options without mutating input", async () => {
    const { modaic, requests } = setup();
    const params = { workspace: "acme", slug: "support", defaultBranch: "review", description: "", model: "typesafe/jev-latest", questions };
    const before = structuredClone(params);
    await modaic.models.create(params);
    expect(await requests[0]!.json()).toEqual(before);
    expect(params).toEqual(before);
    expect(requests).toHaveLength(1);
  });

  test("update keeps branch in query, null in body, and preserves revision metadata", async () => {
    const configuration = { schemaVersion: 1, checkpoint: 0, questions, capture: { sampleRate: 0 } };
    const commit = { commitSha: "new-sha", previousSha: "old-sha", branch: "review/a & b" };
    const { modaic, requests } = setup(() => Response.json({ ...modelJson(), configuration, commit }));
    const model = await modaic.models.update(MODEL_ID, { branch: commit.branch, description: null, questions, message: "Revise" });
    expect(new URL(requests[0]!.url).searchParams.get("branch")).toBe(commit.branch);
    expect(await requests[0]!.json()).toEqual({ description: null, questions, message: "Revise" });
    expect(model.configuration).toEqual(configuration);
    expect(model.commit).toEqual(commit);
    await modaic.models.update(MODEL_ID, { message: "Only message" });
    expect(new URL(requests[1]!.url).search).toBe("");
    expect(await requests[1]!.json()).toEqual({ message: "Only message" });
  });

  test("update passes discardOptimizedInstructions through and surfaces the guardrail", async () => {
    const { modaic, requests } = setup(() => Response.json(modelJson()));
    await modaic.models.update(MODEL_ID, { questions, discardOptimizedInstructions: true });
    expect(await requests[0]!.json()).toEqual({ questions, discardOptimizedInstructions: true });
    await modaic.models.update(MODEL_ID, { questions, discardOptimizedInstructions: false });
    expect(await requests[1]!.json()).toEqual({ questions, discardOptimizedInstructions: false });

    const refused = setup(() =>
      Response.json(
        {
          type: "https://modaic.dev/problems/optimized-instructions-would-be-discarded",
          title: "Conflict",
          status: 409,
          code: "optimized_instructions_would_be_discarded",
          detail: "The questions on main contain optimized instructions (checkpoint 1).",
          details: { branch: "main", commitSha: "abc", checkpoint: 1 },
        },
        { status: 409 },
      ),
    );
    await expect(refused.modaic.models.update(MODEL_ID, { questions })).rejects.toMatchObject({
      status: 409,
      code: "optimized_instructions_would_be_discarded",
    });
  });

  test("update sends expectedHeadSha for optimistic concurrency", async () => {
    const { modaic, requests } = setup(() => Response.json(modelJson()));
    await modaic.models.update(MODEL_ID, { description: "x", expectedHeadSha: "head-1" });
    expect(await requests[0]!.json()).toEqual({ description: "x", expectedHeadSha: "head-1" });
  });

  test("version control methods hit the repository routes", async () => {
    const { modaic, requests } = setup((request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/branches") && request.method === "GET") {
        return Response.json({ branches: [{ name: "main", headSha: "h1", createdAt: "2026-09-24T00:00:00Z" }] });
      }
      if (path.endsWith("/branches")) return Response.json({ branch: "release", commitSha: "h1" }, { status: 201 });
      if (path.endsWith("/commits")) {
        if (request.method === "POST") return Response.json({ commitSha: "h2", branch: "main", previousSha: "h1" }, { status: 201 });
        return Response.json({ commits: [{ sha: "h1", parentShas: [], message: "Create Model", authorName: "bot", authorEmail: "bot@modaic.dev", createdAt: "2026-09-24T00:00:00Z" }] });
      }
      if (path.endsWith("/commits/h1")) return Response.json({ sha: "h1", parentShas: [], message: "Create Model", authorName: "bot", authorEmail: "bot@modaic.dev", committerName: "bot", committerEmail: "bot@modaic.dev", createdAt: "2026-09-24T00:00:00Z", verified: true, files: [], stats: { files: 0, additions: 0, deletions: 0, changes: 0 } });
      if (path.endsWith("/files/prompts/system.md")) return Response.json({ path: "prompts/system.md", revision: "h1", contents: "Prompt" });
      if (path.endsWith("/files")) return Response.json({ files: [{ path: "model.json", type: "blob", mode: "100644" }] });
      if (path.endsWith("/tags") && request.method === "GET") return Response.json({ tags: [{ name: "v1", commitSha: "h1" }] });
      if (path.endsWith("/tags")) return Response.json({ name: "v1", commitSha: "h1" }, { status: 201 });
      if (path.endsWith("/rollbacks")) return Response.json({ commitSha: "h2", branch: "main", previousSha: "h1" }, { status: 201 });
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({ code: "not_found" }, { status: 404 });
    });

    expect((await modaic.models.listBranches(MODEL_ID)).branches[0]!.headSha).toBe("h1");
    expect(await modaic.models.createBranch(MODEL_ID, { name: "release", sourceRef: "h1" })).toEqual({ commitSha: "h1", branch: "release", previousSha: null });
    expect((await modaic.models.listCommits(MODEL_ID, { branch: "main" })).commits[0]!.sha).toBe("h1");
    expect((await modaic.models.listFiles(MODEL_ID, { revision: "h1", path: "prompts", recursive: true })).files[0]!.path).toBe("model.json");
    expect((await modaic.models.getFile(MODEL_ID, "prompts/system.md", { revision: "h1" })).contents).toBe("Prompt");
    expect((await modaic.models.getCommit(MODEL_ID, "h1")).verified).toBe(true);
    expect((await modaic.models.commit(MODEL_ID, { branch: "main", message: "Update prompt", expectedHeadSha: "h1", changes: [{ operation: "upsert", path: "prompts/system.md", contents: "Prompt" }] })).commitSha).toBe("h2");
    expect((await modaic.models.listTags(MODEL_ID)).tags[0]!.name).toBe("v1");
    expect(await modaic.models.createTag(MODEL_ID, { name: "v1", commitSha: "h1" })).toEqual({ name: "v1", commitSha: "h1" });
    await modaic.models.deleteTag(MODEL_ID, "v1");
    expect(await modaic.models.rollback(MODEL_ID, { branch: "main", targetCommitSha: "h1", expectedHeadSha: "h2", message: "Restore" })).toEqual({ commitSha: "h2", branch: "main", previousSha: "h1" });
    await modaic.models.deleteBranch(MODEL_ID, "release");

    const base = `/api/v1/models/${MODEL_ID}`;
    const seen = await Promise.all(requests.map(async (r) => [r.method, new URL(r.url).pathname + new URL(r.url).search, r.method === "GET" || r.method === "DELETE" ? null : await r.json()]));
    expect(seen).toEqual([
      ["GET", `${base}/branches`, null],
      ["POST", `${base}/branches`, { name: "release", sourceRef: "h1" }],
      ["GET", `${base}/commits?branch=main`, null],
      ["GET", `${base}/files?revision=h1&path=prompts&recursive=true`, null],
      ["GET", `${base}/files/prompts/system.md?revision=h1`, null],
      ["GET", `${base}/commits/h1`, null],
      ["POST", `${base}/commits`, { branch: "main", message: "Update prompt", expectedHeadSha: "h1", changes: [{ operation: "upsert", path: "prompts/system.md", contents: "Prompt" }] }],
      ["GET", `${base}/tags`, null],
      ["POST", `${base}/tags`, { name: "v1", commitSha: "h1" }],
      ["DELETE", `${base}/tags/v1`, null],
      ["POST", `${base}/rollbacks`, { branch: "main", targetCommitSha: "h1", expectedHeadSha: "h2", message: "Restore" }],
      ["DELETE", `${base}/branches/release`, null],
    ]);
  });

  test("update reports a no-op when the configuration already matches", async () => {
    const configuration = { schemaVersion: 1, checkpoint: 3, questions };
    const commit = { commitSha: "head", previousSha: "head", branch: "main" };
    const { modaic, requests } = setup(() => Response.json({ ...modelJson(), configuration, commit, unchanged: true }));
    const model = await modaic.models.update(MODEL_ID, { questions });
    expect(requests).toHaveLength(1);
    expect(model.unchanged).toBe(true);
    expect(model.commit).toEqual(commit);
    expect(model.configuration).toEqual(configuration);
  });

  test("multiple handles retain their own model and client credentials", async () => {
    const requests: Request[] = [];
    const makeClient = (key: string) => new Modaic({ apiKey: key, baseUrl: "https://example.test/api/v1", fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      if (request.method === "POST" && new URL(request.url).pathname.endsWith("/models")) {
        const body = await request.clone().json();
        return Response.json({ ...modelJson(), id: body.slug, workspace: body.workspace, slug: body.slug });
      }
      if (new URL(request.url).pathname.endsWith("/systemone")) return responseFor(request);
      return Response.json({ items: [], instructionOptimizations: [], batchPredictions: [] });
    } });
    const first = await makeClient("key-a").models.create({ workspace: "team-a", slug: "first", model: "mo-2.1" });
    const second = await makeClient("key-b").models.create({ workspace: "team-b", slug: "second", model: "mo-2.1" });
    requests.length = 0;
    await Promise.all([first, second].map(async (model) => {
      await model.predictions.create({ state: {} });
      await model.examples.list();
      await model.jobs.instructionOptimizations.list();
      await model.jobs.batchPredictions.list();
    }));
    for (const [key, workspace, id] of [["key-a", "team-a", "first"], ["key-b", "team-b", "second"]]) {
      const owned = requests.filter(r => r.headers.get("authorization") === `Bearer ${key}`);
      expect(owned).toHaveLength(4);
      expect(await owned[0]!.json()).toEqual({ state: {}, model: `${workspace}/${id}` });
      expect(owned.slice(1).every(r => new URL(r.url).pathname.startsWith(`/api/v1/models/${workspace}/${id}/`))).toBe(true);
    }
    expect(JSON.stringify(first)).not.toContain("key-a");
    expect(JSON.stringify(second)).not.toContain("key-b");
  });

  test("ingest preserves unlabeled inputs and false, zero, null, and rationale", async () => {
    const { modaic, requests } = setup();
    const model = await modaic.models.get("farouk1", "support-triage");
    const inputs = [
      { id: EXAMPLE_ID, state: { nested: [false, 0, null, ""] }, annotation: { groundTruth: { refund: false, score: 0 }, groundReasoning: "" } },
      { state: null },
    ];
    const before = structuredClone(inputs);
    await model.examples.ingest(inputs);
    expect(await requests[1]!.json()).toEqual({ examples: before });
    expect(inputs).toEqual(before);
    await model.examples.annotate(EXAMPLE_ID, { groundTruth: { refund: false }, groundReasoning: "" });
    expect(await requests[2]!.json()).toEqual({ groundTruth: { refund: false }, groundReasoning: "" });
  });

  const selections: BatchSelection[] = [{ exampleIds: [EXAMPLE_ID] }, { examples: [{ id: EXAMPLE_ID, state: null }] }, { scope: "all" }];
  test.each(selections)("forwards batch selection %j and keeps idempotency in headers", async (selection) => {
    const { modaic, requests } = setup();
    const model = await modaic.models.get("farouk1", "support-triage");
    const params = { ...selection, idempotencyKey: "selection-123", branch: "review", sourceCommitSha: "pinned" };
    const before = structuredClone(params);
    await model.jobs.batchPredictions.create(params);
    expect(await requests[1]!.json()).toEqual({ ...selection, branch: "review", sourceCommitSha: "pinned" });
    expect(requests[1]!.headers.get("idempotency-key")).toBe("selection-123");
    expect(params).toEqual(before);
  });

  test("optimization takes base model and immutable uploaded dataset references", async () => {
    const requests: Request[] = [];
    const client = new Modaic({ apiKey: "test", fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return Response.json({ ...alignmentJson(), training_file: "train", datasetCommitSha: "a".repeat(40) });
    } });
    const job = await client.instructionOptimizations.create({ model: "mo-latest", destination: "acme/triage", trainingFile: "train", validationFile: "validation", evalOnlyDataset: "heldout", idempotencyKey: "optimization-dataset-1" });
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0]!.url).pathname).toBe("/api/v1/instruction-optimizations");
    expect(await requests[0]!.json()).toEqual({ model: "mo-latest", destination: "acme/triage", training_file: "train", validation_file: "validation", eval_only_dataset: "heldout", reflection: { seed: 0 } });
    expect(job.training_file).toBe("train");
    expect(job.datasetCommitSha).toBe("a".repeat(40));
  });

  test.each([undefined, { seed: 0 }, { model: "reflection-model", minibatchSize: 2, seed: 12 }])("alignment reflection defaults and overrides %j", async (reflection) => {
    const { modaic, requests } = setup();
    const model = await modaic.models.get("farouk1", "support-triage");
    await model.jobs.instructionOptimizations.create({ trainingFile: "train", branch: "main", sourceCommitSha: "pinned", maxMetricCalls: 10, idempotencyKey: "alignment-123", ...(reflection === undefined ? {} : { reflection }) });
    expect(await requests[1]!.json()).toEqual({ model: "farouk1/support-triage", training_file: "train", branch: "main", sourceCommitSha: "pinned", budget: { maxMetricCalls: 10 }, reflection: { seed: 0, ...reflection } });
    expect(requests[1]!.headers.get("idempotency-key")).toBe("alignment-123");
  });

  test("alignment budget is optional and omitted from the request when unset", async () => {
    const { modaic, requests } = setup();
    const model = await modaic.models.get("farouk1", "support-triage");
    await model.jobs.instructionOptimizations.create({ trainingFile: "train", branch: "main", sourceCommitSha: "pinned", idempotencyKey: "alignment-123" });
    expect(await requests[1]!.json()).toEqual({ model: "farouk1/support-triage", training_file: "train", branch: "main", sourceCommitSha: "pinned", reflection: { seed: 0 } });
  });

  for (const resource of ["instructionOptimizations", "batchDecisions"] as const) {
    const jobJson = resource === "instructionOptimizations" ? alignmentJson : batchJson;
    test.each(["completed", "failed", "cancelled"])(`${resource}.wait polls until %s and returns job details`, async status => {
      const states = ["queued", "running", status];
      const { modaic, requests } = setup(() => Response.json({ ...jobJson(states.shift()), error: status === "failed" ? { code: "job_failed", message: "Could not complete" } : null }));
      const result = await modaic[resource].wait(JOB_ID, { pollIntervalMs: 0 });
      expect(result.status).toBe(status);
      expect(result.error).toEqual(status === "failed" ? { code: "job_failed", message: "Could not complete" } : null);
      expect(requests).toHaveLength(3);
      expect(requests.every(r => r.method === "GET")).toBe(true);
    });
    test(`${resource}.wait times out without cancelling the job`, async () => {
      const { modaic, requests } = setup(() => Response.json(jobJson("running")));
      await expect(modaic[resource].wait(JOB_ID, { timeoutMs: 0, pollIntervalMs: 0 })).rejects.toBeInstanceOf(ModaicTimeoutError);
      expect(requests).toHaveLength(1);
      expect(requests[0]!.method).toBe("GET");
    });
  }

  test.each([401, 403, 404, 409, 422, 429, 500])("bound examples and jobs preserve HTTP %i errors without retrying", async status => {
    const { modaic, requests } = setup(request => new URL(request.url).pathname === `/api/v1/models/${MODEL_ID}` ? responseFor(request) : Response.json({ code: "problem", detail: "Request rejected", details: { reason: "test" } }, { status, headers: { "x-request-id": "req-123" } }));
    const model = await modaic.models.get("farouk1", "support-triage");
    for (const call of [() => model.examples.list(), () => model.jobs.instructionOptimizations.list(), () => model.jobs.batchPredictions.create({ scope: "all", idempotencyKey: "error-123" })]) {
      await expect(call()).rejects.toMatchObject({ status, code: "problem", requestId: "req-123", details: { reason: "test" } });
    }
    expect(requests).toHaveLength(4);
  });

  test("maps every decision answer type and falsy metadata", async () => {
    const answers: Record<string, Answer> = {
      refund: { type: "noul", noul: 0 },
      priority: { type: "choice", choice: "low", probabilities: { low: 1, high: 0 }, confidence: 1 },
      quality: { type: "score", score: 0, legend: { "0": "Poor" }, probabilities: { "0": 1 }, confidence: 1 },
    };
    const { modaic, requests } = setup(() => Response.json({ model: "typesafe/jev-latest", answers, usage: { input_tokens: 0, output_tokens: 0 }, checkpoint: 0, captured: false, revision: "sha", example_id: EXAMPLE_ID, prediction_id: JOB_ID }));
    const result: DecisionResponse = await modaic.predictions.create({ state: null, model: "typesafe/jev-latest", capture: false, questions });
    expect(result).toEqual({ model: "typesafe/jev-latest", answers, usage: { inputTokens: 0, outputTokens: 0 }, checkpoint: 0, captured: false, revision: "sha", exampleId: EXAMPLE_ID, predictionId: JOB_ID });
    expect(await requests[0]!.json()).toEqual({ state: null, model: "typesafe/jev-latest", capture: false, questions });
    expect(requests[0]!.headers.has("idempotency-key")).toBe(false);
  });

  test("encodes model and example path segments rather than treating them as URLs", async () => {
    const { modaic, requests } = setup(() => Response.json(modelJson()));
    await modaic.models.get("team /?", "model #/%");
    await modaic.examples.get("example# /%");
    expect(new URL(requests[0]!.url).pathname).toBe("/api/v1/models/team%20%2F%3F/model%20%23%2F%25");
    expect(new URL(requests[1]!.url).pathname).toBe("/api/v1/examples/example%23%20%2F%25");
  });
});

describe("Modaic", () => {
  test.each(["create", "get", "update"] as const)("binds examples and jobs on models.%s", async (method) => {
    const { modaic, requests } = setup();
    const model = method === "create"
      ? await modaic.models.create({ workspace: "farouk1", slug: "support-triage", model: "mo-2.1" })
      : method === "get"
        ? await modaic.models.get("farouk1", "support-triage")
        : await modaic.models.update(MODEL_ID, { description: "Updated" });
    expect(requests).toHaveLength(1);
    expect(Object.keys(model)).not.toContain("examples");
    expect(Object.keys(model)).not.toContain("jobs");
    expect(JSON.parse(JSON.stringify(model))).not.toHaveProperty("examples");
    expect(JSON.parse(JSON.stringify(model))).not.toHaveProperty("jobs");
    const examples = [{ state: { ticket: "charged twice" }, annotation: { groundTruth: { refund: true } } }];
    const annotation = { groundReasoning: "Duplicate charge confirmed" };
    const batch = { exampleIds: [EXAMPLE_ID], branch: "review", sourceCommitSha: "abc1234", idempotencyKey: "bound-batch-123" };
    const alignment = { trainingFile: "train", branch: "review", sourceCommitSha: "abc1234", maxMetricCalls: 10, idempotencyKey: "bound-align-123", reflection: { minibatchSize: 2, seed: 42 } };
    expect((await model.examples.ingest(examples)).examples[0]?.id).toBe(EXAMPLE_ID);
    expect((await model.examples.list({ page: 2, pageSize: 5 })).items[0]?.id).toBe(EXAMPLE_ID);
    expect((await model.examples.get(EXAMPLE_ID)).id).toBe(EXAMPLE_ID);
    expect((await model.examples.annotate(EXAMPLE_ID, annotation)).id).toBe(EXAMPLE_ID);
    expect((await model.examples.listPredictions(EXAMPLE_ID)).predictions).toEqual([]);
    expect((await model.jobs.batchPredictions.create(batch)).id).toBe(JOB_ID);
    await model.jobs.batchPredictions.list({ limit: 7 });
    expect((await model.jobs.instructionOptimizations.create(alignment)).id).toBe(JOB_ID);
    await model.jobs.instructionOptimizations.list({ limit: 8 });
    expect(requests).toHaveLength(10);

    await modaic.examples.ingest(MODEL_ID, examples);
    await modaic.examples.list(MODEL_ID, { page: 2, pageSize: 5 });
    await modaic.examples.get(EXAMPLE_ID);
    await modaic.examples.annotate(EXAMPLE_ID, annotation);
    await modaic.examples.listPredictions(EXAMPLE_ID);
    await modaic.batchDecisions.create(MODEL_ID, batch);
    await modaic.batchDecisions.list(MODEL_ID, { limit: 7 });
    await modaic.instructionOptimizations.create("farouk1/support-triage", alignment);
    await modaic.instructionOptimizations.list("farouk1/support-triage", { limit: 8 });
    for (let index = 1; index <= 9; index++) {
      const bound = requests[index]!;
      const direct = requests[index + 9]!;
      expect(bound.url).toBe(direct.url);
      expect(bound.method).toBe(direct.method);
      expect([...bound.headers]).toEqual([...direct.headers]);
      expect(await bound.text()).toBe(await direct.text());
    }
    await model.examples.list();
    await model.jobs.instructionOptimizations.list();
    await model.jobs.batchPredictions.list();
    expect(new URL(requests.at(-3)!.url).search).toBe("?page=1&pageSize=30");
    expect(new URL(requests.at(-2)!.url).search).toBe("?limit=20");
    expect(new URL(requests.at(-1)!.url).search).toBe("?limit=20");
  });

  test.each(["create", "get", "update"] as const)("binds decisions on models.%s without serializing client state", async (method) => {
    const { modaic, requests } = setup();
    const model = method === "create"
      ? await modaic.models.create({ workspace: "farouk1", slug: "support-triage", model: "mo-2.1" })
      : method === "get"
        ? await modaic.models.get("farouk1", "support-triage")
        : await modaic.models.update(MODEL_ID, { description: "Updated" });
    expect(requests).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(model))).toEqual({
      ...modelJson(),
      ...(method === "create" ? { workspace: "farouk1" } : {}),
    });
    expect(Object.keys(model)).not.toContain("decisions");

    const options = {
      state: { ticket: "charged twice" },
      questions: { refund: { type: "noul" as const, instructions: { goal: "refund eligibility" } } },
      revision: "review",
      exampleId: EXAMPLE_ID,
      capture: false,
      idempotencyKey: "bound-decision-123",
    };
    const result = await model.predictions.create(options);
    expect(result.exampleId).toBe(EXAMPLE_ID);
    expect(requests).toHaveLength(2);
    expect(requests[1]!.url).toBe("https://example.test/api/v1/systemone");
    expect(requests[1]!.headers.get("authorization")).toBe("Bearer test-key");
    expect(requests[1]!.headers.get("idempotency-key")).toBe(options.idempotencyKey);
    const boundBody = await requests[1]!.json();
    expect(boundBody).toEqual({
      state: options.state, model: "farouk1/support-triage", questions: options.questions,
      revision: "review", example_id: EXAMPLE_ID, capture: false,
    });
    await modaic.predictions.create({ ...options, model: "farouk1/support-triage" });
    expect(await requests[2]!.json()).toEqual(boundBody);
    // Extra properties from JavaScript callers cannot redirect a bound handle.
    const override = { state: {}, model: "typesafe/jev-latest" };
    await model.predictions.create(override);
    expect(await requests[3]!.json()).toEqual({ state: {}, model: "farouk1/support-triage" });
  });

  test("bound decisions preserve API errors", async () => {
    const { modaic } = setup((request) => new URL(request.url).pathname.endsWith("/systemone")
      ? Response.json({ code: "rate_limited", detail: "Slow down" }, { status: 429 })
      : responseFor(request));
    const model = await modaic.models.get("farouk1", "support-triage");
    await expect(model.predictions.create({ state: {} })).rejects.toMatchObject({
      status: 429, code: "rate_limited", message: "Slow down",
    });
  });

  test("creates a model with questions in one API call", async () => {
    const { modaic, requests } = setup();
    const questions = {
      priority: {
        type: "choice" as const,
        instructions: { goal: "Route support tickets" },
        criteria: { normal: "Routine issue", high: "Urgent blocker" },
      },
    };
    for (const model of ["mo-2.1", "typesafe/jev-latest"]) {
      const params = { workspace: "acme", slug: "support-priority", questions, model };
      const modelResponse = await modaic.models.create(params);
      expect(modelResponse.id).toBe(MODEL_ID);
      expect(modelResponse.workspace).toBe("farouk1");
      expect(modelResponse).not.toHaveProperty("owner");
      const request = requests.at(-1)!;
      expect(request.method).toBe("POST");
      expect(new URL(request.url).pathname).toBe("/api/v1/models");
      expect(await request.json()).toEqual(params);
    }
    expect(requests).toHaveLength(2);
  });

  test("covers the documented API surface", async () => {
    const { modaic, requests } = setup();

    const result = await modaic.predictions.create({
      state: { ticket: "charged twice" },
      model: "typesafe/jev-latest",
      questions: { refund: { type: "noul" } },
      exampleId: EXAMPLE_ID,
      idempotencyKey: "decision-1",
    });
    expect(result.exampleId).toBe(EXAMPLE_ID);
    expect(result.usage.inputTokens).toBe(10);
    expect((await modaic.models.list()).models[0]).toMatchObject({
      repositoryId: MODEL_ID,
      modelId: "farouk1/support-triage",
      displayName: "support-triage",
      modelApiSupported: false,
      serverlessSupported: true,
      trainingSupported: true,
      isCustom: true,
    });
    await modaic.models.create({ workspace: "farouk1", slug: "support-triage", model: "mo-2.1" });
    await modaic.models.get("farouk1", "support-triage");
    await modaic.models.update(MODEL_ID, { description: null, model: "typesafe/jev-latest" });
    await modaic.models.delete(MODEL_ID);

    await modaic.examples.ingest(MODEL_ID, [
      {
        state: { ticket: "charged twice" },
        annotation: { groundTruth: { refund: true }, groundReasoning: "duplicate" },
      },
    ]);
    await modaic.examples.list(MODEL_ID);
    await modaic.examples.get(EXAMPLE_ID);
    await modaic.examples.annotate(EXAMPLE_ID, {
      groundTruth: { refund: true },
    });
    await modaic.examples.listPredictions(EXAMPLE_ID);

    await modaic.batchDecisions.create(MODEL_ID, {
      exampleIds: [EXAMPLE_ID],
      idempotencyKey: "batch-123",
    });
    await modaic.batchDecisions.list(MODEL_ID);
    await modaic.batchDecisions.get(JOB_ID);
    await modaic.batchDecisions.cancel(JOB_ID);
    expect((await modaic.batchDecisions.wait(JOB_ID, { pollIntervalMs: 0 })).status).toBe(
      "completed",
    );

    await modaic.instructionOptimizations.create("farouk1/support-triage", { trainingFile: "train",
      branch: "main",
      sourceCommitSha: "abc1234",
      maxMetricCalls: 100,
      idempotencyKey: "alignment-123",
    });
    await modaic.instructionOptimizations.list("farouk1/support-triage");
    await modaic.instructionOptimizations.get(JOB_ID);
    await modaic.instructionOptimizations.logs(JOB_ID);
    await modaic.instructionOptimizations.cancel(JOB_ID);
    expect((await modaic.instructionOptimizations.wait(JOB_ID, { pollIntervalMs: 0 })).status).toBe(
      "completed",
    );

    expect(requests.every((request) => request.headers.get("authorization") === "Bearer test-key")).toBe(
      true,
    );
    expect(new Set(requests.map((request) => new URL(request.url).pathname))).toContain(
      "/api/v1/systemone",
    );
    expect(await requests[0]?.clone().json()).toMatchObject({ example_id: EXAMPLE_ID });
  });

  test("preserves problem details on API errors", async () => {
    const { modaic } = setup(() =>
      Response.json(
        { code: "validation_error", detail: "Bad question.", details: [{ path: ["questions"] }] },
        { status: 422, headers: { "x-request-id": "request-1" } },
      ),
    );

    try {
      await modaic.models.list();
      throw new Error("expected request to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ModaicAPIError);
      const apiError = error as ModaicAPIError;
      expect(apiError.status).toBe(422);
      expect(apiError.code).toBe("validation_error");
      expect(apiError.requestId).toBe("request-1");
      expect(apiError.message).toBe("Bad question.");
    }
  });
});


test("prediction aliases share their resources and retain current answer normalization", async () => {
  const client = new Modaic({ apiKey: "test", fetch: async () => Response.json({ model: "mo-latest", answers: { relevant: { type: "noul", noul: 0.8, p_null: 0.1 } }, predictions: { relevant: true }, prediction_id: JOB_ID, usage: { input_tokens: 0, output_tokens: 0 } }) });
  expect(client.predictions).toBe(client.decisions);
  expect(client.batchPredictions).toBe(client.batchDecisions);
  const response = await client.predictions.create({ model: "mo-latest", state: "test" });
  expect(response.predictionId).toBe(JOB_ID);
  expect(response.predictions).toEqual({ relevant: true });
  expect(response.answers.relevant).toMatchObject({ noul: 0.8, pNull: 0.1 });
});
