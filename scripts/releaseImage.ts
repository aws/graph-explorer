/**
 * Decides which tags a release run of build_docker.yml pushes, checks them
 * afterwards, and checks the newest release's tags for image-audit.yml. It has no
 * dependencies, so the workflow runs it with plain Node and no install.
 *
 *   IMAGE=<registry>/<repository> node scripts/releaseImage.ts plan
 *   IMAGE=<registry>/<repository> node scripts/releaseImage.ts verify <tag>...
 *   IMAGE=<registry>/<repository> node scripts/releaseImage.ts verify-latest
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * An image reference without a tag, such as
 * `public.ecr.aws/neptune/graph-explorer`, split into the registry's base URL
 * and the repository path.
 */
export function parseImage(image: string): {
  registry: string;
  repository: string;
} {
  const slash = image.indexOf("/");
  if (slash <= 0 || slash === image.length - 1 || image.includes(":")) {
    throw new Error(
      `IMAGE must be <registry>/<repository> with no tag, but it is "${image}".`,
    );
  }
  return {
    registry: `https://${image.slice(0, slash)}`,
    repository: image.slice(slash + 1),
  };
}

/** What a release run of build_docker.yml pushes and checks. */
type ReleasePlan = {
  /** The tags to push, in push order. */
  push: string[];
  /** Every tag of the release, which must all point to one image once the run has pushed. */
  verify: string[];
  /** The image an earlier run published for this version, which this run retags instead of building, or `null` to build. */
  publishedDigest: string | null;
};

/** Whether `version` is a release version: `X.Y.Z`, with no leading zeros. */
export function isReleaseVersion(version: string): boolean {
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version);
}

/** Orders two release versions by number, the order `latest` follows. */
export function compareReleaseVersions(a: string, b: string): number {
  return compareSortKeys(notebookSortKey(a), notebookSortKey(b));
}

function versionTags(version: string): string[] {
  return [`sagemaker-${version}`, version];
}

function releaseTags(version: string): string[] {
  return [...versionTags(version), "latest", "sagemaker-latest"];
}

/**
 * Checks a release's inputs and returns what the run pushes and checks.
 * `digests` is `fetchDigests` for the version's tags, `latest`, and
 * `sagemaker-latest`, where `null` means the tag is not published. Throws when
 * the run must not publish.
 */
export function planRelease({
  ref,
  version,
  publishedTags,
  digests,
}: {
  ref: string;
  version: string;
  publishedTags: readonly string[];
  digests: ReadonlyMap<string, string | null>;
}): ReleasePlan {
  if (!isReleaseVersion(version)) {
    throw new Error(`The package.json version "${version}" is not X.Y.Z.`);
  }
  if (ref !== `refs/tags/v${version}`) {
    throw new Error(
      `Release runs must start from the tag v${version}, but this run is on ${ref}.`,
    );
  }

  const tags = versionTags(version);
  const key = notebookSortKey(version);
  const isNewest = publishedTags.every(
    tag => tag === version || compareSortKeys(key, notebookSortKey(tag)) > 0,
  );
  const verify = isNewest ? releaseTags(version) : tags;
  for (const tag of releaseTags(version)) {
    if (!digests.has(tag)) {
      throw new Error(`The registry digests leave out ${tag}.`);
    }
  }
  const versionDigests = new Map<string, string>();
  for (const tag of tags) {
    const digest = digests.get(tag);
    if (digest != null) {
      versionDigests.set(tag, digest);
    } else if (publishedTags.includes(tag)) {
      throw new Error(
        `The registry lists ${tag} but returned no image for it. Run again once the registry agrees.`,
      );
    }
  }
  if (versionDigests.size === 0) {
    return { push: verify, verify, publishedDigest: null };
  }
  const publishedDigest = checkOneDigest(versionDigests);
  const push = verify.filter(tag => digests.get(tag) !== publishedDigest);
  if (push.length === 0) {
    throw new Error(
      `${tags.join(" and ")} already point to ${publishedDigest}, and there is nothing left to push.`,
    );
  }
  return { push, verify, publishedDigest };
}

