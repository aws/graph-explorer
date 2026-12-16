// Imported by path so other tests don't load cytoscape.
import cytoscape from "cytoscape";

import type { LayoutWorkerCommand } from "@/components/Graph/layout/layoutProtocol";
import type {
  CreateLayoutTransport,
  LayoutTransport,
  LayoutTransportHandlers,
} from "@/components/Graph/layout/layoutTransport";

import { seedViewportSize } from "@/components/Graph/layout/seedViewportSize";

/** A deterministic random number generator (mulberry32). */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A headless Cytoscape holding the same seeded 40-node, 60-edge graph each
 * call, with labels, varied node sizes, and a 1200×800 viewport.
 */
export function createLayoutTestCytoscape({
  lockedEvery,
  compound,
}: {
  lockedEvery: number;
  compound: boolean;
}): cytoscape.Core {
  const random = createSeededRandom(42);
  const elements: cytoscape.ElementDefinition[] = [];

  if (compound) {
    elements.push(
      { group: "nodes", data: { id: "g1", label: "group one" } },
      { group: "nodes", data: { id: "g2", label: "group two", parent: "g1" } },
      { group: "nodes", data: { id: "g3", label: "group three" } },
    );
  }

  for (let i = 0; i < 40; i++) {
    const parent = !compound
      ? undefined
      : i < 6
        ? "g1"
        : i < 10
          ? "g2"
          : i < 16
            ? "g3"
            : undefined;
    elements.push({
      group: "nodes",
      data: {
        id: String(1000 + i),
        width: 20 + (i % 5) * 8,
        height: 16 + (i % 3) * 6,
        label: `node ${i} ${"x".repeat(i % 7)}`,
        ...(parent ? { parent } : {}),
      },
      position: { x: random() * 1000, y: random() * 700 },
      locked: lockedEvery > 0 && i % lockedEvery === 0,
    });
  }

  const seen = new Set<string>();
  let edgeCount = 0;
  function addEdge(source: number, target: number) {
    const key = `${source}-${target}`;
    if (source === target || seen.has(key)) {
      return;
    }
    seen.add(key);
    elements.push({
      group: "edges",
      data: {
        id: `e${edgeCount++}`,
        source: String(1000 + source),
        target: String(1000 + target),
      },
    });
  }
  for (let i = 1; i < 40; i++) {
    addEdge(Math.floor(random() * random() * i), i);
  }
  while (edgeCount < 60) {
    addEdge(Math.floor(random() * 40), Math.floor(random() * 40));
  }

  const cy = cytoscape({
    headless: true,
    styleEnabled: true,
    layout: { name: "preset" },
    elements,
    style: [
      { selector: "node", style: { label: "data(label)" } },
      {
        selector: "node[width]",
        style: { width: "data(width)", height: "data(height)" },
      },
      { selector: ":parent", style: { padding: "12px", "border-width": 2 } },
    ],
  });
  seedViewportSize(cy, { width: 1200, height: 800 });
  return cy;
}

/** A layout transport that records what it's sent, for tests to answer. */
export type FakeLayoutTransport = LayoutTransport & {
  handlers: LayoutTransportHandlers;
  commands: LayoutWorkerCommand[];
  terminated: boolean;
};

/** Creates fake layout transports and keeps each one it creates. */
export function createFakeLayoutTransport(): {
  createTransport: CreateLayoutTransport;
  transports: FakeLayoutTransport[];
} {
  const transports: FakeLayoutTransport[] = [];
  function createTransport(handlers: LayoutTransportHandlers) {
    const fake: FakeLayoutTransport = {
      handlers,
      commands: [],
      terminated: false,
      post(command) {
        fake.commands.push(command);
      },
      terminate() {
        fake.terminated = true;
      },
    };
    transports.push(fake);
    return fake;
  }
  return { createTransport, transports };
}

/** The last command a fake transport was sent. */
export function lastCommand(fake: FakeLayoutTransport): LayoutWorkerCommand {
  const command = fake.commands.at(-1);
  if (!command) {
    throw new Error("No layout command was posted.");
  }
  return command;
}
