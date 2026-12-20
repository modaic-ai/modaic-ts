import {
  type ExpandedQuestions,
  type WireDecisionResponse,
  expandQuestions,
  hydrateDecisionResponse,
} from "./decision-codec.js";
import { ModaicConnectionError, ModaicError, ModaicTimeoutError } from "./errors.js";
import { segment, type Transport } from "./transport.js";
import type {
  Answer,
  DecisionQuestions,
  DecisionResponse,
  InferredDecisionResponse,
  JsonValue,
  Question,
  QuestionInput,
  ReasoningEffort,
} from "./types.js";

export type DeploymentStatus =
  | "provisioning"
  | "ready"
  | "paused"
  | "deleting"
  | "deleted"
  | "failed";

export interface DeploymentWorkspace {
  id: string;
  kind: "user" | "organization" | (string & {});
  slug: string;
}

export interface DeploymentScaling {
  minReplicas: number;
  maxReplicas: number;
  bufferContainers: number;
  totalMinReplicas: number;
  totalMaxReplicas: number;
  targetConcurrency: number;
  maxConcurrency: number;
  scaledownWindowSeconds: number;
}

export interface DeploymentBilling {
  hourlyRateCents: number;
  totalBilledSeconds: number;
  totalBilledCents: number;
  lastBilledAt: string | null;
}

