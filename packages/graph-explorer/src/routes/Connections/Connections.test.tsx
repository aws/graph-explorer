// @vitest-environment happy-dom
import type { QueryEngine } from "@shared/types";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as fileSaver from "file-saver";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  type Mock,
  vi,
} from "vite-plus/test";
import { z } from "zod";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { TooltipProvider } from "@/components";
import { createConnectionId } from "@/connections";
import {
  createEdgeType,
  createVertexType,
  getAppStore,
  savedConnectionsAtom,
} from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { DbState, stubDocumentUrl, TestProvider } from "@/utils/testing";

import Connections from "./Connections";

vi.mock("file-saver", () => ({ saveAs: vi.fn() }));

/** The part of an exported connection file the prefix test reads. */
const SavedPrefixesSchema = z.object({
  schema: z.object({ prefixes: z.unknown() }),
});

function renderConnections() {
  const store = getAppStore();
  store.set(savedConnectionsAtom, new Map());
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <Connections />
      </TooltipProvider>
    </TestProvider>,
  );
}

function renderConnectionsWith(state: DbState) {
  const store = getAppStore();
  state.applyTo(store);
  render(
    <TestProvider client={createQueryClient()} store={store}>
      <TooltipProvider>
        <Connections />
      </TooltipProvider>
    </TestProvider>,
  );
}

async function addConnection(graphDbUrl: string, { direct = false } = {}) {
  const user = userEvent.setup();
  // The empty list offers a second add button
  const [addButton] = screen.getAllByRole("button", {
    name: "Add New Connection",
  });
  await user.click(addButton);
  await user.type(
    screen.getByRole("textbox", { name: "Database URL" }),
    graphDbUrl,
  );
  if (direct) {
    await user.click(
      screen.getByRole("radio", { name: "Directly from your browser" }),
    );
  }
  await user.click(screen.getByRole("button", { name: "Add Connection" }));
}

describe("Connections", () => {
  let mockFetch: Mock<typeof fetch>;

  beforeEach(() => {
    mockFetch = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Neither error is retried, so the query holds the error before the
  // persisted sync failure re-renders the details pane.
  describe("shows the error when the first sync of a new connection fails at once", () => {
    test("for a direct http database the https page blocks", async () => {
      stubDocumentUrl("https://localhost/explorer/");
      mockFetch.mockRejectedValue(new TypeError("Failed to fetch"));
      renderConnections();

      await addConnection("http://example.com:18392", { direct: true });

      expect(
        await screen.findByText("Insecure database URL"),
      ).toBeInTheDocument();
      expect(screen.queryByText("No Schema Available")).toBeNull();
    });

    test("for a proxied request the server rejects", async () => {
      stubDocumentUrl();
      // A fresh response per request, since a body can only be read once
      mockFetch.mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ message: "Bad query" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      );
      renderConnections();

      await addConnection("https://db.example.com:8182");

      expect(await screen.findByText("Bad Request")).toBeInTheDocument();
      expect(screen.queryByText("No Schema Available")).toBeNull();
    });
  });

  test("shows Connection: none when no connection is active", () => {
    renderConnectionsWith(new DbState().withNoActiveConnection());

    expect(screen.getByText("Connection: none")).toBeInTheDocument();
    expect(screen.getByText("No Active Connection")).toBeInTheDocument();
  });

  describe("exporting the active connection", () => {
    beforeEach(() => stubDocumentUrl());

    function stateWithPinnedConnection(queryEngine: QueryEngine) {
      const state = new DbState();
      state.activeConnection = {
        id: createConnectionId("55555555-5555-4555-8555-555555555555"),
        displayLabel: "Pinned export",
        connection: {
          graphDbUrl: "https://neptune.example.com:8182/",
          queryEngine,
        },
      };
      const personAttribute = {
        name: "name",
        dataType: "String",
        displayLabel: "Stale",
      };
      state.activeSchema = {
        vertices: [
          {
            type: createVertexType("person"),
            displayLabel: "Stale",
            attributes: [personAttribute],
          },
          {
            type: createVertexType("airport"),
            attributes: [{ name: "code", dataType: "String" }],
          },
        ],
        edges: [
          {
            type: createEdgeType("route"),
            displayLabel: "Stale",
            attributes: [{ name: "dist", dataType: "Int" }],
          },
        ],
        prefixes: [
          {
            prefix: "rdf" as RdfPrefix,
            uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#" as IriNamespace,
          },
        ],
        edgeConnections: [],
        lastUpdate: new Date("2024-01-01T12:30:00.000Z"),
        totalVertices: 2,
        totalEdges: 1,
      };
      return state;
    }

    async function exportedFileText() {
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Export Connection" }));
      return (vi.mocked(fileSaver.saveAs).mock.calls[0][0] as Blob).text();
    }

    test("writes the file with each schema type's own fields, sorted vertex types, and no display labels", async () => {
      renderConnectionsWith(stateWithPinnedConnection("gremlin"));

      const text = await exportedFileText();

      expect(text).toMatchInlineSnapshot(
        `"{"id":"55555555-5555-4555-8555-555555555555","displayLabel":"Pinned export","connection":{"queryEngine":"gremlin","awsAuthEnabled":false,"graphDbUrl":"https://neptune.example.com:8182","proxyConnection":true,"url":"http://localhost"},"schema":{"vertices":[{"type":"airport","attributes":[{"name":"code","dataType":"String"}]},{"type":"person","attributes":[{"name":"name","dataType":"String"}]}],"edges":[{"type":"route","attributes":[{"name":"dist","dataType":"Int"}]}],"prefixes":[{"prefix":"rdf","uri":"http://www.w3.org/1999/02/22-rdf-syntax-ns#"}],"lastUpdate":"2024-01-01T12:30:00.000Z","edgeConnections":[]}}"`,
      );
    });

    test.each<QueryEngine>(["gremlin", "openCypher", "sparql"])(
      "writes the prefixes for a %s connection",
      async queryEngine => {
        renderConnectionsWith(stateWithPinnedConnection(queryEngine));

        const text = await exportedFileText();

        expect(
          SavedPrefixesSchema.parse(JSON.parse(text)).schema.prefixes,
        ).toStrictEqual([
          {
            prefix: "rdf",
            uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
          },
        ]);
      },
    );
  });
});