/** Reads the registry's tags and the release's digests, then plans the release. */
export async function planFromRegistry({
  image,
  ref,
  version,
}: {
  image: string;
  ref: string;
  version: string;
}): Promise<ReleasePlan> {
  return planRelease({
    ref,
    version,
    publishedTags: await fetchPublishedTags(image),
    digests: await fetchDigests(image, releaseTags(version)),
  });
}

/**
 * The tag a SageMaker notebook would pick as the newest release, by the
 * notebook lifecycle script's sort. Throws when there are no tags.
 */
export function newestTag(tags: readonly string[]): string {
  let newest: { tag: string; key: number[] } | undefined;
  for (const tag of tags) {
    const key = notebookSortKey(tag);
    if (!newest || compareSortKeys(key, newest.key) > 0) {
      newest = { tag, key };
    }
  }
  if (!newest) {
    throw new Error("No published tags.");
  }
  return newest.tag;
}

// SageMaker notebooks pull `sagemaker-<highest numeric tag>`, ranked by the
// jq in Neptune's lifecycle script, so `latest` must follow that same order:
// sort_by(split(".") | try map(tonumber) catch [0,0,0])
function notebookSortKey(tag: string): number[] {
  const parts = tag.split(".");
  return parts.every(part => /^\d+$/.test(part))
    ? parts.map(Number)
    : [0, 0, 0];
}

function compareSortKeys(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return a.length - b.length;
}

/**
 * Returns the one digest every tag points to. Throws when a tag is missing
 * (`null`) or the tags point to different images.
 */
export function checkOneDigest(
  digests: ReadonlyMap<string, string | null>,
): string {
  const found = new Set<string>();
  for (const [tag, digest] of digests) {
    if (digest === null) {
      throw new Error(`${tag} is not in the registry.`);
    }
    found.add(digest);
  }
  const [digest, ...others] = found;
  if (digest === undefined) {
    throw new Error("No tags to check.");
  }
  if (others.length > 0) {
    const list = [...digests].map(([tag, d]) => `${tag} ${d}`).join(", ");
    throw new Error(`These tags point to more than one image: ${list}.`);
  }
  return digest;
}

/** Every tag in the public repository, read anonymously. */
export async function fetchPublishedTags(image: string): Promise<string[]> {
  const { registry, repository } = parseImage(image);
  const headers = await anonymousAuth(registry);
  const tags: string[] = [];
  let url: string | null = `${registry}/v2/${repository}/tags/list?n=1000`;
  while (url) {
    const response = await request(url, { headers });
    const body: unknown = await response.json();
    tags.push(...parseTagList(body));
    url = nextPage(response.headers.get("Link"), registry);
  }
  return tags;
}

/**
 * The digest each tag points to, or `null` for a tag that doesn't exist. Asks
 * one tag at a time, since the registry throttles bursts of anonymous reads.
 */
export async function fetchDigests(
  image: string,
  tags: readonly string[],
): Promise<Map<string, string | null>> {
  const { registry, repository } = parseImage(image);
  const headers = {
    ...(await anonymousAuth(registry)),
    Accept: [
      "application/vnd.oci.image.index.v1+json",
      "application/vnd.oci.image.manifest.v1+json",
      "application/vnd.docker.distribution.manifest.list.v2+json",
      "application/vnd.docker.distribution.manifest.v2+json",
    ].join(", "),
  };
  const digests = new Map<string, string | null>();
  for (const tag of tags) {
    const url = `${registry}/v2/${repository}/manifests/${tag}`;
    const response = await request(url, { method: "HEAD", headers }, [404]);
    if (response.status === 404) {
      digests.set(tag, null);
      continue;
    }
    const digest = response.headers.get("Docker-Content-Digest");
    if (!digest) {
      throw new Error(`HEAD ${url} returned no digest.`);
    }
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) {
      throw new Error(
        `HEAD ${url} returned the digest "${digest}", which is not sha256 and 64 hex digits.`,
      );
    }
    digests.set(tag, digest);
  }
  return digests;
}

async function anonymousAuth(
  registry: string,
): Promise<{ Authorization: string }> {
  const response = await request(`${registry}/token/`, {});
  const token = stringField(
    await response.json(),
    "token",
    "The registry returned no anonymous token.",
  );
  return { Authorization: `Bearer ${token}` };
}

const throttleRetryDelaysMs = [1000, 2000, 4000, 8000];