export interface Deployment {
  id: string;
  modelId: string;
  workspace: DeploymentWorkspace;
  name: string | null;
  status: DeploymentStatus;
  statusMessage: string | null;
  modelKind: string;
  requestedModel: string;
  baseModel: string;
  repositoryId: string | null;
  repositoryPath: string | null;
  requestedRevision: string | null;
  resolvedCommitSha: string | null;
  hasTunedAdapter: boolean;
  tunedMode: string | null;
  region: string;
  regions: string[];
  gpu: string;
  scaleToZero: boolean;
  scaling: DeploymentScaling;
  overflowPolicy: string;
  endpointUrl: string | null;
  directEndpointUrl: string | null;
  billing: DeploymentBilling;
  liveStats: Record<string, unknown> | null;
  readyAt: string | null;
  pausedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeploymentList {
  deployments: Deployment[];
}

export interface DeploymentOptionModel {
  id?: string;
  model?: string;
  name?: string;
  displayName?: string;
  gpus?: string[];
  defaultGpu?: string;
  [key: string]: unknown;
}

export interface DeploymentOptionRegion {
  id?: string;
  code?: string;
  name?: string;
  label?: string;
  [key: string]: unknown;
}

export interface DeploymentOptions {
  models: DeploymentOptionModel[];
  regions: DeploymentOptionRegion[];
  maxReplicasPerWorkspace: number;
  [key: string]: unknown;
}

export interface CreateDeploymentParams {
  workspace: string;
  model: string;
  name?: string;
  revision?: string;
  region?: string;
  regions?: string[];
  gpu?: string;
  scaleToZero?: boolean;
  minReplicas?: number;
  maxReplicas?: number;
  bufferContainers?: number;
  targetConcurrency?: number;
  maxConcurrency?: number;
  scaledownWindowSeconds?: number;
  overflowPolicy?: string;
  idempotencyKey?: string;
  wait?: boolean;
  waitTimeoutMs?: number;
  pollIntervalMs?: number;
}

export interface UpdateDeploymentParams {
  name?: string;
  revision?: string;
  regions?: string[];
  scaleToZero?: boolean;
  minReplicas?: number;
  maxReplicas?: number;
  bufferContainers?: number;
  targetConcurrency?: number;
  maxConcurrency?: number;
  scaledownWindowSeconds?: number;
  overflowPolicy?: string;
}

export interface ListDeploymentsParams {
  workspace?: string;
  status?: DeploymentStatus;
  model?: string;
  includeDeleted?: boolean;
  limit?: number;
  offset?: number;
}

export interface DeploymentEvent {
  id: string;
  deploymentId?: string;
  type: string;
  message?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt: string;
  [key: string]: unknown;
}

export interface DeploymentEventList {
  events: DeploymentEvent[];
}

export interface WaitDeploymentOptions {
  targetStatuses?: readonly DeploymentStatus[];
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export type StreamDropPolicy = "fifo" | "latest";

export interface StreamBinaryAsset {
  type?: "image" | "audio" | "video";
  format: "png" | "jpg" | "jpeg" | "wav" | "mp3" | "mp4" | "webm";
  data: Uint8Array | ArrayBuffer;
  cache?: boolean;
}

export interface StreamBase64Asset {
  type?: "image" | "audio" | "video";
  format: "png" | "jpg" | "jpeg" | "wav" | "mp3" | "mp4" | "webm";
  dataBase64: string;
  cache?: boolean;
}

export type StreamAssetInput = StreamBinaryAsset | StreamBase64Asset;

export interface StreamWebSocketLike {
  readonly readyState: number;
  binaryType: string;
  send(data: string | Uint8Array | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export type StreamWebSocketConstructor = new (
  url: string,
  options?: { headers?: Record<string, string> },
) => StreamWebSocketLike;

export interface StreamConnectOptions {
  url?: string;
  headers?: Record<string, string>;
  connectTimeoutMs?: number;
  WebSocket?: StreamWebSocketConstructor;
}

export interface StreamSendParams<Q extends DecisionQuestions = Record<string, Question>> {
  id?: string;
  state: JsonValue;
  questions?: Q;
  model?: string;
  revision?: string;
  assets?: Record<string, StreamAssetInput>;
  reasoningEffort?: ReasoningEffort;
  exampleId?: string;
  capture?: boolean;
  dropPolicy?: StreamDropPolicy;
  evictAssets?: string[];
}

export interface StreamReadyEvent {
  type: "ready";
  protocol: string;
  sessionCacheEnabled: boolean;
  maxHotAssets: number;
  maxRamBytes: number;
}

export interface StreamResponseEvent<A = Answer> {
  type: "response";
  id: string;
  response: DecisionResponse<A>;
}

export interface StreamDroppedEvent {
  type: "dropped";
  id: string;
  supersededBy: string;
}

export interface StreamErrorEvent {
  type: "error";
  id: string | null;
  error: {
    type: string;
    message: string;
    missing?: string[];
  };
}

export type StreamEvent =
  | StreamReadyEvent
  | StreamResponseEvent
  | StreamDroppedEvent
  | StreamErrorEvent;

export interface BinaryStreamFrame {
  header: Record<string, unknown>;
  parts: Uint8Array[];
}

const WS_CLOSED = 3;
const TERMINAL_FAILURE_STATUSES = new Set<DeploymentStatus>(["failed", "deleted"]);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
  return data instanceof Uint8Array
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resolveStreamUrl(endpointUrl: string): string {
  const trimmed = endpointUrl.trim();
  if (!trimmed) {
    throw new TypeError("Deployment directEndpointUrl must be a non-empty URL.");
  }
  let wsUrl: string;
  if (trimmed.startsWith("https://")) {
    wsUrl = `wss://${trimmed.slice("https://".length)}`;
  } else if (trimmed.startsWith("http://")) {
    wsUrl = `ws://${trimmed.slice("http://".length)}`;
  } else if (trimmed.startsWith("wss://") || trimmed.startsWith("ws://")) {
    wsUrl = trimmed;
  } else {
    throw new TypeError(`Unsupported deployment endpoint protocol: ${trimmed}`);
  }
  const normalized = wsUrl.replace(/\/+$/, "");
  return normalized.endsWith("/stream") ? normalized : `${normalized}/stream`;
}

export function packBinaryStreamFrame(
  header: Record<string, unknown>,
  parts: readonly (Uint8Array | ArrayBuffer)[],
): Uint8Array {
  const headerBytes = textEncoder.encode(JSON.stringify(header));
  const normalizedParts = parts.map(toUint8Array);
  let totalBytes = 4 + headerBytes.byteLength;
  for (const part of normalizedParts) {
    totalBytes += part.byteLength;
  }
  const frame = new Uint8Array(totalBytes);
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setUint32(0, headerBytes.byteLength, false);
  frame.set(headerBytes, 4);
  let offset = 4 + headerBytes.byteLength;
  for (const part of normalizedParts) {
    frame.set(part, offset);
    offset += part.byteLength;
  }
  return frame;
}

export function unpackBinaryStreamFrame(frame: Uint8Array | ArrayBuffer): BinaryStreamFrame {
  const bytes = toUint8Array(frame);
  if (bytes.byteLength < 4) {
    throw new RangeError("Binary stream frame is too short to contain a header length.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLen = view.getUint32(0, false);
  if (4 + headerLen > bytes.byteLength) {
    throw new RangeError(
      `Binary stream frame header length (${headerLen}) exceeds frame size (${bytes.byteLength - 4}).`,
    );
  }
  const headerText = textDecoder.decode(bytes.subarray(4, 4 + headerLen));
  const parsed: unknown = JSON.parse(headerText);
  if (!isObject(parsed)) {
    throw new TypeError("Binary stream frame header must be a JSON object.");
  }

  const payload = bytes.subarray(4 + headerLen);
  const partDescriptors: Array<{ part: number; bytes: number }> = [];
  if (isObject(parsed.request) && isObject(parsed.request.assets)) {
    for (const asset of Object.values(parsed.request.assets)) {
      if (isObject(asset) && typeof asset.part === "number" && typeof asset.bytes === "number") {
        partDescriptors.push({ part: asset.part, bytes: asset.bytes });
      }
    }
  }

  if (partDescriptors.length > 0) {
    partDescriptors.sort((a, b) => a.part - b.part);
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (let idx = 0; idx < partDescriptors.length; idx += 1) {
      const descriptor = partDescriptors[idx]!;
      if (descriptor.part !== idx || !Number.isInteger(descriptor.bytes) || descriptor.bytes < 0) {
        throw new RangeError(`Invalid binary part descriptor at index ${idx}.`);
      }
      if (offset + descriptor.bytes > payload.byteLength) {
        throw new RangeError(`Binary part ${idx} exceeds frame payload length.`);
      }
      parts.push(payload.subarray(offset, offset + descriptor.bytes));
      offset += descriptor.bytes;
    }
    if (offset !== payload.byteLength) {
      throw new RangeError(
        `Binary frame has ${payload.byteLength - offset} trailing bytes not accounted for by part descriptors.`,
      );
    }
    return { header: parsed, parts };
  }

  return {
    header: parsed,
    parts: payload.byteLength > 0 ? [payload] : [],
  };
}

function parseReadyEvent(raw: Record<string, unknown>): StreamReadyEvent {
  if (
    raw.type !== "ready"
    || typeof raw.protocol !== "string"
    || typeof raw.session_cache_enabled !== "boolean"
    || typeof raw.max_hot_assets !== "number"
    || typeof raw.max_ram_bytes !== "number"
  ) {
    throw new ModaicConnectionError("Deployment stream returned an invalid ready handshake.");
  }
  return {
    type: "ready",
    protocol: raw.protocol,
    sessionCacheEnabled: raw.session_cache_enabled,
    maxHotAssets: raw.max_hot_assets,
    maxRamBytes: raw.max_ram_bytes,
  };
}

function decodeWsMessageData(data: unknown): Record<string, unknown> {
  let text: string;
  if (typeof data === "string") {
    text = data;
  } else if (data instanceof ArrayBuffer) {
    text = textDecoder.decode(new Uint8Array(data));
  } else if (ArrayBuffer.isView(data)) {
    text = textDecoder.decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  } else {
    throw new ModaicConnectionError("Deployment stream received an unsupported message payload.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new ModaicConnectionError("Deployment stream received invalid JSON.", { cause });
  }
  if (!isObject(parsed)) {
    throw new ModaicConnectionError("Deployment stream message must be a JSON object.");
  }
  return parsed;
}

function openWebSocket(
  WebSocketCtor: StreamWebSocketConstructor,
  url: string,
  headers: Record<string, string>,
): StreamWebSocketLike {
  try {
    return new WebSocketCtor(url, { headers });
  } catch {
    return new WebSocketCtor(url);
  }
}

interface PendingDecision {
  resolve: (response: DecisionResponse) => void;
  reject: (error: Error) => void;
}

interface IteratorWaiter {
  resolve: (result: IteratorResult<StreamEvent>) => void;
}

export class DeploymentStream implements AsyncIterable<StreamEvent> {
  readonly ready: StreamReadyEvent;
  readonly #ws: StreamWebSocketLike;
  readonly #pendingQuestions = new Map<string, Pick<ExpandedQuestions, "definitions" | "gates">>();
  readonly #pendingDecisions = new Map<string, PendingDecision>();
  readonly #eventQueue: StreamEvent[] = [];
  readonly #iteratorWaiters: IteratorWaiter[] = [];
  #iteratorActive = false;
  #closed = false;
  #closePromise: Promise<void> | null = null;
  #idCounter = 0;

  readonly #onMessage = (event: unknown): void => {
    const data = isObject(event) ? event.data : event;
    let raw: Record<string, unknown>;
    try {
      raw = decodeWsMessageData(data);
    } catch {
      return;
    }
    this.#handleMessage(raw);
  };

  readonly #onClose = (): void => {
    this.#finalize(new ModaicConnectionError("Deployment stream closed."));
  };

  readonly #onError = (): void => {
    this.#finalize(new ModaicConnectionError("Deployment stream encountered a connection error."));
  };

  private constructor(ws: StreamWebSocketLike, ready: StreamReadyEvent) {
    this.#ws = ws;
    this.ready = ready;
    this.#ws.addEventListener("message", this.#onMessage);
    this.#ws.addEventListener("close", this.#onClose);
    this.#ws.addEventListener("error", this.#onError);
  }

  static connect(
    url: string,
    apiKey: string,
    options: StreamConnectOptions & { defaultTimeoutMs: number },
  ): Promise<DeploymentStream> {
    const WebSocketCtor = options.WebSocket
      ?? (globalThis.WebSocket as unknown as StreamWebSocketConstructor | undefined);
    if (!WebSocketCtor) {
      return Promise.reject(
        new ModaicConnectionError("A global WebSocket implementation or options.WebSocket is required."),
      );
    }

    const headers: Record<string, string> = {
      ...options.headers,
      Authorization: `Bearer ${apiKey}`,
    };
    const timeoutMs = options.connectTimeoutMs ?? options.defaultTimeoutMs;

    return new Promise<DeploymentStream>((resolve, reject) => {
      let ws: StreamWebSocketLike;
      try {
        ws = openWebSocket(WebSocketCtor, url, headers);
        ws.binaryType = "arraybuffer";
      } catch (cause) {
        reject(new ModaicConnectionError("Could not open deployment stream WebSocket.", { cause }));
        return;
      }

      let settled = false;
      const cleanup = (): void => {
        clearTimeout(timer);
        ws.removeEventListener("message", onHandshakeMessage);
        ws.removeEventListener("error", onHandshakeError);
        ws.removeEventListener("close", onHandshakeClose);
      };

      const fail = (error: Error): void => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          ws.close();
        } catch {
          // Ignore close errors while tearing down a failed handshake.
        }
        reject(error);
      };

      const timer = setTimeout(() => {
        fail(new ModaicTimeoutError("Timed out waiting for deployment stream ready handshake."));
      }, timeoutMs);

      const onHandshakeMessage = (event: unknown): void => {
        if (settled) return;
        const data = isObject(event) ? event.data : event;
        let raw: Record<string, unknown>;
        try {
          raw = decodeWsMessageData(data);
        } catch (error) {
          fail(error instanceof Error ? error : new ModaicConnectionError("Invalid handshake frame."));
          return;
        }
        if (raw.type === "error") {
          const errObj = isObject(raw.error) ? raw.error : {};
          const msg = typeof errObj.message === "string"
            ? errObj.message
            : "Deployment stream rejected handshake.";
          fail(new ModaicConnectionError(msg));
          return;
        }
        try {
          const ready = parseReadyEvent(raw);
          settled = true;
          cleanup();
          resolve(new DeploymentStream(ws, ready));
        } catch (error) {
          fail(error instanceof Error ? error : new ModaicConnectionError("Invalid ready handshake."));
        }
      };

      const onHandshakeError = (): void => {
        fail(new ModaicConnectionError("Could not connect to deployment stream."));
      };

      const onHandshakeClose = (): void => {
        fail(new ModaicConnectionError("Deployment stream closed before ready handshake."));
      };

      ws.addEventListener("message", onHandshakeMessage);
      ws.addEventListener("error", onHandshakeError);
      ws.addEventListener("close", onHandshakeClose);
    });
  }

