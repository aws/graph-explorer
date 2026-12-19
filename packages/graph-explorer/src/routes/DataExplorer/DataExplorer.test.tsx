// @vitest-environment happy-dom
import { createRandomName } from "@shared/utils/testing";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation, useNavigationType } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vite-plus/test";

import type { IriNamespace, RdfPrefix } from "@/utils/rdf";

import { TooltipProvider } from "@/components";
import { createVertexType, getAppStore } from "@/core";
import { createQueryClient } from "@/core/queryClient";
import { NetworkError } from "@/utils";
import {
  createTestableVertex,
  DbState,
  mockVirtualizedLayout,
  TestProvider,
} from "@/utils/testing";

import DataExplorer from "./DataExplorer";

// Mock SchemaDiscoveryBoundary to pass through children
vi.mock("@/components/SchemaDiscoveryBoundary", () => ({
  SchemaDiscoveryBoundary: ({ children }: { children: React.ReactNode }) =>
    children,
}));

function LocationDisplay() {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <>
      <div data-testid="location">{location.pathname}</div>
      <div data-testid="location-search">{location.search}</div>
      <div data-testid="navigation-type">{navigationType}</div>
    </>
  );
}

function renderDataExplorer(initialPath: string, state: DbState) {
  const store = getAppStore();
  state.applyTo(store);

  const queryClient = createQueryClient();

  return render(
    <TestProvider
      client={queryClient}
      store={store}
      initialEntries={[initialPath]}
    >
      <TooltipProvider>
        <Routes>
          <Route path="/data-explorer" element={<DataExplorer />} />
          <Route path="/data-explorer/:vertexType" element={<DataExplorer />} />
        </Routes>
        <LocationDisplay />
      </TooltipProvider>
    </TestProvider>,
  );
}

/**
 * The element a click over `element` reaches in a browser. An element whose
 * nearest `pointer-events` declaration is `none` passes the click to the box
 * under it, here its nearest ancestor that takes pointer events, or the root
 * element when none does, such as while an open picker turns them off on the
 * body. Radix and the app set these declarations inline, so the inline style
 * is enough.
 */
function pointerTarget(element: Element): Element {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (takesPointerEvents(node)) {
      return node;
    }
  }
  return document.documentElement;
}

function takesPointerEvents(element: Element) {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const declared =
      node instanceof HTMLElement ? node.style.pointerEvents : "";
    if (declared) {
      return declared !== "none";
    }
  }
  return true;
}

beforeEach(mockVirtualizedLayout);

