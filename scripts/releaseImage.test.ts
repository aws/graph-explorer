import { afterEach, describe, expect, it, type Mock, vi } from "vite-plus/test";

import {
  checkOneDigest,
  fetchDigests,
  fetchPublishedTags,
  newestTag,
  parseImage,
  planFromRegistry,
  planOutputs,
  planRelease,
  verifyOneImage,
} from "./releaseImage.ts";

const image = "public.ecr.aws/neptune/graph-explorer";
const digestA = `sha256:${"a".repeat(64)}`;
const digestB = `sha256:${"b".repeat(64)}`;

const publishedTags = [
  "latest",
  "sagemaker-latest",
  "latest-SNAPSHOT",
  "sagemaker-latest-SNAPSHOT",
  "3.3.0",
  "sagemaker-3.3.0",
  "3.3.2",
  "sagemaker-3.3.2",
  "1.10.0",
  "2.0.0",
];

/** The registry's digest for each of a release's tags, `null` where a tag is not published. */
function registryDigests(
  version: string,
  published: Partial<Record<string, string>> = {},
): Map<string, string | null> {
  return new Map(
    [`sagemaker-${version}`, version, "latest", "sagemaker-latest"].map(tag => [
      tag,
      published[tag] ?? null,
    ]),
  );
}