  send<Q extends DecisionQuestions = DecisionQuestions>(params: StreamSendParams<Q>): string {
    if (this.#closed || this.#ws.readyState === WS_CLOSED) {
      throw new ModaicConnectionError("Deployment stream is closed.");
    }

    const id = params.id ?? this.#nextId();
    const expanded = expandQuestions(params.questions);
    this.#pendingQuestions.set(id, { definitions: expanded.definitions, gates: expanded.gates });

    const binaryParts: Uint8Array[] = [];
    let wireAssets: Record<string, Record<string, unknown>> | undefined;
    if (params.assets !== undefined) {
      wireAssets = {};
      for (const [assetId, asset] of Object.entries(params.assets)) {
        if ("data" in asset) {
          const raw = toUint8Array(asset.data);
          const partIndex = binaryParts.length;
          binaryParts.push(raw);
          wireAssets[assetId] = {
            ...(asset.type === undefined ? {} : { type: asset.type }),
            format: asset.format,
            part: partIndex,
            bytes: raw.byteLength,
            ...(asset.cache ? { cache: true } : {}),
          };
        } else {
          wireAssets[assetId] = {
            ...(asset.type === undefined ? {} : { type: asset.type }),
            format: asset.format,
            data_base64: asset.dataBase64,
            ...(asset.cache ? { cache: true } : {}),
          };
        }
      }
    }

    const request: Record<string, unknown> = {
      state: params.state,
      ...(params.model === undefined ? {} : { model: params.model }),
      ...(expanded.questions === undefined ? {} : { questions: expanded.questions }),
      ...(params.revision === undefined ? {} : { revision: params.revision }),
      ...(params.exampleId === undefined ? {} : { example_id: params.exampleId }),
      ...(params.capture === undefined ? {} : { capture: params.capture }),
      ...(params.reasoningEffort === undefined ? {} : { reasoning_effort: params.reasoningEffort }),
      ...(wireAssets === undefined ? {} : { assets: wireAssets }),
    };

    const envelope: Record<string, unknown> = {
      id,
      drop_policy: params.dropPolicy ?? "fifo",
      request,
      ...(params.evictAssets === undefined ? {} : { evict_assets: params.evictAssets }),
    };

    if (binaryParts.length > 0) {
      this.#ws.send(packBinaryStreamFrame(envelope, binaryParts));
    } else {
      this.#ws.send(JSON.stringify(envelope));
    }

    return id;
  }

