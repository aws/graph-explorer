export type RecordedCanvasCall =
  | { op: "beginPath" }
  | { op: "closePath" }
  | { op: "moveTo"; x: number; y: number }
  | {
      op: "arcTo";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      radius: number;
    }
  | { op: "fill"; fillStyle: string }
  | { op: "stroke"; strokeStyle: string; lineWidth: number }
  | {
      op: "fillText";
      text: string;
      x: number;
      y: number;
      font: string;
      fillStyle: string;
      textAlign: CanvasTextAlign;
      textBaseline: CanvasTextBaseline;
    };

export type RecordingCanvasContext = {
  context: CanvasRenderingContext2D;
  calls: RecordedCanvasCall[];
  measuredTexts: string[];
  fontSets: number;
};

type DrawingState = {
  font: string;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
};

/** Creates a fake 2D canvas context that records what is drawn onto it. */
export function createRecordingCanvasContext(): RecordingCanvasContext {
  const calls: RecordedCanvasCall[] = [];
  const measuredTexts: string[] = [];
  const stack: DrawingState[] = [];
  let state: DrawingState = {
    font: "10px sans-serif",
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    textAlign: "start",
    textBaseline: "alphabetic",
  };

  const context = {
    get font() {
      return state.font;
    },
    set font(value: string) {
      recording.fontSets++;
      state.font = value;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(value: string) {
      state.fillStyle = value;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(value: string) {
      state.strokeStyle = value;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(value: number) {
      state.lineWidth = value;
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(value: CanvasTextAlign) {
      state.textAlign = value;
    },
    get textBaseline() {
      return state.textBaseline;
    },
    set textBaseline(value: CanvasTextBaseline) {
      state.textBaseline = value;
    },
    save() {
      stack.push({ ...state });
    },
    restore() {
      state = stack.pop() ?? state;
    },
    measureText(text: string) {
      measuredTexts.push(text);
      const fontSize = Number(/(\d+)px/.exec(state.font)?.[1] ?? 10);
      return { width: text.length * fontSize * 0.5 };
    },
    beginPath() {
      calls.push({ op: "beginPath" });
    },
    closePath() {
      calls.push({ op: "closePath" });
    },
    moveTo(x: number, y: number) {
      calls.push({ op: "moveTo", x, y });
    },
    arcTo(x1: number, y1: number, x2: number, y2: number, radius: number) {
      calls.push({ op: "arcTo", x1, y1, x2, y2, radius });
    },
    fill() {
      calls.push({ op: "fill", fillStyle: state.fillStyle });
    },
    stroke() {
      calls.push({
        op: "stroke",
        strokeStyle: state.strokeStyle,
        lineWidth: state.lineWidth,
      });
    },
    fillText(text: string, x: number, y: number) {
      calls.push({
        op: "fillText",
        text,
        x,
        y,
        font: state.font,
        fillStyle: state.fillStyle,
        textAlign: state.textAlign,
        textBaseline: state.textBaseline,
      });
    },
    setLineDash() {},
  };

  const recording: RecordingCanvasContext = {
    // Implements only the members the badge drawing uses.
    context: context as unknown as CanvasRenderingContext2D,
    calls,
    measuredTexts,
    fontSets: 0,
  };
  return recording;
}
