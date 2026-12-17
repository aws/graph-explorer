/**
 * Plans a deploy-docs.yml run. The site deploys from the release branch of
 * the highest published release, such as 3.4.x for v3.4.0, and only from a
 * run on that branch's head commit. It has no dependencies, so the workflow
 * runs it with plain Node and no install.
 *
 *   GITHUB_REPOSITORY=<owner>/<repo> GITHUB_TOKEN=<token> GITHUB_REF=<ref> GITHUB_SHA=<sha> node scripts/docsRelease.ts
 */
import { appendFileSync } from "node:fs";

import { isReleaseVersion, newestTag } from "./releaseImage.ts";

/** The fields of a GitHub release this script reads. */
export type GitHubRelease = {
  tagName: string;
  draft: boolean;
  prerelease: boolean;
};

/**
 * What a deploy-docs.yml run does. Only a run on the head commit of the
 * highest release's branch deploys, so every build is of its own run's
 * commit. A run on another ref skips, a run on an older commit of that
 * branch stops, and every run waits while the branch is missing or its head
 * doesn't contain the release tag.
 */
export type DocsPlan = {
  action: "deploy" | "skip" | "stale" | "wait";
  message: string;
};

/**
 * The tag of the highest published release, compared by version number, so a
 * patch for an older minor published after a newer one never wins. Skips
 * drafts, prereleases, and tags other than `v` and a release version. Throws
 * when none is left.
 */
export function highestReleaseTag(releases: readonly GitHubRelease[]): string {
  const versions = releases
    .filter(release => !release.draft && !release.prerelease)
    .map(release => release.tagName)
    .filter(tag => tag.startsWith("v") && isReleaseVersion(tag.slice(1)))
    .map(tag => tag.slice(1));
  if (versions.length === 0) {
    throw new Error("No published release has a vX.Y.Z tag.");
  }
  return `v${newestTag(versions)}`;
}

/** The release branch of a release tag: `3.4.x` for `v3.4.0`. */
export function releaseBranch(tag: string): string {
  const [major, minor] = tag.slice(1).split(".");
  return `${major}.${minor}.x`;
}

/**
 * Plans a run on `ref` and `sha`, the run's `GITHUB_REF` and `GITHUB_SHA`,
 * given the highest release's `tag`, the head commit of its branch, or
 * `null` when the branch is missing, and whether `sha` contains `tag`.
 */
export function planDocsDeploy(
  tag: string,
  branchHead: string | null,
  ref: string,
  sha: string,
  containsTag: boolean,
): DocsPlan {
  const branch = releaseBranch(tag);
  if (branchHead === null) {
    return {
      action: "wait",
      message: `${tag} has no ${branch} branch yet, so the site keeps its current docs. Push ${branch} from ${tag} to deploy them.`,
    };
  }
  if (ref !== `refs/heads/${branch}`) {
    return {
      action: "skip",
      message: `${tag} is the highest release, so only a run on ${branch} deploys the docs.`,
    };
  }
  if (sha !== branchHead) {
    return {
      action: "stale",
      message: `${branch} has moved past ${sha}, so the run on its head commit deploys the docs.`,
    };
  }
  if (!containsTag) {
    return {
      action: "wait",
      message: `${branch} at ${sha} doesn't contain ${tag}, so the site keeps its current docs. Tag each release on a ${branch} commit. To recover, publish a patch release tagged on ${branch}.`,
    };
  }
  return {
    action: "deploy",
    message: `Deploying the docs from ${branch} at ${sha}, for ${tag}.`,
  };
}

/** Reads the releases and the branch, then plans the run on `ref` and `sha`. */
export async function findDocsPlan(
  repository: string,
  token: string,
  ref: string,
  sha: string,
): Promise<DocsPlan> {
  const tag = highestReleaseTag(await fetchReleases(repository, token));
  const branch = releaseBranch(tag);
  const branchHead = await fetchBranchHead(repository, branch, token);
  const onHead = ref === `refs/heads/${branch}` && sha === branchHead;
  const containsTag = onHead
    ? await fetchContainsTag(repository, tag, sha, token)
    : false;
  return planDocsDeploy(tag, branchHead, ref, sha, containsTag);
}