  decide<const Q extends Record<string, QuestionInput>>(
    params: Omit<StreamSendParams, "questions"> & { questions: Q },
  ): Promise<InferredDecisionResponse<Q>>;
  decide(params: StreamSendParams): Promise<DecisionResponse>;
  decide(params: StreamSendParams<DecisionQuestions>): Promise<DecisionResponse<Answer | null>>;
  decide(params: StreamSendParams<DecisionQuestions>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let id: string;
      try {
        id = this.send(params);
      } catch (error) {
        reject(error);
        return;
      }
      this.#pendingDecisions.set(id, { resolve, reject });
    });
  }

  [Symbol.asyncIterator](): AsyncIterableIterator<StreamEvent> {
    this.#iteratorActive = true;
    const next = (): Promise<IteratorResult<StreamEvent>> => {
      const queued = this.#eventQueue.shift();
      if (queued !== undefined) {
        return Promise.resolve({ value: queued, done: false });
      }
      if (this.#closed) {
        return Promise.resolve({ value: undefined, done: true });
      }
      return new Promise<IteratorResult<StreamEvent>>((resolve) => {
        this.#iteratorWaiters.push({ resolve });
      });
    };

    return {
      next,
      return: async (): Promise<IteratorResult<StreamEvent>> => {
        await this.close();
        return { value: undefined, done: true };
      },
      [Symbol.asyncIterator]() {
        return this;
      },
    };
  }

