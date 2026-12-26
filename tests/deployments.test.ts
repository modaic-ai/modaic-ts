import { describe, expect, test } from "bun:test";

import {
  Choice,
  Modaic,
  ModaicConnectionError,
  ModaicError,
  ModaicTimeoutError,
  Noul,
  packBinaryStreamFrame,
  resolveStreamUrl,
  unpackBinaryStreamFrame,
} from "../src/index.js";
import type {
  ClientOptions,
  Deployment,
  DeploymentEvent,
  DeploymentNetworkTier,
  DeploymentOptions,
  DeploymentStatus,
  StreamEvent,
  StreamWebSocketConstructor,
  StreamWebSocketLike,
} from "../src/index.js";

const DEPLOYMENT_ID = "dp-0196a1b2c3d4";

function makeDeployment(overrides: Partial<Deployment> = {}): Deployment {
  return {
    id: DEPLOYMENT_ID,
    modelId: "mo-2.1",
    workspace: { id: "ws-1", kind: "organization", slug: "acme" },
    name: "prod-decider",
    status: "ready",
    statusMessage: null,
    modelKind: "base",
    requestedModel: "mo-2.1",
    baseModel: "mo-2.1",
    repositoryId: null,
    repositoryPath: null,
    requestedRevision: null,
    resolvedCommitSha: null,
    hasTunedAdapter: false,
    tunedMode: null,
    region: "us-east",
    regions: ["us-east"],
    gpu: "H100",
    networkTier: "standard",
    scaleToZero: false,
    scaling: {
      minReplicas: 1,
      maxReplicas: 4,
      bufferContainers: 0,
      totalMinReplicas: 1,
      totalMaxReplicas: 4,
      targetConcurrency: 8,
      maxConcurrency: 16,
      scaledownWindowSeconds: 300,
    },
    overflowPolicy: "reject",
    endpointUrl: "https://api.modaic.dev/v1/systemone",
    directEndpointUrl: "https://dp-prod-decider.api.modaic.dev/v1/systemone",
    billing: {
      hourlyRateCents: 350,
      totalBilledSeconds: 120,
      totalBilledCents: 12,
      lastBilledAt: "2026-12-20T18:00:00Z",
    },
    liveStats: { activeReplicas: 1, inFlight: 0 },
    readyAt: "2026-12-20T17:58:00Z",
    pausedAt: null,
    deletedAt: null,
    createdAt: "2026-12-20T17:55:00Z",
    updatedAt: "2026-12-20T18:00:00Z",
    ...overrides,
  };
}

function setup(handler: (request: Request) => Response | Promise<Response>) {
  const requests: Array<{ method: string; url: string; headers: Headers; body: unknown }> = [];
  const fetcher: NonNullable<ClientOptions["fetch"]> = async (input, init) => {
    const request = new Request(input, init);
    const clone = request.clone();
    const rawBody = await clone.text();
    let body: unknown = undefined;
    if (rawBody) body = JSON.parse(rawBody);
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      body,
    });
    return handler(request);
  };
  return {
    modaic: new Modaic({
      apiKey: "test-secret-key",
      baseUrl: "https://example.test/api/v1",
      fetch: fetcher,
    }),
    requests,
  };
}