describe("planRelease", () => {
  it("resumes from the published image when only the sagemaker tag was pushed", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "sagemaker-3.4.0"],
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["3.4.0", "latest", "sagemaker-latest"],
      verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      publishedDigest: digestA,
    });
  });

  it("pushes the sagemaker tag first and moves latest for the newest version", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags,
        digests: registryDigests("3.4.0", {
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      publishedDigest: null,
    });
  });

  it("leaves latest alone for a version older than one already published", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.3.3",
        version: "3.3.3",
        publishedTags: [...publishedTags, "3.4.0", "sagemaker-3.4.0"],
        digests: registryDigests("3.3.3", {
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["sagemaker-3.3.3", "3.3.3"],
      verify: ["sagemaker-3.3.3", "3.3.3"],
      publishedDigest: null,
    });
  });

  it("moves latest when both version tags were pushed but latest was not", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "3.4.0", "sagemaker-3.4.0"],
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          "3.4.0": digestA,
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["latest", "sagemaker-latest"],
      verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      publishedDigest: digestA,
    });
  });

  it("pushes only sagemaker-latest when latest already points to the published image", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "3.4.0", "sagemaker-3.4.0"],
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          "3.4.0": digestA,
          latest: digestA,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["sagemaker-latest"],
      verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      publishedDigest: digestA,
    });
  });

  it("resumes an older version without moving latest", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.3.3",
        version: "3.3.3",
        publishedTags: [...publishedTags, "3.4.0", "sagemaker-3.4.0", "3.3.3"],
        digests: registryDigests("3.3.3", {
          "3.3.3": digestA,
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toStrictEqual({
      push: ["sagemaker-3.3.3"],
      verify: ["sagemaker-3.3.3", "3.3.3"],
      publishedDigest: digestA,
    });
  });

  it("compares versions numerically, not as text", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.10.0",
        version: "3.10.0",
        publishedTags: ["3.9.0", "3.3.2"],
        digests: registryDigests("3.10.0"),
      }).push,
    ).toContain("latest");
    expect(
      planRelease({
        ref: "refs/tags/v3.9.1",
        version: "3.9.1",
        publishedTags: ["3.10.0"],
        digests: registryDigests("3.9.1"),
      }).push,
    ).not.toContain("latest");
  });

  it("ranks non-numeric tags lowest, as the notebook script does", () => {
    expect(
      planRelease({
        ref: "refs/tags/v0.0.1",
        version: "0.0.1",
        publishedTags: [
          "latest",
          "sagemaker-9.9.9",
          "9.9.9-rc1",
          "v9.9.9",
          "latest-SNAPSHOT",
        ],
        digests: registryDigests("0.0.1", { latest: digestB }),
      }).push,
    ).toContain("latest");
  });

  it("ranks a shorter numeric tag below its longer form", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: ["3.4"],
        digests: registryDigests("3.4.0"),
      }).push,
    ).toContain("latest");
  });

  it("leaves latest alone when a published tag has more numeric parts", () => {
    expect(
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: ["3.4.0.1"],
        digests: registryDigests("3.4.0"),
      }).push,
    ).not.toContain("latest");
  });

  it("fails when the run is not on a tag", () => {
    expect(() =>
      planRelease({
        ref: "refs/heads/main",
        version: "3.4.0",
        publishedTags,
        digests: registryDigests("3.4.0"),
      }),
    ).toThrow(
      new Error(
        "Release runs must start from the tag v3.4.0, but this run is on refs/heads/main.",
      ),
    );
  });

  it("fails when the tag does not match the package.json version", () => {
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.4.1",
        version: "3.4.0",
        publishedTags,
        digests: registryDigests("3.4.0"),
      }),
    ).toThrow(
      new Error(
        "Release runs must start from the tag v3.4.0, but this run is on refs/tags/v3.4.1.",
      ),
    );
  });

  it("fails when the version's published tags point to different images", () => {
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "sagemaker-3.4.0", "3.4.0"],
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          "3.4.0": digestB,
        }),
      }),
    ).toThrow(
      new Error(
        `These tags point to more than one image: sagemaker-3.4.0 ${digestA}, 3.4.0 ${digestB}.`,
      ),
    );
  });

  it("fails when an older version is already fully published", () => {
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.3.3",
        version: "3.3.3",
        publishedTags: [...publishedTags, "3.4.0", "3.3.3", "sagemaker-3.3.3"],
        digests: registryDigests("3.3.3", {
          "sagemaker-3.3.3": digestA,
          "3.3.3": digestA,
          latest: digestB,
          "sagemaker-latest": digestB,
        }),
      }),
    ).toThrow(
      new Error(
        `sagemaker-3.3.3 and 3.3.3 already point to ${digestA}, and there is nothing left to push.`,
      ),
    );
  });

  it("fails when the newest version is already fully published", () => {
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "3.4.0", "sagemaker-3.4.0"],
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          "3.4.0": digestA,
          latest: digestA,
          "sagemaker-latest": digestA,
        }),
      }),
    ).toThrow(
      new Error(
        `sagemaker-3.4.0 and 3.4.0 already point to ${digestA}, and there is nothing left to push.`,
      ),
    );
  });

  it("fails when the registry digests leave out one of the release's tags", () => {
    const digests = registryDigests("3.4.0");
    digests.delete("latest");
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags,
        digests,
      }),
    ).toThrow(new Error("The registry digests leave out latest."));
  });

  it("fails when the tag list names a version tag the registry has no image for", () => {
    expect(() =>
      planRelease({
        ref: "refs/tags/v3.4.0",
        version: "3.4.0",
        publishedTags: [...publishedTags, "sagemaker-3.4.0"],
        digests: registryDigests("3.4.0"),
      }),
    ).toThrow(
      new Error(
        "The registry lists sagemaker-3.4.0 but returned no image for it. Run again once the registry agrees.",
      ),
    );
  });

  it("checks the tag before the published digests", () => {
    expect(() =>
      planRelease({
        ref: "refs/heads/main",
        version: "3.4.0",
        publishedTags,
        digests: registryDigests("3.4.0", {
          "sagemaker-3.4.0": digestA,
          "3.4.0": digestB,
        }),
      }),
    ).toThrow(
      new Error(
        "Release runs must start from the tag v3.4.0, but this run is on refs/heads/main.",
      ),
    );
  });

  it.each(["3.4.0-beta.1", "3.4", "v3.4.0", "03.4.0", "3.4.0.1", ""])(
    "fails when the version %j is not a plain X.Y.Z",
    version => {
      expect(() =>
        planRelease({
          ref: `refs/tags/v${version}`,
          version,
          publishedTags,
          digests: registryDigests(version),
        }),
      ).toThrow(
        new Error(`The package.json version "${version}" is not X.Y.Z.`),
      );
    },
  );
});