describe("DataExplorer", () => {
  test("redirects to first vertex type when no vertexType param", async () => {
    const state = new DbState();
    const vertex = createTestableVertex().with({ types: ["Person"] });
    state.addTestableVertexToGraph(vertex);

    renderDataExplorer("/data-explorer", state);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/data-explorer/Person",
      );
    });
  });

  test("renders empty state when no vertexType param and no vertex types", () => {
    const state = new DbState().withNoActiveSchema();

    renderDataExplorer("/data-explorer", state);

    // Should not redirect — stays at /data-explorer
    expect(screen.getByTestId("location")).toHaveTextContent("/data-explorer");
    // Should show the empty state message since there are no vertex types
    expect(screen.getByText(/no .* available/i)).toBeInTheDocument();
  });

  test("shows empty state when vertexType param exists but no vertex types in schema", () => {
    const state = new DbState().withNoActiveSchema();

    renderDataExplorer("/data-explorer/Person", state);

    expect(screen.getByText(/no .* available/i)).toBeInTheDocument();
  });

  test("renders content when vertexType param and vertex types exist", () => {
    const state = new DbState();
    const vertex = createTestableVertex().with({ types: ["Airport"] });
    state.addTestableVertexToGraph(vertex);

    renderDataExplorer("/data-explorer/Airport", state);

    // Should stay on the same route
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/data-explorer/Airport",
    );
    // Should not show empty state
    expect(screen.queryByText(/no .* available/i)).not.toBeInTheDocument();
  });

  test("shows subtitle as 'Connection: none' when no connection is active", () => {
    const state = new DbState().withNoActiveConnection();

    renderDataExplorer("/data-explorer", state);

    expect(screen.getByText("Connection: none")).toBeInTheDocument();
  });

  test("encodes vertex type in redirect URL", async () => {
    const state = new DbState();
    const vertex = createTestableVertex().with({
      types: ["Has Space"],
    });
    state.addTestableVertexToGraph(vertex);

    renderDataExplorer("/data-explorer", state);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/data-explorer/Has%20Space",
      );
    });
  });

  test("filters the node type combobox and navigates to the selected type", async () => {
    const state = new DbState();
    const vertex = createTestableVertex().with({
      types: ["Airport", "Country", "Continent"],
    });
    state.addTestableVertexToGraph(vertex);

    const { container } = renderDataExplorer("/data-explorer/Airport", state);

    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("Airport");

    fireEvent.click(input);
    fireEvent.change(input, { target: { value: "Cou" } });

    const option = await waitFor(() => screen.getByText("Country"));
    fireEvent.click(option);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/data-explorer/Country",
      );
    });
  });

  test("shows the display name attribute from the user's style", () => {
    const state = new DbState();
    const airport = createVertexType("Airport");
    const attributeName = createRandomName("attribute");
    state.addTestableVertexToGraph(
      createTestableVertex().with({
        types: [airport],
        attributes: { [attributeName]: createRandomName("value") },
      }),
    );
    state.addVertexStyle(airport, { displayNameAttribute: attributeName });

    renderDataExplorer("/data-explorer/Airport", state);

    expect(
      screen.getByText("Display Name").closest("button"),
    ).toHaveTextContent(attributeName);
  });

  test("ignores a display attribute stored on the schema", () => {
    const state = new DbState();
    state.activeConnection.connection!.queryEngine = "gremlin";
    const airport = createVertexType("Airport");
    const nameAttribute = createRandomName("name");
    const descriptionAttribute = createRandomName("description");
    state.addTestableVertexToGraph(
      createTestableVertex().with({
        types: [airport],
        attributes: {
          [nameAttribute]: createRandomName("value"),
          [descriptionAttribute]: createRandomName("value"),
        },
      }),
    );
    const schemaType = state.activeSchema.vertices.find(
      config => config.type === airport,
    );
    if (!schemaType) {
      throw new Error("Airport is missing from the schema");
    }
    schemaType.displayNameAttribute = nameAttribute;
    schemaType.longDisplayNameAttribute = descriptionAttribute;
    state.vertexStyles.delete(airport);

    renderDataExplorer("/data-explorer/Airport", state);

    expect(
      screen.getByText("Display Name").closest("button"),
    ).toHaveTextContent("Node Id");
    expect(
      screen.getByText("Display Description").closest("button"),
    ).toHaveTextContent("Node Label");
  });

  test("closes an open picker without opening the one whose name was clicked", async () => {
    const user = userEvent.setup();
    const state = new DbState();
    state.activeConnection.connection!.queryEngine = "gremlin";
    state.addTestableVertexToGraph(
      createTestableVertex().with({ types: ["Airport"] }),
    );
    renderDataExplorer("/data-explorer/Airport", state);
    const displayName = screen.getByText("Display Name").closest("button")!;
    const description = screen
      .getByText("Display Description")
      .closest("button")!;

    await user.click(displayName);
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    await user.click(
      pointerTarget(within(description).getByText("Node Label")),
    );

    await waitFor(() =>
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
    );
    expect(description).toHaveAttribute("aria-expanded", "false");
  });

  test("closes an open picker without opening the one whose shortened name was clicked", async () => {
    const user = userEvent.setup();
    const state = new DbState();
    state.activeConnection.connection!.queryEngine = "gremlin";
    const airport = createVertexType("Airport");
    const descriptionAttribute = "http://example.org/ont#description";
    state.addTestableVertexToGraph(
      createTestableVertex().with({
        types: [airport],
        attributes: { [descriptionAttribute]: createRandomName("value") },
      }),
    );
    state.activeSchema.prefixes = [
      {
        prefix: "ont" as RdfPrefix,
        uri: "http://example.org/ont#" as IriNamespace,
      },
    ];
    state.addVertexStyle(airport, {
      longDisplayNameAttribute: descriptionAttribute,
    });
    renderDataExplorer("/data-explorer/Airport", state);
    const displayName = screen.getByText("Display Name").closest("button")!;
    const description = screen
      .getByText("Display Description")
      .closest("button")!;

    await user.click(displayName);
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    await user.click(
      pointerTarget(within(description).getByText("ont:description")),
    );

    await waitFor(() =>
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument(),
    );
    expect(description).toHaveAttribute("aria-expanded", "false");
  });

  test("shows the query error when the search fails", async () => {
    const state = new DbState();
    vi.mocked(state.explorer.keywordSearch).mockRejectedValue(
      new NetworkError("Database unreachable", 403, null),
    );
    state.addTestableVertexToGraph(
      createTestableVertex().with({ types: ["Airport"] }),
    );

    renderDataExplorer("/data-explorer/Airport", state);

    expect(
      await screen.findByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();
  });

  describe("paging from the URL", () => {
    function stateWithAirport() {
      const state = new DbState();
      vi.mocked(state.explorer.keywordSearch).mockResolvedValue({
        vertices: [],
      });
      state.addTestableVertexToGraph(
        createTestableVertex().with({ types: ["Airport"] }),
      );
      return state;
    }

    async function firstSearchRequest(state: DbState) {
      await waitFor(() => {
        expect(state.explorer.keywordSearch).toHaveBeenCalled();
      });
      return vi.mocked(state.explorer.keywordSearch).mock.calls[0][0];
    }

    test("searches the page and page size from the link", async () => {
      const state = stateWithAirport();

      renderDataExplorer("/data-explorer/Airport?page=3&pageSize=50", state);

      expect(await firstSearchRequest(state)).toStrictEqual({
        vertexTypes: [createVertexType("Airport")],
        limit: 50,
        offset: 100,
      });
    });

    test("searches the first page of 20 rows when the link has no paging", async () => {
      const state = stateWithAirport();

      renderDataExplorer("/data-explorer/Airport", state);

      expect(await firstSearchRequest(state)).toStrictEqual({
        vertexTypes: [createVertexType("Airport")],
        limit: 20,
        offset: 0,
      });
    });

    test.each(["", "0", "-5", "2.5", "35.5", "1e3", "abc"])(
      "searches 20 rows when pageSize is %j",
      async pageSize => {
        const state = stateWithAirport();

        renderDataExplorer(
          `/data-explorer/Airport?page=2&pageSize=${pageSize}`,
          state,
        );

        expect(await firstSearchRequest(state)).toStrictEqual({
          vertexTypes: [createVertexType("Airport")],
          limit: 20,
          offset: 20,
        });
      },
    );

    test.each([
      ["100", 100],
      ["1000", 100],
      ["5", 10],
      ["1", 10],
      ["30", 20],
      ["40", 50],
      ["15", 20],
      ["35", 50],
      ["99999999999999999999", 100],
    ])(
      "searches the nearest offered size, %s as %d rows",
      async (pageSize, expected) => {
        const state = stateWithAirport();

        renderDataExplorer(
          `/data-explorer/Airport?page=2&pageSize=${pageSize}`,
          state,
        );

        expect(await firstSearchRequest(state)).toStrictEqual({
          vertexTypes: [createVertexType("Airport")],
          limit: expected,
          offset: expected,
        });
      },
    );

    test("searches 100 rows when pageSize has too many digits for a number", async () => {
      const state = stateWithAirport();

      renderDataExplorer(
        `/data-explorer/Airport?pageSize=1${"0".repeat(309)}`,
        state,
      );

      expect(await firstSearchRequest(state)).toStrictEqual({
        vertexTypes: [createVertexType("Airport")],
        limit: 100,
        offset: 0,
      });
    });

    test.each(["0", "-2", "1.5", "abc"])(
      "searches the first page when page is %s",
      async page => {
        const state = stateWithAirport();

        renderDataExplorer(
          `/data-explorer/Airport?page=${page}&pageSize=10`,
          state,
        );

        expect(await firstSearchRequest(state)).toStrictEqual({
          vertexTypes: [createVertexType("Airport")],
          limit: 10,
          offset: 0,
        });
      },
    );

    test("writes a table page size when moving to another page", async () => {
      const state = stateWithAirport();

      renderDataExplorer("/data-explorer/Airport?page=3&pageSize=abc", state);

      fireEvent.click(await screen.findByRole("button", { name: "1" }));

      await waitFor(() => {
        expect(screen.getByTestId("location-search")).toHaveTextContent(
          "?page=1&pageSize=20",
        );
      });
    });

    test("keeps the nearest offered size when moving to another page", async () => {
      const state = stateWithAirport();

      renderDataExplorer("/data-explorer/Airport?page=3&pageSize=35", state);

      await waitFor(() => {
        expect(screen.getByTestId("location-search")).toHaveTextContent(
          "?page=3&pageSize=50",
        );
      });

      fireEvent.click(await screen.findByRole("button", { name: "1" }));

      await waitFor(() => {
        expect(screen.getByTestId("location-search")).toHaveTextContent(
          "?page=1&pageSize=50",
        );
      });
    });

    describe("rewriting the link to the paging it opens at", () => {
      test.each([
        ["?page=abc&pageSize=35", "?page=1&pageSize=50"],
        ["?page=2&pageSize=500", "?page=2&pageSize=100"],
        ["?page=0&pageSize=", "?page=1&pageSize=20"],
        ["?pageSize=35", "?pageSize=50"],
        ["?page=abc", "?page=1"],
      ])("rewrites %s as %s", async (search, expected) => {
        const state = stateWithAirport();

        renderDataExplorer(`/data-explorer/Airport${search}`, state);

        await waitFor(() => {
          expect(screen.getByTestId("location-search").textContent).toBe(
            expected,
          );
        });
        expect(screen.getByTestId("location")).toHaveTextContent(
          "/data-explorer/Airport",
        );
      });

      test("replaces the history entry rather than adding one", async () => {
        const state = stateWithAirport();

        renderDataExplorer("/data-explorer/Airport?pageSize=35", state);

        await waitFor(() => {
          expect(screen.getByTestId("location-search")).toHaveTextContent(
            "?pageSize=50",
          );
        });
        expect(screen.getByTestId("navigation-type")).toHaveTextContent(
          "REPLACE",
        );
      });

      test("keeps the link's other search params", async () => {
        const state = stateWithAirport();

        renderDataExplorer(
          "/data-explorer/Airport?from=share&pageSize=35",
          state,
        );

        await waitFor(() => {
          expect(screen.getByTestId("location-search")).toHaveTextContent(
            "?from=share&pageSize=50",
          );
        });
      });

      test.each(["?page=3&pageSize=100", ""])(
        "leaves %j as written",
        async search => {
          const state = stateWithAirport();

          renderDataExplorer(`/data-explorer/Airport${search}`, state);

          await firstSearchRequest(state);
          expect(screen.getByTestId("location-search").textContent).toBe(
            search,
          );
          expect(screen.getByTestId("navigation-type")).toHaveTextContent(
            "POP",
          );
        },
      );

      test("searches once, at the paging it rewrites the link to", async () => {
        const state = stateWithAirport();

        renderDataExplorer("/data-explorer/Airport?page=2&pageSize=35", state);

        await waitFor(() => {
          expect(screen.getByTestId("location-search")).toHaveTextContent(
            "?page=2&pageSize=50",
          );
        });
        await firstSearchRequest(state);
        expect(state.explorer.keywordSearch).toHaveBeenCalledExactlyOnceWith(
          {
            vertexTypes: [createVertexType("Airport")],
            limit: 50,
            offset: 50,
          },
          expect.anything(),
        );
      });
    });

    describe("backward compatibility: Graph Explorer 3.3 Data Explorer links", () => {
      // Graph Explorer 3.3 read `pageSize` with `Number()` and searched
      // whatever size the link held, so saved and shared 3.3 links can carry
      // any size, such as 100. The table now offers 100, so such a link opens
      // at exactly that size, and a larger 3.3 size opens at the largest size
      // the table offers. Do not delete without confirming that no supported
      // upgrade path still produces these links.

      test("opens a 3.3 link with pageSize=100 at 100 rows", async () => {
        const state = stateWithAirport();

        renderDataExplorer("/data-explorer/Airport?page=2&pageSize=100", state);

        expect(await firstSearchRequest(state)).toStrictEqual({
          vertexTypes: [createVertexType("Airport")],
          limit: 100,
          offset: 100,
        });
      });

      test("opens a 3.3 link with pageSize=500 at 100 rows", async () => {
        const state = stateWithAirport();

        renderDataExplorer("/data-explorer/Airport?page=2&pageSize=500", state);

        expect(await firstSearchRequest(state)).toStrictEqual({
          vertexTypes: [createVertexType("Airport")],
          limit: 100,
          offset: 100,
        });
      });
    });
  });
});