/** Fetches `url`, waiting out throttling, and throws on an unexpected status. */
async function request(
  url: string,
  init: RequestInit,
  allowedStatuses: readonly number[] = [],
): Promise<Response> {
  let response = await fetch(url, init);
  for (const delayMs of throttleRetryDelaysMs) {
    if (response.status !== 429) {
      break;
    }
    await new Promise(resolve => setTimeout(resolve, delayMs));
    response = await fetch(url, init);
  }
  if (!response.ok && !allowedStatuses.includes(response.status)) {
    throw new Error(
      `${init.method ?? "GET"} ${url} returned ${response.status}.`,
    );
  }
  return response;
}

function parseTagList(body: unknown): string[] {
  if (
    typeof body === "object" &&
    body !== null &&
    "tags" in body &&
    Array.isArray(body.tags) &&
    body.tags.every(tag => typeof tag === "string")
  ) {
    return body.tags;
  }
  throw new Error("The registry returned a tag list without a list of tags.");
}

function nextPage(link: string | null, registry: string): string | null {
  const match = link?.match(/<([^>]+)>;\s*rel="next"/);
  return match ? new URL(match[1], registry).href : null;
}

function readPackageVersion(): string {
  const path = join(import.meta.dirname, "..", "package.json");
  return stringField(
    JSON.parse(readFileSync(path, "utf8")),
    "version",
    "package.json has no version.",
  );
}

/** The string at `body[key]`, or throws `message` when there isn't one. */
function stringField(body: unknown, key: string, message: string): string {
  const value: unknown =
    typeof body === "object" && body !== null
      ? Reflect.get(body, key)
      : undefined;
  if (typeof value === "string") {
    return value;
  }
  throw new Error(message);
}

/** The step outputs build_docker.yml reads from `plan`. */
export function planOutputs(plan: ReleasePlan): {
  tags: string;
  verify_tags: string;
  published_digest: string;
} {
  return {
    tags: plan.push.join(" "),
    verify_tags: plan.verify.join(" "),
    published_digest: plan.publishedDigest ?? "",
  };
}

function writeOutput(name: string, value: string): void {
  process.stdout.write(`${name}=${value}\n`);
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    appendFileSync(file, `${name}=${value}\n`);
  }
}

async function main([command, ...args]: string[]): Promise<void> {
  const image = process.env.IMAGE;
  if (!image) {
    throw new Error("IMAGE is not set.");
  }
  if (command === "plan") {
    const ref = process.env.GITHUB_REF;
    if (!ref) {
      throw new Error("GITHUB_REF is not set.");
    }
    const plan = await planFromRegistry({
      image,
      ref,
      version: readPackageVersion(),
    });
    for (const [name, value] of Object.entries(planOutputs(plan))) {
      writeOutput(name, value);
    }
    return;
  }
  if (command === "verify" && args.length > 0) {
    await verifyOneImage(image, args);
    return;
  }
  if (command === "verify-latest" && args.length === 0) {
    const version = newestTag(await fetchPublishedTags(image));
    await verifyOneImage(image, ["latest", version, `sagemaker-${version}`]);
    return;
  }
  throw new Error(
    "Usage: releaseImage.ts plan | verify <tag>... | verify-latest",
  );
}

// For a short while after a push, ECR Public can still return a moved tag's
// old image, or nothing for a new tag, so the check reads again for up to two
// minutes before it fails.
const settleRetryDelaysMs = Array<number>(12).fill(10_000);

/**
 * Checks that every tag points to one image, and returns its digest. Reads
 * the registry again while the tags disagree or one is missing.
 */
export async function verifyOneImage(
  image: string,
  tags: readonly string[],
): Promise<string> {
  let digests = await fetchDigests(image, tags);
  for (const delayMs of settleRetryDelaysMs) {
    const found = new Set(digests.values());
    if (found.size === 1 && !found.has(null)) {
      break;
    }
    process.stderr.write(
      `The tags don't point to one image yet. Reading them again in ${delayMs / 1000} seconds.\n`,
    );
    await new Promise(resolve => setTimeout(resolve, delayMs));
    digests = await fetchDigests(image, tags);
  }
  const digest = checkOneDigest(digests);
  process.stdout.write(`${tags.join(", ")} all point to ${digest}\n`);
  return digest;
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