  close(code = 1000, reason?: string): Promise<void> {
    if (this.#closePromise) return this.#closePromise;
    if (this.#closed || this.#ws.readyState === WS_CLOSED) {
      this.#finalize(new ModaicConnectionError("Deployment stream closed."));
      this.#closePromise = Promise.resolve();
      return this.#closePromise;
    }

    this.#closePromise = new Promise<void>((resolve) => {
      const finish = (): void => {
        clearTimeout(fallbackTimer);
        this.#ws.removeEventListener("close", finish);
        this.#finalize(new ModaicConnectionError("Deployment stream closed."));
        resolve();
      };
      const fallbackTimer = setTimeout(finish, 250);
      this.#ws.addEventListener("close", finish);
      try {
        this.#ws.close(code, reason);
      } catch {
        finish();
      }
    });
    return this.#closePromise;
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.close();
  }

  #nextId(): string {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    this.#idCounter += 1;
    return `req-${this.#idCounter}`;
  }

  #emitEvent(event: StreamEvent, claimedByDecide: boolean): void {
    if (claimedByDecide && !this.#iteratorActive) return;
    const waiter = this.#iteratorWaiters.shift();
    if (waiter) {
      waiter.resolve({ value: event, done: false });
      return;
    }
    this.#eventQueue.push(event);
  }

  #handleMessage(raw: Record<string, unknown>): void {
    const type = raw.type;
    if (type === "response" && typeof raw.id === "string" && isObject(raw.response)) {
      const id = raw.id;
      const expanded = this.#pendingQuestions.get(id);
      this.#pendingQuestions.delete(id);
      const pending = this.#pendingDecisions.get(id);
      this.#pendingDecisions.delete(id);

      let hydrated: DecisionResponse;
      try {
        hydrated = hydrateDecisionResponse(
          raw.response as unknown as WireDecisionResponse,
          expanded,
        );
      } catch (error) {
        const err = error instanceof Error
          ? error
          : new ModaicConnectionError("Modaic API returned an unexpected response shape.");
        pending?.reject(err);
        return;
      }

      pending?.resolve(hydrated);
      this.#emitEvent({ type: "response", id, response: hydrated }, pending !== undefined);
      return;
    }

    if (type === "dropped" && typeof raw.id === "string" && typeof raw.superseded_by === "string") {
      const id = raw.id;
      const supersededBy = raw.superseded_by;
      this.#pendingQuestions.delete(id);
      const pending = this.#pendingDecisions.get(id);
      this.#pendingDecisions.delete(id);

      pending?.reject(
        new ModaicError(`Stream request ${id} was dropped (superseded by ${supersededBy}).`),
      );
      this.#emitEvent({ type: "dropped", id, supersededBy }, pending !== undefined);
      return;
    }

    if (type === "error" && isObject(raw.error)) {
      const id = typeof raw.id === "string" ? raw.id : null;
      const errorType = typeof raw.error.type === "string" ? raw.error.type : "stream_error";
      const message = typeof raw.error.message === "string"
        ? raw.error.message
        : "Deployment stream returned an error.";
      const missing = Array.isArray(raw.error.missing)
        ? raw.error.missing.filter((item): item is string => typeof item === "string")
        : undefined;

      if (id !== null) this.#pendingQuestions.delete(id);
      const pending = id !== null ? this.#pendingDecisions.get(id) : undefined;
      if (id !== null) this.#pendingDecisions.delete(id);

      pending?.reject(new ModaicError(`Stream error (${errorType}): ${message}`));
      const event: StreamErrorEvent = {
        type: "error",
        id,
        error: {
          type: errorType,
          message,
          ...(missing === undefined ? {} : { missing }),
        },
      };
      this.#emitEvent(event, pending !== undefined);
      return;
    }

    if (type === "ready") {
      try {
        this.#emitEvent(parseReadyEvent(raw), false);
      } catch {
        // Ignore malformed duplicate ready frames.
      }
    }
  }

  #finalize(error: Error): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#ws.removeEventListener("message", this.#onMessage);
    this.#ws.removeEventListener("close", this.#onClose);
    this.#ws.removeEventListener("error", this.#onError);
    this.#pendingQuestions.clear();
    for (const pending of this.#pendingDecisions.values()) {
      pending.reject(error);
    }
    this.#pendingDecisions.clear();
    while (this.#iteratorWaiters.length > 0) {
      const waiter = this.#iteratorWaiters.shift()!;
      waiter.resolve({ value: undefined, done: true });
    }
  }
}