describe("deployments REST lifecycle", () => {
  test("options, create, list, get, update, pause, resume, delete, and events", async () => {
    const optionsPayload: DeploymentOptions = {
      models: [{ id: "mo-2.1", displayName: "Mo 2.1", gpus: ["H100", "L40S"], defaultGpu: "H100" }],
      regions: [{ id: "us-east", name: "US East" }, { id: "eu-west", name: "EU West" }],
      networkTiers: ["standard", "low_latency"],
      maxReplicasPerWorkspace: 16,
    };
    const eventPayload: DeploymentEvent = {
      id: "evt-1",
      deploymentId: DEPLOYMENT_ID,
      type: "deployment.ready",
      message: "Deployment is ready",
      payload: { replicas: 1 },
      createdAt: "2026-12-20T17:58:00Z",
    };

    const { modaic, requests } = setup((request) => {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === "GET" && path === "/api/v1/deployments/options") {
        return Response.json(optionsPayload);
      }
      if (request.method === "POST" && path === "/api/v1/deployments") {
        return Response.json(
          { deployment: makeDeployment({ status: "provisioning", networkTier: "low_latency" }) },
          { status: 202 },
        );
      }
      if (request.method === "GET" && path === "/api/v1/deployments") {
        return Response.json({ deployments: [makeDeployment()] });
      }
      if (request.method === "GET" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
        return Response.json(makeDeployment());
      }
      if (request.method === "PATCH" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
        return Response.json(
          makeDeployment({
            name: "renamed",
            networkTier: "standard",
            scaling: { ...makeDeployment().scaling, maxReplicas: 8 },
          }),
        );
      }
      if (request.method === "POST" && path === `/api/v1/deployments/${DEPLOYMENT_ID}/pause`) {
        return Response.json(makeDeployment({ status: "paused", pausedAt: "2026-12-20T18:05:00Z" }));
      }
      if (request.method === "POST" && path === `/api/v1/deployments/${DEPLOYMENT_ID}/resume`) {
        return Response.json(makeDeployment({ status: "provisioning", pausedAt: null }));
      }
      if (request.method === "DELETE" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
        return Response.json(makeDeployment({ status: "deleting" }));
      }
      if (request.method === "GET" && path === `/api/v1/deployments/${DEPLOYMENT_ID}/events`) {
        return Response.json({ events: [eventPayload] });
      }
      return new Response("Not Found", { status: 404 });
    });

    const opts = await modaic.deployments.options();
    const tiers: DeploymentNetworkTier[] | undefined = opts.networkTiers;
    expect(tiers).toEqual(["standard", "low_latency"]);
    expect(opts.maxReplicasPerWorkspace).toBe(16);
    expect(opts.models).toHaveLength(1);
    expect(opts.regions).toHaveLength(2);

    const tier: DeploymentNetworkTier = "low_latency";
    const created = await modaic.deployments.create({
      workspace: "acme",
      model: "mo-2.1",
      name: "prod-decider",
      regions: ["us-east"],
      gpu: "H100",
      networkTier: tier,
      minReplicas: 1,
      maxReplicas: 4,
      targetConcurrency: 8,
      idempotencyKey: "dep-create-1",
    });
    expect(created.id).toBe(DEPLOYMENT_ID);
    expect(created.status).toBe("provisioning");
    expect(created.networkTier).toBe("low_latency");
    expect(requests[1]!.headers.get("idempotency-key")).toBe("dep-create-1");
    expect(requests[1]!.body).toEqual({
      workspace: "acme",
      model: "mo-2.1",
      name: "prod-decider",
      regions: ["us-east"],
      gpu: "H100",
      networkTier: "low_latency",
      minReplicas: 1,
      maxReplicas: 4,
      targetConcurrency: 8,
    });

    const listed = await modaic.deployments.list({
      workspace: "acme",
      status: "ready",
      model: "mo-2.1",
      includeDeleted: false,
      limit: 10,
      offset: 5,
    });
    expect(listed.deployments).toHaveLength(1);
    const listUrl = new URL(requests[2]!.url);
    expect(listUrl.searchParams.get("workspace")).toBe("acme");
    expect(listUrl.searchParams.get("status")).toBe("ready");
    expect(listUrl.searchParams.get("model")).toBe("mo-2.1");
    expect(listUrl.searchParams.get("includeDeleted")).toBe("false");
    expect(listUrl.searchParams.get("limit")).toBe("10");
    expect(listUrl.searchParams.get("offset")).toBe("5");

    const fetched = await modaic.deployments.get(DEPLOYMENT_ID);
    expect(fetched.id).toBe(DEPLOYMENT_ID);

    const updated = await modaic.deployments.update(DEPLOYMENT_ID, {
      name: "renamed",
      networkTier: "standard",
      maxReplicas: 8,
    });
    expect(updated.name).toBe("renamed");
    expect(updated.networkTier).toBe("standard");
    expect(updated.scaling.maxReplicas).toBe(8);
    expect(requests[4]!.body).toEqual({ name: "renamed", networkTier: "standard", maxReplicas: 8 });

    const paused = await modaic.deployments.pause(DEPLOYMENT_ID);
    expect(paused.status).toBe("paused");

    const resumed = await modaic.deployments.resume(DEPLOYMENT_ID);
    expect(resumed.status).toBe("provisioning");

    const deleted = await modaic.deployments.delete(DEPLOYMENT_ID);
    expect(deleted.status).toBe("deleting");

    const events = await modaic.deployments.events(DEPLOYMENT_ID, { limit: 25 });
    expect(events.events).toEqual([eventPayload]);
    expect(new URL(requests[8]!.url).searchParams.get("limit")).toBe("25");
  });

  test("create with wait: true polls until ready", async () => {
    let getCount = 0;
    const { modaic, requests } = setup((request) => {
      const path = new URL(request.url).pathname;
      if (request.method === "POST" && path === "/api/v1/deployments") {
        return Response.json({ deployment: makeDeployment({ status: "provisioning", directEndpointUrl: null }) }, { status: 202 });
      }
      if (request.method === "GET" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
        getCount += 1;
        return Response.json(
          makeDeployment({ status: getCount >= 2 ? "ready" : "provisioning" }),
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const ready = await modaic.deployments.create({
      workspace: "acme",
      model: "mo-2.1",
      wait: true,
      pollIntervalMs: 5,
      waitTimeoutMs: 5_000,
    });
    expect(ready.status).toBe("ready");
    expect(getCount).toBe(2);
    // Client-only wait flags must not leak into POST body.
    expect(requests[0]!.body).toEqual({ workspace: "acme", model: "mo-2.1" });
  });

  test("wait supports custom targetStatuses, throws on failed/deleted, and times out", async () => {
    const statuses: DeploymentStatus[] = ["provisioning", "paused"];
    let idx = 0;
    const { modaic: pauseClient } = setup(() => {
      const status = statuses[Math.min(idx++, statuses.length - 1)]!;
      return Response.json(makeDeployment({ status }));
    });
    const paused = await pauseClient.deployments.wait(DEPLOYMENT_ID, {
      targetStatuses: ["paused"],
      pollIntervalMs: 5,
    });
    expect(paused.status).toBe("paused");

    const { modaic: failClient } = setup(() =>
      Response.json(makeDeployment({ status: "failed", statusMessage: "GPU quota exceeded" })),
    );
    await expect(
      failClient.deployments.wait(DEPLOYMENT_ID, { pollIntervalMs: 5 }),
    ).rejects.toThrow(ModaicError);
    await expect(
      failClient.deployments.wait(DEPLOYMENT_ID, { pollIntervalMs: 5 }),
    ).rejects.toThrow(/GPU quota exceeded/);

    const { modaic: deletedClient } = setup(() =>
      Response.json(makeDeployment({ status: "deleted" })),
    );
    await expect(
      deletedClient.deployments.wait(DEPLOYMENT_ID, { pollIntervalMs: 5 }),
    ).rejects.toThrow(/deleted/);

    const { modaic: slowClient } = setup(() =>
      Response.json(makeDeployment({ status: "provisioning" })),
    );
    await expect(
      slowClient.deployments.wait(DEPLOYMENT_ID, { pollIntervalMs: 5, timeoutMs: 20 }),
    ).rejects.toThrow(ModaicTimeoutError);
  });
});

describe("resolveStreamUrl and binary part framing", () => {
  test("resolveStreamUrl converts http(s) to ws(s) and appends /stream idempotently", () => {
    expect(resolveStreamUrl("https://dp-abc.api.modaic.dev/v1/systemone"))
      .toBe("wss://dp-abc.api.modaic.dev/v1/systemone/stream");
    expect(resolveStreamUrl("https://dp-abc.api.modaic.dev/v1/systemone/"))
      .toBe("wss://dp-abc.api.modaic.dev/v1/systemone/stream");
    expect(resolveStreamUrl("http://127.0.0.1:9999/v1/systemone"))
      .toBe("ws://127.0.0.1:9999/v1/systemone/stream");
    expect(resolveStreamUrl("http://127.0.0.1:9999/v1/systemone/stream/"))
      .toBe("ws://127.0.0.1:9999/v1/systemone/stream");
    expect(resolveStreamUrl("wss://dp-abc.api.modaic.dev/v1/systemone/stream"))
      .toBe("wss://dp-abc.api.modaic.dev/v1/systemone/stream");
    expect(() => resolveStreamUrl("")).toThrow(TypeError);
    expect(() => resolveStreamUrl("ftp://example.com/v1/systemone")).toThrow(TypeError);
  });

  test("packBinaryStreamFrame / unpackBinaryStreamFrame exact big-endian u32 layout", () => {
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00]);
    const header = {
      id: "req-42",
      drop_policy: "latest",
      request: {
        state: { camera: "front" },
        assets: {
          frame: { type: "image", format: "jpeg", part: 0, bytes: jpegBytes.byteLength, cache: true },
          clip: { type: "audio", format: "wav", part: 1, bytes: wavBytes.byteLength },
        },
      },
    };

    const packed = packBinaryStreamFrame(header, [jpegBytes, wavBytes]);
    const headerJsonBytes = new TextEncoder().encode(JSON.stringify(header));
    const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);

    expect(view.getUint32(0, false)).toBe(headerJsonBytes.byteLength);
    expect(packed.byteLength).toBe(4 + headerJsonBytes.byteLength + jpegBytes.byteLength + wavBytes.byteLength);

    const unpacked = unpackBinaryStreamFrame(packed);
    expect(unpacked.header).toEqual(header);
    expect(unpacked.parts).toHaveLength(2);
    expect(Array.from(unpacked.parts[0]!)).toEqual(Array.from(jpegBytes));
    expect(Array.from(unpacked.parts[1]!)).toEqual(Array.from(wavBytes));

    expect(() => unpackBinaryStreamFrame(new Uint8Array([0, 0]))).toThrow(RangeError);
    expect(() => unpackBinaryStreamFrame(new Uint8Array([0, 0, 1, 0, 123, 125]))).toThrow(RangeError);
  });
});

