import { describe, expect, it, type Mock, vi } from "vite-plus/test";

import {
  docsSource,
  fetchBranchExists,
  fetchReleases,
  findDocsSource,
  type GitHubRelease,
  highestReleaseTag,
  releaseBranch,
} from "./docsRelease.ts";

function release(
  tagName: string,
  flags: Partial<Omit<GitHubRelease, "tagName">> = {},
): GitHubRelease {
  return { tagName, draft: false, prerelease: false, ...flags };
}

function apiRelease(tagName: string, flags: { draft?: boolean } = {}) {
  return { tag_name: tagName, draft: flags.draft ?? false, prerelease: false };
}

const releasesUrl =
  "https://api.github.com/repos/aws/graph-explorer/releases?per_page=100";
const branchUrl = (branch: string) =>
  `https://api.github.com/repos/aws/graph-explorer/branches/${branch}`;

function stubGitHub(routes: Record<string, () => Response>): Mock {
  const fetchMock = vi.fn((input: string | URL) => {
    const url = String(input);
    const route = routes[url];
    if (!route) {
      throw new Error(`Unexpected request to ${url}`);
    }
    return Promise.resolve(route());
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("highestReleaseTag", () => {
  it("picks the highest version, not the one published last", () => {
    expect(
      highestReleaseTag([
        release("v3.3.2"),
        release("v3.5.0"),
        release("v3.4.2"),
      ]),
    ).toBe("v3.5.0");
  });

  it("compares each part as a number", () => {
    expect(highestReleaseTag([release("v3.10.0"), release("v3.9.1")])).toBe(
      "v3.10.0",
    );
  });

  it("skips drafts and prereleases", () => {
    expect(
      highestReleaseTag([
        release("v3.4.0"),
        release("v3.5.0", { prerelease: true }),
        release("v9.0.0", { draft: true }),
      ]),
    ).toBe("v3.4.0");
  });

  it("skips tags that are not v and a release version", () => {
    expect(
      highestReleaseTag([
        release("v3.4.0"),
        release("v03.9.0"),
        release("v3.9.0-rc.1"),
        release("3.9.0"),
        release("nightly"),
      ]),
    ).toBe("v3.4.0");
  });

  it("throws when no release is left", () => {
    expect(() =>
      highestReleaseTag([
        release("nightly"),
        release("v4.0.0", { draft: true }),
      ]),
    ).toThrow(new Error("No published release has a vX.Y.Z tag."));
  });
});

describe("releaseBranch", () => {
  it("keeps the major and minor version", () => {
    expect(releaseBranch("v3.10.2")).toBe("3.10.x");
  });
});

describe("docsSource", () => {
  it("builds the release branch when it exists", () => {
    expect(docsSource("v3.4.0", true)).toStrictEqual({
      tag: "v3.4.0",
      ref: "3.4.x",
      warning: null,
    });
  });

  it("builds the tag and warns when the branch is missing", () => {
    expect(docsSource("v3.5.0", false)).toStrictEqual({
      tag: "v3.5.0",
      ref: "refs/tags/v3.5.0",
      warning:
        "v3.5.0 has no 3.5.x branch yet, so this deploys the docs from the v3.5.0 tag. Push 3.5.x from v3.5.0 so docs fixes can reach the site.",
    });
  });
});

describe("fetchReleases", () => {
  it("reads every page with the token", async () => {
    const page2 = `${releasesUrl}&page=2`;
    const fetchMock = stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.4.0")], {
          headers: { Link: `<${page2}>; rel="next", <${page2}>; rel="last"` },
        }),
      [page2]: () => Response.json([apiRelease("v3.3.2", { draft: true })]),
    });

    await expect(
      fetchReleases("aws/graph-explorer", "t0ken"),
    ).resolves.toStrictEqual([
      release("v3.4.0"),
      release("v3.3.2", { draft: true }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(releasesUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer t0ken",
        "User-Agent": "graph-explorer-docs-deploy",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  });

  it("throws on a release without a tag name", async () => {
    stubGitHub({
      [releasesUrl]: () => Response.json([{ draft: false, prerelease: false }]),
    });

    await expect(fetchReleases("aws/graph-explorer", "t0ken")).rejects.toThrow(
      new Error(
        "GitHub returned a release without tag_name, draft, and prerelease.",
      ),
    );
  });

  it("throws on an error status", async () => {
    stubGitHub({ [releasesUrl]: () => new Response(null, { status: 500 }) });

    await expect(fetchReleases("aws/graph-explorer", "t0ken")).rejects.toThrow(
      new Error(`GET ${releasesUrl} returned 500.`),
    );
  });
});

describe("fetchBranchExists", () => {
  it("is true for a branch GitHub returns", async () => {
    stubGitHub({
      [branchUrl("3.4.x")]: () => Response.json({ name: "3.4.x" }),
    });

    await expect(
      fetchBranchExists("aws/graph-explorer", "3.4.x", "t0ken"),
    ).resolves.toBe(true);
  });

  it("is false for a 404", async () => {
    stubGitHub({
      [branchUrl("3.5.x")]: () => new Response(null, { status: 404 }),
    });

    await expect(
      fetchBranchExists("aws/graph-explorer", "3.5.x", "t0ken"),
    ).resolves.toBe(false);
  });

  it("throws on any other error status", async () => {
    stubGitHub({
      [branchUrl("3.5.x")]: () => new Response(null, { status: 403 }),
    });

    await expect(
      fetchBranchExists("aws/graph-explorer", "3.5.x", "t0ken"),
    ).rejects.toThrow(new Error(`GET ${branchUrl("3.5.x")} returned 403.`));
  });
});

describe("findDocsSource", () => {
  it("checks the branch of the highest release", async () => {
    stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.5.0"), apiRelease("v3.4.2")]),
      [branchUrl("3.5.x")]: () => Response.json({ name: "3.5.x" }),
    });

    await expect(
      findDocsSource("aws/graph-explorer", "t0ken"),
    ).resolves.toStrictEqual({ tag: "v3.5.0", ref: "3.5.x", warning: null });
  });

  it("falls back to the tag when the branch is missing", async () => {
    stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.5.0"), apiRelease("v3.4.2")]),
      [branchUrl("3.5.x")]: () => new Response(null, { status: 404 }),
    });

    await expect(
      findDocsSource("aws/graph-explorer", "t0ken"),
    ).resolves.toStrictEqual({
      tag: "v3.5.0",
      ref: "refs/tags/v3.5.0",
      warning:
        "v3.5.0 has no 3.5.x branch yet, so this deploys the docs from the v3.5.0 tag. Push 3.5.x from v3.5.0 so docs fixes can reach the site.",
    });
  });
});