describe("planOutputs", () => {
  it("passes a resume's tags and published image to the workflow", () => {
    expect(
      planOutputs({
        push: ["3.4.0", "latest"],
        verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
        publishedDigest: digestA,
      }),
    ).toStrictEqual({
      tags: "3.4.0 latest",
      verify_tags: "sagemaker-3.4.0 3.4.0 latest sagemaker-latest",
      published_digest: digestA,
    });
  });

  it("leaves the published image empty for a fresh build", () => {
    expect(
      planOutputs({
        push: ["sagemaker-3.4.0", "3.4.0"],
        verify: ["sagemaker-3.4.0", "3.4.0"],
        publishedDigest: null,
      }).published_digest,
    ).toBe("");
  });
});

describe("newestTag", () => {
  it("picks the highest version and ignores non-numeric tags", () => {
    expect(newestTag(publishedTags)).toBe("3.3.2");
  });

  it("compares versions numerically, not as text", () => {
    expect(newestTag(["3.9.0", "3.10.0", "3.3.2"])).toBe("3.10.0");
  });

  it("ranks non-numeric tags lowest, as the notebook script does", () => {
    expect(
      newestTag(["sagemaker-9.9.9", "9.9.9-rc1", "v9.9.9", "0.0.1", "latest"]),
    ).toBe("0.0.1");
  });

  it("ranks a shorter numeric tag below its longer form", () => {
    expect(newestTag(["3.4", "3.4.0"])).toBe("3.4.0");
  });

  it("throws when there are no tags", () => {
    expect(() => newestTag([])).toThrow(new Error("No published tags."));
  });
});

describe("checkOneDigest", () => {
  it("returns the digest every tag points to", () => {
    expect(
      checkOneDigest(
        new Map([
          ["3.4.0", "sha256:aaa"],
          ["sagemaker-3.4.0", "sha256:aaa"],
        ]),
      ),
    ).toBe("sha256:aaa");
  });

  it("fails when tags point to different digests", () => {
    expect(() =>
      checkOneDigest(
        new Map([
          ["3.4.0", "sha256:aaa"],
          ["latest", "sha256:bbb"],
        ]),
      ),
    ).toThrow(
      new Error(
        "These tags point to more than one image: 3.4.0 sha256:aaa, latest sha256:bbb.",
      ),
    );
  });

  it("fails when a tag is missing", () => {
    expect(() =>
      checkOneDigest(
        new Map([
          ["3.4.0", "sha256:aaa"],
          ["sagemaker-3.4.0", null],
        ]),
      ),
    ).toThrow(new Error("sagemaker-3.4.0 is not in the registry."));
  });
});

describe("parseImage", () => {
  it("splits an image into the registry URL and repository", () => {
    expect(parseImage(image)).toStrictEqual({
      registry: "https://public.ecr.aws",
      repository: "neptune/graph-explorer",
    });
  });

  it.each([
    "",
    "graph-explorer",
    "public.ecr.aws/",
    "/neptune/graph-explorer",
    "public.ecr.aws/neptune/graph-explorer:latest",
  ])("rejects %j", value => {
    expect(() => parseImage(value)).toThrow(
      new Error(
        `IMAGE must be <registry>/<repository> with no tag, but it is "${value}".`,
      ),
    );
  });
});

