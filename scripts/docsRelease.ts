/**
 * Chooses the ref deploy-docs.yml builds the docs site from: the release
 * branch of the highest published release, such as 3.4.x for v3.4.0, or the
 * release tag until that branch exists. It has no dependencies, so the
 * workflow runs it with plain Node and no install.
 *
 *   GITHUB_REPOSITORY=<owner>/<repo> GITHUB_TOKEN=<token> node scripts/docsRelease.ts
 */
import { appendFileSync } from "node:fs";

import { compareReleaseVersions, isReleaseVersion } from "./releaseImage.ts";

/** The fields of a GitHub release this script reads. */
export type GitHubRelease = {
  tagName: string;
  draft: boolean;
  prerelease: boolean;
};

/** Where the docs build checks out, and the release it describes. */
export type DocsSource = {
  /** The highest release's tag, such as `v3.4.0`. */
  tag: string;
  /** The branch, such as `3.4.x`, or `refs/tags/<tag>` while the branch is missing. */
  ref: string;
  /** Set when the build falls back to the tag. */
  warning: string | null;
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
  const highest = versions.reduce<string | null>(
    (best, version) =>
      best === null || compareReleaseVersions(version, best) > 0
        ? version
        : best,
    null,
  );
  if (highest === null) {
    throw new Error("No published release has a vX.Y.Z tag.");
  }
  return `v${highest}`;
}

/** The release branch of a release tag: `3.4.x` for `v3.4.0`. */
export function releaseBranch(tag: string): string {
  const [major, minor] = tag.slice(1).split(".");
  return `${major}.${minor}.x`;
}

/** Builds from the release branch when it exists, otherwise from the tag. */
export function docsSource(tag: string, branchExists: boolean): DocsSource {
  const branch = releaseBranch(tag);
  if (branchExists) {
    return { tag, ref: branch, warning: null };
  }
  return {
    tag,
    ref: `refs/tags/${tag}`,
    warning: `${tag} has no ${branch} branch yet, so this deploys the docs from the ${tag} tag. Push ${branch} from ${tag} so docs fixes can reach the site.`,
  };
}

/** Reads the releases and the branch, then chooses the docs source. */
export async function findDocsSource(
  repository: string,
  token: string,
): Promise<DocsSource> {
  const tag = highestReleaseTag(await fetchReleases(repository, token));
  return docsSource(
    tag,
    await fetchBranchExists(repository, releaseBranch(tag), token),
  );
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

/** Whether the repository has the branch. */
export async function fetchBranchExists(
  repository: string,
  branch: string,
  token: string,
): Promise<boolean> {
  const url = `${api}/repos/${repository}/branches/${branch}`;
  const response = await request(url, token, [404]);
  return response.status !== 404;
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

function append(file: string | undefined, line: string): void {
  if (file) {
    appendFileSync(file, `${line}\n`);
  }
}

async function main(): Promise<void> {
  const repository = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repository || !token) {
    throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN must be set.");
  }
  const source = await findDocsSource(repository, token);
  if (source.warning) {
    process.stdout.write(`::warning::${source.warning}\n`);
  }
  process.stdout.write(`ref=${source.ref}\n`);
  append(process.env.GITHUB_OUTPUT, `ref=${source.ref}`);
  append(
    process.env.GITHUB_STEP_SUMMARY,
    `Deploying the docs from ${source.ref}, for ${source.tag}.`,
  );
}

if (import.meta.main) {
  await main();
}
