import { describe, expect, it, type Mock, vi } from "vite-plus/test";

import {
  fetchBranchHead,
  fetchContainsTag,
  fetchReleases,
  findDocsPlan,
  type GitHubRelease,
  highestReleaseTag,
  planDocsDeploy,
  planOutputs,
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
const compareUrl = (tag: string, sha: string) =>
  `https://api.github.com/repos/aws/graph-explorer/compare/${tag}...${sha}`;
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

describe("planDocsDeploy", () => {
  it("deploys from a run on the head of the highest release's branch", () => {
    expect(
      planDocsDeploy("v3.4.0", "abc123", "refs/heads/3.4.x", "abc123", true),
    ).toStrictEqual({
      action: "deploy",
      message: "Deploying the docs from 3.4.x at abc123, for v3.4.0.",
    });
  });

  it("stops a run on an older commit of the branch", () => {
    expect(
      planDocsDeploy("v3.4.0", "def456", "refs/heads/3.4.x", "abc123", false),
    ).toStrictEqual({
      action: "stale",
      message:
        "3.4.x has moved past abc123, so the run on its head commit deploys the docs.",
    });
  });

  it("waits on the branch head when it doesn't contain the release tag", () => {
    expect(
      planDocsDeploy("v3.5.1", "abc123", "refs/heads/3.5.x", "abc123", false),
    ).toStrictEqual({
      action: "wait",
      message:
        "3.5.x at abc123 doesn't contain v3.5.1, so the site keeps its current docs. Tag each release on a 3.5.x commit. To recover, publish a patch release tagged on 3.5.x.",
    });
  });

  it.each(["refs/heads/main", "refs/heads/3.3.x", "refs/tags/v3.4.0"])(
    "skips a run on %s",
    ref => {
      expect(
        planDocsDeploy("v3.4.0", "abc123", ref, "fff000", false),
      ).toStrictEqual({
        action: "skip",
        message:
          "v3.4.0 is the highest release, so only a run on 3.4.x deploys the docs.",
      });
    },
  );

  it.each(["refs/tags/v3.5.0", "refs/heads/3.5.x"])(
    "waits and warns on %s while the branch is missing",
    ref => {
      expect(
        planDocsDeploy("v3.5.0", null, ref, "abc123", false),
      ).toStrictEqual({
        action: "wait",
        message:
          "v3.5.0 has no 3.5.x branch yet, so the site keeps its current docs. Push 3.5.x from v3.5.0 to deploy them.",
      });
    },
  );
});

describe("planOutputs", () => {
  it("writes the action the workflow reads", () => {
    expect(planOutputs({ action: "skip", message: "unused" })).toStrictEqual([
      "action=skip",
    ]);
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

describe("fetchBranchHead", () => {
  it("returns the head commit of a branch GitHub returns", async () => {
    stubGitHub({
      [branchUrl("3.4.x")]: () =>
        Response.json({ name: "3.4.x", commit: { sha: "abc123" } }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.4.x", "t0ken"),
    ).resolves.toBe("abc123");
  });

  it("is null for a branch GitHub redirects to a new name", async () => {
    stubGitHub({
      [branchUrl("3.4.x")]: () =>
        Response.json({ name: "3.4.x-old", commit: { sha: "abc123" } }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.4.x", "t0ken"),
    ).resolves.toBeNull();
  });

  it("is null for a 404", async () => {
    stubGitHub({
      [branchUrl("3.5.x")]: () => new Response(null, { status: 404 }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.5.x", "t0ken"),
    ).resolves.toBeNull();
  });

  it("throws on a branch without a name", async () => {
    stubGitHub({
      [branchUrl("3.4.x")]: () => Response.json({ commit: { sha: "abc123" } }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.4.x", "t0ken"),
    ).rejects.toThrow(
      new Error("GitHub returned branch 3.4.x without name and commit.sha."),
    );
  });

  it("throws on a branch without a commit", async () => {
    stubGitHub({
      [branchUrl("3.4.x")]: () => Response.json({ name: "3.4.x" }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.4.x", "t0ken"),
    ).rejects.toThrow(
      new Error("GitHub returned branch 3.4.x without name and commit.sha."),
    );
  });

  it("throws on any other error status", async () => {
    stubGitHub({
      [branchUrl("3.5.x")]: () => new Response(null, { status: 403 }),
    });

    await expect(
      fetchBranchHead("aws/graph-explorer", "3.5.x", "t0ken"),
    ).rejects.toThrow(new Error(`GET ${branchUrl("3.5.x")} returned 403.`));
  });
});

describe("fetchContainsTag", () => {
  it.each([
    ["ahead", true],
    ["identical", true],
    ["behind", false],
    ["diverged", false],
  ])("treats a %s comparison as %s", async (status, expected) => {
    stubGitHub({
      [compareUrl("v3.4.0", "abc123")]: () => Response.json({ status }),
    });

    await expect(
      fetchContainsTag("aws/graph-explorer", "v3.4.0", "abc123", "t0ken"),
    ).resolves.toBe(expected);
  });

  it("throws on a comparison without a status", async () => {
    stubGitHub({ [compareUrl("v3.4.0", "abc123")]: () => Response.json({}) });

    await expect(
      fetchContainsTag("aws/graph-explorer", "v3.4.0", "abc123", "t0ken"),
    ).rejects.toThrow(
      new Error("GitHub returned a comparison of v3.4.0 without status."),
    );
  });
});

describe("findDocsPlan", () => {
  it("deploys from the branch of the highest release", async () => {
    stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.5.0"), apiRelease("v3.4.2")]),
      [branchUrl("3.5.x")]: () =>
        Response.json({ name: "3.5.x", commit: { sha: "abc123" } }),
      [compareUrl("v3.5.0", "abc123")]: () =>
        Response.json({ status: "ahead" }),
    });

    await expect(
      findDocsPlan("aws/graph-explorer", "t0ken", "refs/heads/3.5.x", "abc123"),
    ).resolves.toStrictEqual({
      action: "deploy",
      message: "Deploying the docs from 3.5.x at abc123, for v3.5.0.",
    });
  });

  it("waits on a push to the branch when the release tag isn't in it", async () => {
    stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.5.1"), apiRelease("v3.5.0")]),
      [branchUrl("3.5.x")]: () =>
        Response.json({ name: "3.5.x", commit: { sha: "abc123" } }),
      [compareUrl("v3.5.1", "abc123")]: () =>
        Response.json({ status: "diverged" }),
    });

    await expect(
      findDocsPlan("aws/graph-explorer", "t0ken", "refs/heads/3.5.x", "abc123"),
    ).resolves.toStrictEqual({
      action: "wait",
      message:
        "3.5.x at abc123 doesn't contain v3.5.1, so the site keeps its current docs. Tag each release on a 3.5.x commit. To recover, publish a patch release tagged on 3.5.x.",
    });
  });

  it("waits on a release whose branch is missing", async () => {
    stubGitHub({
      [releasesUrl]: () =>
        Response.json([apiRelease("v3.5.0"), apiRelease("v3.4.2")]),
      [branchUrl("3.5.x")]: () => new Response(null, { status: 404 }),
    });

    await expect(
      findDocsPlan("aws/graph-explorer", "t0ken", "refs/heads/3.4.x", "abc123"),
    ).resolves.toStrictEqual({
      action: "wait",
      message:
        "v3.5.0 has no 3.5.x branch yet, so the site keeps its current docs. Push 3.5.x from v3.5.0 to deploy them.",
    });
  });
});