interface WsServerCapture {
  authHeaders: Array<string | null>;
  textFrames: Array<Record<string, unknown>>;
  binaryFrames: Array<{ header: Record<string, unknown>; parts: Uint8Array[] }>;
}

function startMockInferenceServer() {
  const capture: WsServerCapture = {
    authHeaders: [],
    textFrames: [],
    binaryFrames: [],
  };

  const server = Bun.serve<{ auth: string | null }>({
    port: 0,
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/systemone/stream") {
        const auth = req.headers.get("authorization");
        capture.authHeaders.push(auth);
        if (srv.upgrade(req, { data: { auth } })) return undefined;
        return new Response("Upgrade failed", { status: 500 });
      }
      return new Response("Not Found", { status: 404 });
    },
    websocket: {
      open(ws) {
        ws.send(JSON.stringify({
          type: "ready",
          protocol: "systemone-ws-v1",
          session_cache_enabled: true,
          max_hot_assets: 64,
          max_ram_bytes: 1_073_741_824,
        }));
      },
      message(ws, message) {
        let envelope: Record<string, unknown>;
        let binaryParts: Uint8Array[] = [];

        if (typeof message === "string") {
          envelope = JSON.parse(message) as Record<string, unknown>;
          capture.textFrames.push(envelope);
        } else {
          const bytes = message instanceof Uint8Array
            ? message
            : new Uint8Array(message);
          const unpacked = unpackBinaryStreamFrame(bytes);
          envelope = unpacked.header;
          binaryParts = unpacked.parts;
          capture.binaryFrames.push(unpacked);
        }

        const id = envelope.id as string;
        const request = envelope.request as Record<string, unknown>;
        const state = request.state as Record<string, unknown>;

        if (state.trigger === "error") {
          ws.send(JSON.stringify({
            type: "error",
            id,
            error: {
              type: "missing_asset",
              message: "Cached asset not found",
              missing: ["frame_0"],
            },
          }));
          return;
        }

        if (state.trigger === "drop") {
          ws.send(JSON.stringify({
            type: "dropped",
            id,
            superseded_by: "req-newer-99",
          }));
          return;
        }

        const questions = (request.questions ?? {}) as Record<string, { type: string }>;
        const answers: Record<string, unknown> = {};
        for (const [name, q] of Object.entries(questions)) {
          if (q.type === "choice") {
            answers[name] = {
              type: "choice",
              choice: binaryParts.length > 0 ? "obstacle" : "clear",
              probabilities: { obstacle: binaryParts.length > 0 ? 0.94 : 0.1, clear: binaryParts.length > 0 ? 0.06 : 0.9 },
              confidence: binaryParts.length > 0 ? 0.94 : 0.9,
            };
          } else if (q.type === "noul") {
            answers[name] = { type: "noul", noul: name.startsWith("__modaic_answerable_") ? 0.95 : 0.87 };
          }
        }

        ws.send(JSON.stringify({
          type: "response",
          id,
          response: {
            model: "mo-2.1",
            answers,
            usage: { input_tokens: 42, output_tokens: 3 },
          },
        }));
      },
    },
  });

  return { server, capture };
}

