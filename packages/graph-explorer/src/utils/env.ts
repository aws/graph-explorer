const defaultFeedbackUrl =
  "https://github.com/aws/graph-explorer/issues/new/choose";

export const env = {
  DEV: import.meta.env.MODE !== "production",
  PROD: import.meta.env.MODE === "production",
  MODE: import.meta.env.MODE,
  // An empty value falls back too, since the feedback link needs a URL.
  GRAPH_EXP_FEEDBACK_URL:
    import.meta.env.GRAPH_EXP_FEEDBACK_URL || defaultFeedbackUrl,
};