export class Deployments {
  constructor(private readonly transport: Transport) {}

  options(): Promise<DeploymentOptions> {
    return this.transport.request<DeploymentOptions>("GET", "/deployments/options");
  }

  async create(params: CreateDeploymentParams): Promise<Deployment> {
    const {
      idempotencyKey,
      wait,
      waitTimeoutMs,
      pollIntervalMs,
      ...body
    } = params;
    const response = await this.transport.request<{ deployment: Deployment }>(
      "POST",
      "/deployments",
      {
        body,
        ...(idempotencyKey === undefined ? {} : { headers: { "idempotency-key": idempotencyKey } }),
      },
    );
    const deployment = response.deployment;
    if (wait) {
      return this.wait(deployment.id, {
        ...(waitTimeoutMs === undefined ? {} : { timeoutMs: waitTimeoutMs }),
        ...(pollIntervalMs === undefined ? {} : { pollIntervalMs }),
      });
    }
    return deployment;
  }

  list(params: ListDeploymentsParams = {}): Promise<DeploymentList> {
    return this.transport.request<DeploymentList>("GET", "/deployments", {
      query: {
        workspace: params.workspace,
        status: params.status,
        model: params.model,
        includeDeleted: params.includeDeleted,
        limit: params.limit,
        offset: params.offset,
      },
    });
  }

