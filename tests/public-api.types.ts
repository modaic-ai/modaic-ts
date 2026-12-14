// Compiled by typecheck, never executed. These errors must remain type errors.
import type { AudioAsset, CreatedModel, DecisionRecord, ExampleDecision, ImageAsset, InlineAsset, Model, Modaic, VideoAsset } from "../src/index.js";

export async function publicContract(client: Modaic, created: CreatedModel, fetched: Model) {
  const workspace: string = created.workspace;
  const slug: string = fetched.workspace.slug;
  await created.predictions.create({ state: {}, capture: false });
  await created.predictions.create({ state: { image: { type: "image_url", image_url: { url: "https://example.test/photo.jpg" } } }, reasoningEffort: "low" });
  const imageAsset: ImageAsset = { type: "image", format: "png", dataBase64: "aGVsbG8=" };
  const audioAsset: AudioAsset = { type: "audio", format: "mp3", dataBase64: "SUQzAw==" };
  const videoAsset: VideoAsset = { type: "video", format: "mp4", dataBase64: "AAAAIGZ0eXA=" };
  const mediaAssets: Record<string, InlineAsset> = { img: imageAsset, clip: audioAsset, vid: videoAsset };
  await client.predictions.create({
    model: "cloudflare/clef-omni",
    state: { img: "img", clip: "clip", vid: "vid" },
    assets: mediaAssets,
    questions: { ok: { type: "noul", instructions: "Does clip match vid?" } },
  });
  // @ts-expect-error Audio assets only allow wav or mp3 formats.
  const badAudio: AudioAsset = { type: "audio", format: "mp4", dataBase64: "AAAA" };
  // @ts-expect-error Video assets only allow mp4 or webm formats.
  const badVideo: VideoAsset = { type: "video", format: "wav", dataBase64: "AAAA" };
  void [badAudio, badVideo];
  await fetched.examples.annotate("example", { groundTruth: { refund: false } });
  await created.jobs.batchDecisions.create({ scope: "all", idempotencyKey: "key" });
  await fetched.jobs.instructionOptimizations.create({ trainingFile: "train", branch: "main", sourceCommitSha: "sha", maxMetricCalls: 10, idempotencyKey: "key" });
  await fetched.jobs.instructionOptimizations.create({ trainingFile: "train", branch: "main", sourceCommitSha: "sha", idempotencyKey: "key" });
  // @ts-expect-error Fine-tuning derives the maximum sequence length from the dataset.
  await client.fineTunes.create({ model: "mo-2.1", trainingFile: "dataset", maxSeqLength: 4096 });
  // @ts-expect-error A bound model supplies its own model path.
  created.predictions.create({ state: {}, model: "other/model" });
  // @ts-expect-error Batch selection is required.
  created.jobs.batchDecisions.create({ idempotencyKey: "key" });
  // @ts-expect-error Batch modes cannot be combined.
  created.jobs.batchDecisions.create({ scope: "all", exampleIds: ["example"], idempotencyKey: "key" });
  // @ts-expect-error Job-ID actions remain top-level.
  created.jobs.instructionOptimizations.wait("job");
  // @ts-expect-error The legacy owner field is not accepted.
  client.models.create({ owner: "acme", slug: "support" });
  // @ts-expect-error The systemone HTTP endpoint is exposed as decisions.create.
  client.systemone.create({ state: {} });
  return { workspace, slug };
}

export function storedDecisionContract(latest: ExampleDecision, history: DecisionRecord) {
  const version: number = latest.version;
  const exampleId: string = history.exampleId;
  const error: string | null = history.error;
  // @ts-expect-error Nested decisions have no exampleId.
  const invalidId: string = latest.exampleId;
  // @ts-expect-error Nested decisions have no jobId.
  const invalidJob: string = latest.jobId;
  // @ts-expect-error Nested decisions have no error.
  const invalidError: string = latest.error;
  return { version, exampleId, error, invalidId, invalidJob, invalidError };
}