const api = "https://api.github.com";

/** Every release of the repository, drafts included, across all pages. */
export async function fetchReleases(
  repository: string,
  token: string,
): Promise<GitHubRelease[]> {
  const releases: GitHubRelease[] = [];
  let url: string | null = `${api}/repos/${repository}/releases?per_page=100`;
  while (url) {
    const response = await request(url, token);
    releases.push(...parseReleases(await response.json()));
    url = nextPage(response.headers.get("Link"));
  }
  return releases;
}

/**
 * The head commit of the branch, or `null` when the repository lacks it.
 * GitHub redirects a renamed branch to its new name, which counts as missing.
 */
export async function fetchBranchHead(
  repository: string,
  branch: string,
  token: string,
): Promise<string | null> {
  const url = `${api}/repos/${repository}/branches/${branch}`;
  const response = await request(url, token, [404]);
  if (response.status === 404) {
    return null;
  }
  const body: unknown = await response.json();
  const name = field(body, "name");
  const sha = field(field(body, "commit"), "sha");
  if (typeof name !== "string" || typeof sha !== "string") {
    throw new Error(
      `GitHub returned branch ${branch} without name and commit.sha.`,
    );
  }
  return name === branch ? sha : null;
}

/** Whether the commit `sha` has the commit of `tag` in its history. */
export async function fetchContainsTag(
  repository: string,
  tag: string,
  sha: string,
  token: string,
): Promise<boolean> {
  const url = `${api}/repos/${repository}/compare/${tag}...${sha}`;
  const status = field(await (await request(url, token)).json(), "status");
  if (typeof status !== "string") {
    throw new Error(`GitHub returned a comparison of ${tag} without status.`);
  }
  return status === "ahead" || status === "identical";
}

async function request(
  url: string,
  token: string,
  allowedStatuses: readonly number[] = [],
): Promise<Response> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "graph-explorer-docs-deploy",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!response.ok && !allowedStatuses.includes(response.status)) {
    throw new Error(`GET ${url} returned ${response.status}.`);
  }
  return response;
}

function parseReleases(body: unknown): GitHubRelease[] {
  if (!Array.isArray(body)) {
    throw new Error("GitHub returned a release list that is not a list.");
  }
  return body.map((release: unknown) => {
    const tagName = field(release, "tag_name");
    const draft = field(release, "draft");
    const prerelease = field(release, "prerelease");
    if (
      typeof tagName !== "string" ||
      typeof draft !== "boolean" ||
      typeof prerelease !== "boolean"
    ) {
      throw new Error(
        "GitHub returned a release without tag_name, draft, and prerelease.",
      );
    }
    return { tagName, draft, prerelease };
  });
}

function field(body: unknown, key: string): unknown {
  return typeof body === "object" && body !== null
    ? Reflect.get(body, key)
    : undefined;
}

function nextPage(link: string | null): string | null {
  return link?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
}

/** The step output the workflow's `if:` conditions read. */
export function planOutputs(plan: DocsPlan): string[] {
  return [`action=${plan.action}`];
}

function append(file: string | undefined, line: string): void {
  if (file) {
    appendFileSync(file, `${line}\n`);
  }
}

async function main(): Promise<void> {
  const repository = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  const ref = process.env.GITHUB_REF;
  const sha = process.env.GITHUB_SHA;
  if (!repository || !token || !ref || !sha) {
    throw new Error(
      "GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_REF, and GITHUB_SHA must be set.",
    );
  }
  const plan = await findDocsPlan(repository, token, ref, sha);
  const level = plan.action === "wait" ? "warning" : "notice";
  process.stdout.write(`::${level}::${plan.message}\n`);
  for (const line of planOutputs(plan)) {
    process.stdout.write(`${line}\n`);
    append(process.env.GITHUB_OUTPUT, line);
  }
  append(process.env.GITHUB_STEP_SUMMARY, plan.message);
}

if (import.meta.main) {
  await main();
}