  get(deploymentId: string): Promise<Deployment> {
    return this.transport.request<Deployment>("GET", `/deployments/${segment(deploymentId)}`);
  }

  update(deploymentId: string, params: UpdateDeploymentParams): Promise<Deployment> {
    return this.transport.request<Deployment>("PATCH", `/deployments/${segment(deploymentId)}`, {
      body: params,
    });
  }

  pause(deploymentId: string): Promise<Deployment> {
    return this.transport.request<Deployment>("POST", `/deployments/${segment(deploymentId)}/pause`);
  }

  resume(deploymentId: string): Promise<Deployment> {
    return this.transport.request<Deployment>("POST", `/deployments/${segment(deploymentId)}/resume`);
  }

  delete(deploymentId: string): Promise<Deployment> {
    return this.transport.request<Deployment>("DELETE", `/deployments/${segment(deploymentId)}`);
  }

  events(deploymentId: string, options: { limit?: number } = {}): Promise<DeploymentEventList> {
    return this.transport.request<DeploymentEventList>(
      "GET",
      `/deployments/${segment(deploymentId)}/events`,
      options.limit === undefined ? {} : { query: { limit: options.limit } },
    );
  }

  async wait(deploymentId: string, options: WaitDeploymentOptions = {}): Promise<Deployment> {
    const targets = new Set<DeploymentStatus>(options.targetStatuses ?? ["ready"]);
    const pollIntervalMs = options.pollIntervalMs ?? 2_000;
    const timeoutMs = options.timeoutMs ?? 600_000;
    const deadline = Date.now() + timeoutMs;

    while (true) {
      const deployment = await this.get(deploymentId);
      if (targets.has(deployment.status)) return deployment;
      if (TERMINAL_FAILURE_STATUSES.has(deployment.status)) {
        const detail = deployment.statusMessage ? `: ${deployment.statusMessage}` : "";
        throw new ModaicError(
          `Deployment ${deploymentId} entered terminal status "${deployment.status}"${detail}`,
        );
      }
      if (Date.now() >= deadline) {
        throw new ModaicTimeoutError(`Timed out waiting for deployment ${deploymentId}.`);
      }
      await sleep(pollIntervalMs);
    }
  }

  async stream(
    deploymentOrId: string | Pick<Deployment, "id" | "directEndpointUrl">,
    options: StreamConnectOptions = {},
  ): Promise<DeploymentStream> {
    let endpointUrl = options.url;
    if (!endpointUrl) {
      const deployment = typeof deploymentOrId === "string"
        ? await this.get(deploymentOrId)
        : deploymentOrId;
      if (!deployment.directEndpointUrl) {
        throw new ModaicError(
          `Deployment ${deployment.id} does not have a directEndpointUrl available for streaming.`,
        );
      }
      endpointUrl = deployment.directEndpointUrl;
    }

    const wsUrl = resolveStreamUrl(endpointUrl);
    return DeploymentStream.connect(wsUrl, this.transport.apiKey, {
      ...options,
      defaultTimeoutMs: this.transport.timeoutMs,
    });
  }
}