describe("registry reads", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function stubRegistry(routes: Record<string, () => Response>): Mock {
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

  const tokenRoute = {
    "https://public.ecr.aws/token/": () => Response.json({ token: "anon" }),
  };

  it("plans a resume from the registry's tags and digests", async () => {
    const manifest = (digest: string) => () =>
      new Response(null, { headers: { "Docker-Content-Digest": digest } });
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        Response.json({
          tags: [
            "3.3.2",
            "latest",
            "sagemaker-latest",
            "sagemaker-3.4.0",
            "3.4.0",
          ],
        }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/sagemaker-3.4.0":
        manifest(digestA),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/3.4.0":
        manifest(digestA),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest":
        manifest(digestA),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/sagemaker-latest":
        manifest(digestB),
    });

    await expect(
      planFromRegistry({ image, ref: "refs/tags/v3.4.0", version: "3.4.0" }),
    ).resolves.toStrictEqual({
      push: ["sagemaker-latest"],
      verify: ["sagemaker-3.4.0", "3.4.0", "latest", "sagemaker-latest"],
      publishedDigest: digestA,
    });
  });

  it("plans an older version's resume from the registry's tags", async () => {
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        Response.json({
          tags: [
            "3.5.0",
            "sagemaker-3.5.0",
            "latest",
            "sagemaker-latest",
            "sagemaker-3.4.0",
          ],
        }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/sagemaker-3.4.0":
        () =>
          new Response(null, { headers: { "Docker-Content-Digest": digestA } }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/3.4.0": () =>
        new Response(null, { status: 404 }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest": () =>
        new Response(null, { headers: { "Docker-Content-Digest": digestB } }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/sagemaker-latest":
        () =>
          new Response(null, { headers: { "Docker-Content-Digest": digestB } }),
    });

    await expect(
      planFromRegistry({ image, ref: "refs/tags/v3.4.0", version: "3.4.0" }),
    ).resolves.toStrictEqual({
      push: ["3.4.0"],
      verify: ["sagemaker-3.4.0", "3.4.0"],
      publishedDigest: digestA,
    });
  });

  it("reads every tag, following the next page", async () => {
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        Response.json(
          { tags: ["3.3.2", "latest"] },
          {
            headers: {
              Link: '</v2/neptune/graph-explorer/tags/list?n=1000&last=latest>; rel="next"',
            },
          },
        ),
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000&last=latest":
        () => Response.json({ tags: ["sagemaker-3.3.2"] }),
    });

    await expect(fetchPublishedTags(image)).resolves.toStrictEqual([
      "3.3.2",
      "latest",
      "sagemaker-3.3.2",
    ]);
  });

  it("fails on a tag list it can't read", async () => {
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        Response.json({ tags: [3] }),
    });

    await expect(fetchPublishedTags(image)).rejects.toThrow(
      new Error("The registry returned a tag list without a list of tags."),
    );
  });

  it("fails when the registry refuses the tag list", async () => {
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        new Response("busy", { status: 503 }),
    });

    await expect(fetchPublishedTags(image)).rejects.toThrow(
      new Error(
        "GET https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000 returned 503.",
      ),
    );
  });

  it("reads each tag's digest, or null when the tag is absent", async () => {
    const fetchMock = stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/3.3.2": () =>
        new Response(null, {
          headers: { "Docker-Content-Digest": digestA },
        }),
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/3.3.3": () =>
        new Response(null, { status: 404 }),
    });

    await expect(
      fetchDigests(image, ["3.3.2", "3.3.3"]),
    ).resolves.toStrictEqual(
      new Map([
        ["3.3.2", digestA],
        ["3.3.3", null],
      ]),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/3.3.2",
      expect.objectContaining({
        method: "HEAD",
        headers: expect.objectContaining({ Authorization: "Bearer anon" }),
      }),
    );
  });

  it.each([
    "sha256:aaa",
    `sha256:${"a".repeat(64)}x`,
    `sha256:${"A".repeat(64)}`,
    `sha512:${"a".repeat(64)}`,
  ])(
    "fails on the digest %j, which is not sha256 and 64 hex digits",
    async digest => {
      stubRegistry({
        ...tokenRoute,
        "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest":
          () =>
            new Response(null, {
              headers: { "Docker-Content-Digest": digest },
            }),
      });

      await expect(fetchDigests(image, ["latest"])).rejects.toThrow(
        new Error(
          `HEAD https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest returned the digest "${digest}", which is not sha256 and 64 hex digits.`,
        ),
      );
    },
  );

  it("fails when the registry refuses a digest read", async () => {
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest": () =>
        new Response(null, { status: 500 }),
    });

    await expect(fetchDigests(image, ["latest"])).rejects.toThrow(
      new Error(
        "HEAD https://public.ecr.aws/v2/neptune/graph-explorer/manifests/latest returned 500.",
      ),
    );
  });

  it("waits out throttling and asks again", async () => {
    vi.useFakeTimers();
    const tagListUrl =
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000";
    const statuses = [429, 429, 200];
    const fetchMock = stubRegistry({
      ...tokenRoute,
      [tagListUrl]: () =>
        Response.json({ tags: ["3.3.2"] }, { status: statuses.shift() }),
    });
    function tagListCalls() {
      return fetchMock.mock.calls.filter(([url]) => url === tagListUrl).length;
    }

    const tags = fetchPublishedTags(image);
    await vi.advanceTimersByTimeAsync(999);
    expect(tagListCalls()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(tagListCalls()).toBe(2);
    await vi.runAllTimersAsync();

    await expect(tags).resolves.toStrictEqual(["3.3.2"]);
    expect(tagListCalls()).toBe(3);
  });

  it("gives up when throttling lasts", async () => {
    vi.useFakeTimers();
    stubRegistry({
      ...tokenRoute,
      "https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000": () =>
        new Response(null, { status: 429 }),
    });

    const failure = fetchPublishedTags(image).catch((error: unknown) => error);
    await vi.runAllTimersAsync();

    expect(await failure).toStrictEqual(
      new Error(
        "GET https://public.ecr.aws/v2/neptune/graph-explorer/tags/list?n=1000 returned 429.",
      ),
    );
  });
  describe("verifyOneImage", () => {
    const manifestUrl = (tag: string) =>
      `https://public.ecr.aws/v2/neptune/graph-explorer/manifests/${tag}`;
    const manifest = (digest: string | null) =>
      digest === null
        ? new Response(null, { status: 404 })
        : new Response(null, { headers: { "Docker-Content-Digest": digest } });

    /** Serves each tag's digests in turn, repeating the last one. */
    function stubDigests(reads: Record<string, (string | null)[]>): Mock {
      return stubRegistry({
        ...tokenRoute,
        ...Object.fromEntries(
          Object.entries(reads).map(([tag, digests]) => [
            manifestUrl(tag),
            () => manifest(digests.length > 1 ? digests.shift()! : digests[0]),
          ]),
        ),
      });
    }

    function digestReads(fetchMock: Mock, tag: string): number {
      return fetchMock.mock.calls.filter(([url]) => url === manifestUrl(tag))
        .length;
    }

    it("returns the digest when every tag agrees on the first read", async () => {
      vi.spyOn(process.stdout, "write").mockReturnValue(true);
      const fetchMock = stubDigests({ "3.4.0": [digestA], latest: [digestA] });

      await expect(
        verifyOneImage(image, ["3.4.0", "latest"]),
      ).resolves.toStrictEqual(digestA);
      expect(digestReads(fetchMock, "latest")).toBe(1);
    });

    it("reads again until a moved tag stops returning its old image", async () => {
      vi.useFakeTimers();
      vi.spyOn(process.stdout, "write").mockReturnValue(true);
      vi.spyOn(process.stderr, "write").mockReturnValue(true);
      const fetchMock = stubDigests({
        "3.4.0": [digestA],
        latest: [digestB, digestB, digestA],
      });

      const digest = verifyOneImage(image, ["3.4.0", "latest"]);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(digestReads(fetchMock, "latest")).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(digestReads(fetchMock, "latest")).toBe(2);
      await vi.runAllTimersAsync();

      await expect(digest).resolves.toStrictEqual(digestA);
      expect(digestReads(fetchMock, "latest")).toBe(3);
    });

    it("reads again until a new tag appears", async () => {
      vi.useFakeTimers();
      vi.spyOn(process.stdout, "write").mockReturnValue(true);
      vi.spyOn(process.stderr, "write").mockReturnValue(true);
      stubDigests({ "3.4.0": [null, digestA], latest: [digestA] });

      const digest = verifyOneImage(image, ["3.4.0", "latest"]);
      await vi.runAllTimersAsync();

      await expect(digest).resolves.toStrictEqual(digestA);
    });

    it("fails when the tags still disagree after two minutes", async () => {
      vi.useFakeTimers();
      vi.spyOn(process.stderr, "write").mockReturnValue(true);
      const fetchMock = stubDigests({ "3.4.0": [digestA], latest: [digestB] });

      const failure = verifyOneImage(image, ["3.4.0", "latest"]).catch(
        (error: unknown) => error,
      );
      await vi.advanceTimersByTimeAsync(119_999);
      expect(digestReads(fetchMock, "latest")).toBe(12);
      await vi.runAllTimersAsync();

      expect(await failure).toStrictEqual(
        new Error(
          `These tags point to more than one image: 3.4.0 ${digestA}, latest ${digestB}.`,
        ),
      );
      expect(digestReads(fetchMock, "latest")).toBe(13);
    });
  });
});
