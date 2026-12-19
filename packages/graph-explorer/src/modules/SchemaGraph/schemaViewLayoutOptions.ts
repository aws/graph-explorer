import type { GraphProps } from "@/components/Graph";
import type { LayoutName } from "@/core/graphLayout";

/**
 * Above this many vertex types, Schema View lays out with fCoSE's spectral
 * pass alone and without the end animation.
 */
export const DRAFT_LAYOUT_VERTEX_TYPE_LIMIT = 1_000;

/** The layout props Schema View passes to its graph. */
export type SchemaViewLayoutOptions = Pick<
  GraphProps,
  "additionalLayoutsConfig" | "useAnimation"
>;

// fCoSE's default quality ran out of memory at 5,000 types; draft skips its force-directed pass.
const draftFcoseLayout = { name: "fcose", quality: "draft" };

const draftLayoutOptions: SchemaViewLayoutOptions = {
  additionalLayoutsConfig: { F_COSE: draftFcoseLayout },
  useAnimation: false,
};

const defaultLayoutOptions: SchemaViewLayoutOptions = {};

/** Chooses Schema View's layout props for a layout algorithm and a vertex type count. */
export function schemaViewLayoutOptions(
  layout: LayoutName,
  vertexTypeCount: number,
): SchemaViewLayoutOptions {
  return layout === "F_COSE" && vertexTypeCount > DRAFT_LAYOUT_VERTEX_TYPE_LIMIT
    ? draftLayoutOptions
    : defaultLayoutOptions;
}