describe("WebSocket System One streaming", () => {
  test("real Bun WS server: auth header, ready handshake, JSON & binary JPEG frames, drop, error, decide, async iterator, and full lifecycle", async () => {
    const { server, capture } = startMockInferenceServer();
    try {
      const directEndpointUrl = `http://127.0.0.1:${server.port}/v1/systemone`;
      let status: DeploymentStatus = "provisioning";

      const { modaic } = setup((request) => {
        const path = new URL(request.url).pathname;
        if (request.method === "POST" && path === "/api/v1/deployments") {
          status = "provisioning";
          return Response.json(
            { deployment: makeDeployment({ status, directEndpointUrl: null }) },
            { status: 202 },
          );
        }
        if (request.method === "GET" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
          status = "ready";
          return Response.json(makeDeployment({ status, directEndpointUrl }));
        }
        if (request.method === "DELETE" && path === `/api/v1/deployments/${DEPLOYMENT_ID}`) {
          status = "deleting";
          return Response.json(makeDeployment({ status, directEndpointUrl }));
        }
        return new Response("Not Found", { status: 404 });
      });

      // Full pipeline: create(wait: true) -> stream -> decide -> delete
      const deployment = await modaic.deployments.create({
        workspace: "acme",
        model: "mo-2.1",
        wait: true,
        pollIntervalMs: 5,
      });
      expect(deployment.status).toBe("ready");
      expect(deployment.directEndpointUrl).toBe(directEndpointUrl);

      const rawJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0xff, 0xd9]);

      // Use `await using` to verify Symbol.asyncDispose closes cleanly.
      {
        await using stream = await modaic.deployments.stream(deployment.id);

        // 1. Handshake & Authorization header
        expect(capture.authHeaders[0]).toBe("Bearer test-secret-key");
        expect(stream.ready).toEqual({
          type: "ready",
          protocol: "systemone-ws-v1",
        });

        // 2. JSON text frame with decide() and hydrated primitives + Nullable
        const textResult = await stream.decide({
          state: { text: "Road ahead is empty" },
          questions: {
            hazard: new Choice({
              instructions: "Is there an obstacle?",
              criteria: { obstacle: "Blocked path", clear: "Open path" },
            }),
            urgent: new Noul({ instructions: "Requires immediate braking?" }).nullable(0.5),
          },
        });
        expect(textResult.answers.hazard).toBeInstanceOf(Choice);
        expect(textResult.answers.hazard.choice).toBe("clear");
        expect(textResult.answers.urgent).toBeInstanceOf(Noul);
        expect(textResult.answers.urgent?.noul).toBe(0.87);
        expect(textResult.usage.inputTokens).toBe(42);
        expect(capture.textFrames).toHaveLength(1);
        expect(capture.textFrames[0]!.drop_policy).toBe("fifo");

        // 3. Binary "part" frame with raw JPEG Uint8Array (zero base64!)
        const binaryResult = await stream.decide({
          state: { frame: "front_cam" },
          dropPolicy: "latest",
          assets: {
            front_cam: { type: "image", format: "jpeg", data: rawJpeg },
          },
          questions: {
            hazard: new Choice({
              instructions: "Inspect front camera frame",
              criteria: { obstacle: "Blocked path", clear: "Open path" },
            }),
          },
        });
        expect(binaryResult.answers.hazard).toBeInstanceOf(Choice);
        expect(binaryResult.answers.hazard.choice).toBe("obstacle");
        expect(capture.binaryFrames).toHaveLength(1);
        expect(capture.binaryFrames[0]!.header.drop_policy).toBe("latest");
        const sentRequest = capture.binaryFrames[0]!.header.request as Record<string, unknown>;
        const sentAssets = sentRequest.assets as Record<string, Record<string, unknown>>;
        expect(sentAssets.front_cam).toEqual({
          type: "image",
          format: "jpeg",
          part: 0,
          bytes: rawJpeg.byteLength,
        });
        expect(Array.from(capture.binaryFrames[0]!.parts[0]!)).toEqual(Array.from(rawJpeg));

        // 4. decide() rejects on dropped and error events
        await expect(
          stream.decide({
            state: { trigger: "drop" },
            dropPolicy: "latest",
            questions: { ok: new Noul({ instructions: "ok?" }) },
          }),
        ).rejects.toThrow(/superseded by req-newer-99/);

        await expect(
          stream.decide({
            state: { trigger: "error" },
            questions: { ok: new Noul({ instructions: "ok?" }) },
          }),
        ).rejects.toThrow(/missing_asset.*Cached asset not found/);

        // 5. Async iterator (`for await`) receives response, dropped, and error events
        const id1 = stream.send({
          id: "iter-1",
          state: { text: "frame 1" },
          questions: { ok: new Noul({ instructions: "ok?" }) },
        });
        const id2 = stream.send({
          id: "iter-2",
          state: { trigger: "drop" },
          dropPolicy: "latest",
          questions: { ok: new Noul({ instructions: "ok?" }) },
        });
        const id3 = stream.send({
          id: "iter-3",
          state: { trigger: "error" },
          questions: { ok: new Noul({ instructions: "ok?" }) },
        });
        expect([id1, id2, id3]).toEqual(["iter-1", "iter-2", "iter-3"]);

        const collected: StreamEvent[] = [];
        for await (const event of stream) {
          collected.push(event);
          if (collected.length === 3) break;
        }
        expect(collected.map((e) => e.type)).toEqual(["response", "dropped", "error"]);
        expect(collected[0]).toMatchObject({ type: "response", id: "iter-1" });
        expect(collected[1]).toEqual({ type: "dropped", id: "iter-2", supersededBy: "req-newer-99" });
        expect(collected[2]).toEqual({
          type: "error",
          id: "iter-3",
          error: {
            type: "missing_asset",
            message: "Cached asset not found",
            missing: ["frame_0"],
          },
        });
      }

      // 6. Delete deployment to complete pipeline
      const deleted = await modaic.deployments.delete(deployment.id);
      expect(deleted.status).toBe("deleting");
    } finally {
      await server.stop(true);
    }
  });

  test("falls back cleanly if browser-style WebSocket rejects 2nd argument", async () => {
    const calls: Array<{ url: string; hasOptions: boolean }> = [];

    class BrowserStyleWebSocket implements StreamWebSocketLike {
      readyState = 1;
      binaryType = "blob";
      readonly #listeners = new Map<string, Set<(event: unknown) => void>>();

      constructor(url: string, options?: { headers?: Record<string, string> }) {
        calls.push({ url, hasOptions: options !== undefined });
        if (options !== undefined) {
          throw new SyntaxError("Invalid subprotocol");
        }
        queueMicrotask(() => {
          this.#emit("message", {
            data: JSON.stringify({
              type: "ready",
              protocol: "systemone-ws-v1",
              session_cache_enabled: false,
              max_hot_assets: 0,
              max_ram_bytes: 0,
            }),
          });
        });
      }

      send(_data: string | Uint8Array | ArrayBuffer): void {}

      close(): void {
        this.readyState = 3;
        this.#emit("close", {});
      }

      addEventListener(type: string, listener: (event: unknown) => void): void {
        let set = this.#listeners.get(type);
        if (!set) {
          set = new Set();
          this.#listeners.set(type, set);
        }
        set.add(listener);
      }

      removeEventListener(type: string, listener: (event: unknown) => void): void {
        this.#listeners.get(type)?.delete(listener);
      }

      #emit(type: string, event: unknown): void {
        for (const listener of this.#listeners.get(type) ?? []) {
          listener(event);
        }
      }
    }

    const { modaic } = setup(() => Response.json(makeDeployment()));
    const stream = await modaic.deployments.stream(makeDeployment(), {
      WebSocket: BrowserStyleWebSocket as unknown as StreamWebSocketConstructor,
    });
    expect(calls).toEqual([
      { url: "wss://dp-prod-decider.api.modaic.dev/v1/systemone/stream", hasOptions: true },
      { url: "wss://dp-prod-decider.api.modaic.dev/v1/systemone/stream", hasOptions: false },
    ]);
    expect(stream.ready.protocol).toBe("systemone-ws-v1");
    await stream.close();
    expect(() => stream.send({ state: { a: 1 } })).toThrow(ModaicConnectionError);
  });
});
