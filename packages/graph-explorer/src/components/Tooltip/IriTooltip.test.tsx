// @vitest-environment happy-dom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vite-plus/test";

import { IriTooltip } from "./IriTooltip";
import { TooltipProvider } from "./Tooltip";

const iri = "http://example.org/ontology#Person";

describe("IriTooltip", () => {
  test("shows the IRI when the name is hovered", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <IriTooltip iri={iri}>
          <span>ont:Person</span>
        </IriTooltip>
      </TooltipProvider>,
    );

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await user.hover(screen.getByText("ont:Person"));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(iri);
  });

  test("shows the IRI when a focusable child gets keyboard focus", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <IriTooltip iri={iri}>
          <a href="#person">ont:Person</a>
        </IriTooltip>
      </TooltipProvider>,
    );

    await user.tab();

    expect(screen.getByRole("link")).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(iri);
  });

  test("renders the child as is without an IRI", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <IriTooltip iri={undefined}>
        <span>ont:Person</span>
      </IriTooltip>,
    );

    await user.hover(screen.getByText("ont:Person"));

    expect(container.innerHTML).toBe("<span>ont:Person</span>");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  test("adds no tab stop to plain text", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <IriTooltip iri={iri}>
          <span>ont:Person</span>
        </IriTooltip>
      </TooltipProvider>,
    );

    await user.tab();

    expect(document.body).toHaveFocus();
  });
});
