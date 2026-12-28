import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { useAtomCallback } from "jotai/utils";
import { useCallback } from "react";
import { toast } from "sonner";

import { fetchEntityDetails, notifyOnIncompleteRestoration } from "@/connector";
import { useAddToGraph } from "@/hooks";
import { useEntityCountFormatterCallback } from "@/hooks/useEntityCountFormatter";
import { logger } from "@/utils";
import { createDisplayError } from "@/utils/createDisplayError";

import { edgesAtom } from "../edges";
import { nodesAtom } from "../nodes";
import { graphViewLayoutAlgorithmAtom } from "./graphViewLayoutAlgorithm";
import {
  type GraphSessionStorageModel,
  type RestoreSessionState,
  restoreSessionStateAtom,
} from "./storage";

/**
 * Provides a mutation that restores the graph session from storage, bringing
 * back its entities and its layout.
 *
 * The restore moves `restoreSessionStateAtom` to `restoring` while it fetches.
 * If anything else moves it on before the fetch returns, such as clearing the
 * graph or switching connections, the restore writes nothing.
 */
export function useRestoreGraphSession() {
  const queryClient = useQueryClient();
  const setLayoutAlgorithm = useSetAtom(graphViewLayoutAlgorithmAtom);
  const addToGraph = useAddToGraph();
  const formatEntityCounts = useEntityCountFormatterCallback();
  /**
   * Moves the restore state to `to` only when it still is `from`: any offer
   * for "offered", or the exact `restoring` state this restore set.
   */
  const transitionRestoreState = useAtomCallback(
    useCallback(
      (
        get,
        set,
        from: "offered" | RestoreSessionState,
        to: RestoreSessionState,
      ) => {
        const current = get(restoreSessionStateAtom);
        const matches =
          from === "offered" ? current.status === "offered" : current === from;
        if (!matches) {
          return false;
        }
        set(restoreSessionStateAtom, to);
        return true;
      },
      [],
    ),
  );

  /**
   * The state a restore that added nothing returns to: the offer again on an
   * empty canvas, or `settled` once the user has put entities on it.
   */
  const unrestoredState = useAtomCallback(
    useCallback(
      (get): RestoreSessionState =>
        get(nodesAtom).size === 0 && get(edgesAtom).size === 0
          ? { status: "offered" }
          : { status: "settled" },
      [],
    ),
  );

  const mutation = useMutation({
    mutationFn: async (graph: GraphSessionStorageModel) => {
      logger.debug("Restoring graph session", graph);

      const entityCountMessage = formatEntityCounts(
        graph.vertices.size,
        graph.edges.size,
      );

      const restoring: RestoreSessionState = {
        status: "restoring",
        session: graph,
      };
      // Start only from an offer; a clear or an edit since the click wins
      if (!transitionRestoreState("offered", restoring)) {
        logger.debug("Session is no longer offered; skipping the restore");
        return null;
      }
      const restorePromise = (async () => {
        // Get the vertex and edge details from the database
        let result;
        try {
          result = await fetchEntityDetails(
            graph.vertices,
            graph.edges,
            queryClient,
          );
        } catch (error) {
          transitionRestoreState(restoring, unrestoredState());
          throw error;
        }

        // Drop the result when the graph moved on during the fetch
        const loadedAny =
          result.entities.vertices.length + result.entities.edges.length > 0;
        if (
          !transitionRestoreState(
            restoring,
            loadedAny ? { status: "settled" } : unrestoredState(),
          )
        ) {
          logger.debug("Graph changed during restore; dropping the result");
          return null;
        }

        // Update Graph Explorer state
        if (graph.layout) {
          setLayoutAlgorithm(graph.layout);
        }
        await addToGraph(result.entities);

        return result;
      })();

      toast.promise(restorePromise, {
        loading: `Loading ${entityCountMessage}`,
        error: err => ({
          message: createDisplayError(err).title,
          description: createDisplayError(err).message,
        }),
      });

      const result = await restorePromise;

      if (result) {
        notifyOnIncompleteRestoration(result);
      }

      return result;
    },
  });
  return mutation;
}
