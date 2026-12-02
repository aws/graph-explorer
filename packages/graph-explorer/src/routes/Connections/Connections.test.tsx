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

    test("writes the file with sorted vertex types and no display labels", async () => {
      renderConnectionsWith(stateWithPinnedConnection("gremlin"));

      const text = await exportedFileText();

      expect(text).toMatchInlineSnapshot(
        `"{"id":"55555555-5555-4555-8555-555555555555","displayLabel":"Pinned export","connection":{"queryEngine":"gremlin","awsAuthEnabled":false,"graphDbUrl":"https://neptune.example.com:8182","proxyConnection":true,"url":"http://localhost"},"schema":{"vertices":[{"attributes":[{"name":"code","dataType":"String"}],"displayNameAttribute":"~id","longDisplayNameAttribute":"types","iconUrl":"data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMWVtIiBoZWlnaHQ9IjFlbSIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPgogIDxwYXRoCiAgICBmaWxsPSJjdXJyZW50Q29sb3IiCiAgICBkPSJNNi4xMSA1LjUxNmMuMjQ2LS4zNi4zOS0uNzk3LjM5LTEuMjY2QzYuNSAzLjAwNyA1LjQ5MyAyIDQuMjUgMlMyIDMuMDA3IDIgNC4yNSAzLjAwNyA2LjUgNC4yNSA2LjVjLjMyIDAgLjYyMy0uMDY2Ljg5OC0uMTg2bDMuNTc1IDQuMTc1Yy0uNDEuNDYtLjY5MiAxLjAzOC0uNzg3IDEuNjc4bC0xLjYzLjE3QzUuOTU3IDExLjU0OSA1LjE2OCAxMSA0LjI1IDExIDMuMDA3IDExIDIgMTIuMDA3IDIgMTMuMjVzMS4wMDcgMi4yNSAyLjI1IDIuMjVjMS4xMzIgMCAyLjA2OS0uODM2IDIuMjI3LTEuOTI0bDEuNTE0LS4xNThjLjE3OS43MzguNjEgMS4zNzcgMS4xOTYgMS44MjNsLTEuMDUgMi4yOTJjLS4xMjUtLjAyMi0uMjU1LS4wMzMtLjM4Ny0uMDMzLTEuMjQzIDAtMi4yNSAxLjAwNy0yLjI1IDIuMjVTNi41MDcgMjIgNy43NSAyMiAxMCAyMC45OTMgMTAgMTkuNzVjMC0uNjYxLS4yODUtMS4yNTYtLjc0LTEuNjY3bDEuMDUtMi4yOTNjLjI2OC4wNzIuNTUuMTEuODQuMTEuNzEzIDAgMS4zNzMtLjIzIDEuOTEtLjYybDMuMjAyIDIuOTE2Yy0uMTY3LjMxNC0uMjYyLjY3My0uMjYyIDEuMDU0IDAgMS4yNDMgMS4wMDcgMi4yNSAyLjI1IDIuMjVzMi4yNS0xLjAwNyAyLjI1LTIuMjVTMTkuNDkzIDE3IDE4LjI1IDE3Yy0uNDA3IDAtLjc4OS4xMDgtMS4xMTguMjk3bC0zLjIyMS0yLjkzMmMuMzEtLjQ5OC40ODktMS4wODUuNDg5LTEuNzE1IDAtLjA0MyAwLS4wODYtLjAwMy0uMTI4bDMuMzktLjY3MmMuMzg1LjY4NyAxLjEyIDEuMTUgMS45NjMgMS4xNSAxLjI0MyAwIDIuMjUtMS4wMDcgMi4yNS0yLjI1UzIwLjk5MyA4LjUgMTkuNzUgOC41Yy0xLjIwMyAwLTIuMTg2Ljk0NC0yLjI0NyAyLjEzMmwtMy4zOTQuNjczYy0uMjU4LS41NjctLjY3NC0xLjA0Ni0xLjE5MS0xLjM4M2wuNjM5LTEuNDNjLjA2My4wMDUuMTI4LjAwOC4xOTMuMDA4QzE0Ljk5MyA4LjUgMTYgNy40OTMgMTYgNi4yNVMxNC45OTMgNCAxMy43NSA0IDExLjUgNS4wMDcgMTEuNSA2LjI1YzAgLjczMS4zNDkgMS4zOC44ODkgMS43OTJsLS42MzIgMS40MTVjLS4xOTctLjAzOC0uNC0uMDU3LS42MDctLjA1Ny0uNTEzIDAtLjk5OS4xMTktMS40My4zM0w2LjExIDUuNTE3eiIKICAvPgo8L3N2Zz4K","iconImageType":"image/svg+xml","color":"#128EE5","shape":"ellipse","backgroundOpacity":0.4,"borderWidth":0,"borderColor":"#128EE5","borderStyle":"solid","type":"airport"},{"attributes":[{"name":"name","dataType":"String"}],"displayNameAttribute":"~id","longDisplayNameAttribute":"types","iconUrl":"data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMWVtIiBoZWlnaHQ9IjFlbSIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPgogIDxwYXRoCiAgICBmaWxsPSJjdXJyZW50Q29sb3IiCiAgICBkPSJNNi4xMSA1LjUxNmMuMjQ2LS4zNi4zOS0uNzk3LjM5LTEuMjY2QzYuNSAzLjAwNyA1LjQ5MyAyIDQuMjUgMlMyIDMuMDA3IDIgNC4yNSAzLjAwNyA2LjUgNC4yNSA2LjVjLjMyIDAgLjYyMy0uMDY2Ljg5OC0uMTg2bDMuNTc1IDQuMTc1Yy0uNDEuNDYtLjY5MiAxLjAzOC0uNzg3IDEuNjc4bC0xLjYzLjE3QzUuOTU3IDExLjU0OSA1LjE2OCAxMSA0LjI1IDExIDMuMDA3IDExIDIgMTIuMDA3IDIgMTMuMjVzMS4wMDcgMi4yNSAyLjI1IDIuMjVjMS4xMzIgMCAyLjA2OS0uODM2IDIuMjI3LTEuOTI0bDEuNTE0LS4xNThjLjE3OS43MzguNjEgMS4zNzcgMS4xOTYgMS44MjNsLTEuMDUgMi4yOTJjLS4xMjUtLjAyMi0uMjU1LS4wMzMtLjM4Ny0uMDMzLTEuMjQzIDAtMi4yNSAxLjAwNy0yLjI1IDIuMjVTNi41MDcgMjIgNy43NSAyMiAxMCAyMC45OTMgMTAgMTkuNzVjMC0uNjYxLS4yODUtMS4yNTYtLjc0LTEuNjY3bDEuMDUtMi4yOTNjLjI2OC4wNzIuNTUuMTEuODQuMTEuNzEzIDAgMS4zNzMtLjIzIDEuOTEtLjYybDMuMjAyIDIuOTE2Yy0uMTY3LjMxNC0uMjYyLjY3My0uMjYyIDEuMDU0IDAgMS4yNDMgMS4wMDcgMi4yNSAyLjI1IDIuMjVzMi4yNS0xLjAwNyAyLjI1LTIuMjVTMTkuNDkzIDE3IDE4LjI1IDE3Yy0uNDA3IDAtLjc4OS4xMDgtMS4xMTguMjk3bC0zLjIyMS0yLjkzMmMuMzEtLjQ5OC40ODktMS4wODUuNDg5LTEuNzE1IDAtLjA0MyAwLS4wODYtLjAwMy0uMTI4bDMuMzktLjY3MmMuMzg1LjY4NyAxLjEyIDEuMTUgMS45NjMgMS4xNSAxLjI0MyAwIDIuMjUtMS4wMDcgMi4yNS0yLjI1UzIwLjk5MyA4LjUgMTkuNzUgOC41Yy0xLjIwMyAwLTIuMTg2Ljk0NC0yLjI0NyAyLjEzMmwtMy4zOTQuNjczYy0uMjU4LS41NjctLjY3NC0xLjA0Ni0xLjE5MS0xLjM4M2wuNjM5LTEuNDNjLjA2My4wMDUuMTI4LjAwOC4xOTMuMDA4QzE0Ljk5MyA4LjUgMTYgNy40OTMgMTYgNi4yNVMxNC45OTMgNCAxMy43NSA0IDExLjUgNS4wMDcgMTEuNSA2LjI1YzAgLjczMS4zNDkgMS4zOC44ODkgMS43OTJsLS42MzIgMS40MTVjLS4xOTctLjAzOC0uNC0uMDU3LS42MDctLjA1Ny0uNTEzIDAtLjk5OS4xMTktMS40My4zM0w2LjExIDUuNTE3eiIKICAvPgo8L3N2Zz4K","iconImageType":"image/svg+xml","color":"#128EE5","shape":"ellipse","backgroundOpacity":0.4,"borderWidth":0,"borderColor":"#128EE5","borderStyle":"solid","type":"person"}],"edges":[{"attributes":[{"name":"dist","dataType":"Int"}],"displayNameAttribute":"types","labelColor":"#17457b","labelBackgroundOpacity":0.7,"labelBorderColor":"#17457b","labelBorderStyle":"solid","labelBorderWidth":0,"lineColor":"#b3b3b3","lineThickness":2,"lineStyle":"solid","sourceArrowStyle":"none","targetArrowStyle":"triangle","type":"route"}],"lastUpdate":"2024-01-01T12:30:00.000Z","edgeConnections":[]}}"`,
      );
    });

    test("writes the prefixes only for a SPARQL connection", async () => {
      renderConnectionsWith(stateWithPinnedConnection("sparql"));

      const text = await exportedFileText();

      expect(JSON.parse(text).schema.prefixes).toStrictEqual([
        { prefix: "rdf", uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#" },
      ]);
    });
  });
});
