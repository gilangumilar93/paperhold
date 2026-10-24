import { useEffect, useRef, useState } from "react";
import {
  Brush,
  CornerDownLeft,
  Delete,
  Eraser,
  Highlighter,
  LockKeyhole,
  LockOpen,
  Pencil,
  Redo2,
  Stamp,
  Star,
  Heart,
  Sun,
  Flower2,
  Cloud,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import {
  DeskSession,
  PAPERS,
  PARENT_WORD,
  PIN_KEY,
  SIZES,
  SWATCHES,
  makeSum,
  type PaperId,
  type StampId,
  type SwatchId,
  type ToolId,
} from "@/components/paperhold/engine";

type Mode = "play" | "pin" | "puzzle" | "word" | "set" | "confirm" | "open";

const TOOLS: { id: ToolId; label: string; icon: typeof Pencil }[] = [
  { id: "pencil", label: "Pencil", icon: Pencil },
  { id: "marker", label: "Marker", icon: Highlighter },
  { id: "crayon", label: "Crayon", icon: Brush },
  { id: "eraser", label: "Eraser", icon: Eraser },
  { id: "stamp", label: "Stamp", icon: Stamp },
  { id: "type", label: "Type", icon: Type },
];

const STAMP_META: { id: StampId; label: string; icon: typeof Star }[] = [
  { id: "star", label: "Star", icon: Star },
  { id: "heart", label: "Heart", icon: Heart },
  { id: "sun", label: "Sun", icon: Sun },
  { id: "flower", label: "Flower", icon: Flower2 },
  { id: "cloud", label: "Cloud", icon: Cloud },
];

const LETTERS = ["ABCDEFG", "HIJKLMN", "OPQRSTU", "VWXYZ"];

function readPin() {
  try {
    const value = localStorage.getItem(PIN_KEY) ?? "";
    return /^\d{4}$/.test(value) ? value : "";
  } catch {
    return "";
  }
}

function writePin(pin: string) {
  try {
    if (pin) localStorage.setItem(PIN_KEY, pin);
    else localStorage.removeItem(PIN_KEY);
  } catch {
    /* ignore */
  }
}

export function Playground() {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<DeskSession | null>(null);
  const modeRef = useRef<Mode>("play");
  const toolRef = useRef<ToolId>("pencil");
  const swatchRef = useRef<SwatchId>("coral");
  const sizeRef = useRef<number>(10);
  const stampRef = useRef<StampId>("star");
  const pinRef = useRef("");
  const sumRef = useRef(makeSum());
  const entryRef = useRef("");
  const wordRef = useRef("");
  const cooldownRef = useRef(0);
  const failsRef = useRef(0);
  const activePointer = useRef<number | null>(null);
  const firstPinRef = useRef("");

  const [mode, setMode] = useState<Mode>("play");
  const [tool, setTool] = useState<ToolId>("pencil");
  const [swatch, setSwatch] = useState<SwatchId>("coral");
  const [size, setSize] = useState<number>(10);
  const [stamp, setStamp] = useState<StampId>("star");
  const [paper, setPaper] = useState<PaperId>("plain");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [clearArmed, setClearArmed] = useState(false);
  const [caret, setCaret] = useState({ x: 28, y: 28 });
  const [hasCode, setHasCode] = useState(false);
  const [entry, setEntry] = useState("");
  const [word, setWord] = useState("");
  const [sum, setSum] = useState(sumRef.current);
  const [message, setMessage] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [shake, setShake] = useState(false);
  const [fontPx, setFontPx] = useState(39);

  modeRef.current = mode;
  toolRef.current = tool;
  swatchRef.current = swatch;
  sizeRef.current = size;
  stampRef.current = stamp;
  entryRef.current = entry;
  wordRef.current = word;
  cooldownRef.current = cooldown;

  useEffect(() => {
    const stored = readPin();
    pinRef.current = stored;
    setHasCode(Boolean(stored));
  }, []);

  useEffect(() => {
    const paperCanvas = paperRef.current;
    const drawCanvas = drawRef.current;
    const textCanvas = textRef.current;
    const stage = stageRef.current;
    if (!paperCanvas || !drawCanvas || !textCanvas || !stage) return;
    const session = new DeskSession(paperCanvas, drawCanvas, textCanvas, {
      onHistory: (undo, redo) => {
        setCanUndo(undo);
        setCanRedo(redo);
      },
      onCaret: (next) => setCaret({ ...next }),
      onPaper: (next) => setPaper(next),
    });
    sessionRef.current = session;
    const observer = new ResizeObserver(() => session.resize());
    observer.observe(stage);
    session.resize();
    session.restore();
    return () => {
      observer.disconnect();
      session.dispose();
      sessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!clearArmed) return;
    const timer = setTimeout(() => setClearArmed(false), 2500);
    return () => clearTimeout(timer);
  }, [clearArmed]);

  useEffect(() => {
    const locked = mode !== "open";
    const root = rootRef.current;
    const probe = (window as Window & {
      __paperhold?: { locked: boolean; swallowed: number; mode: string };
    });
    const swallowed = probe.__paperhold?.swallowed ?? 0;
    probe.__paperhold = { locked, swallowed, mode };
    document.documentElement.dataset.paperhold = locked ? "locked" : "open";
    document.documentElement.dataset.mode = mode;
    document.documentElement.dataset.swallowed = String(swallowed);
    if (!locked) {
      root?.blur();
      window.blur();
      return;
    }

    const focusRoot = () => root?.focus({ preventScroll: true });
    focusRoot();

    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (probe.__paperhold) {
        probe.__paperhold.swallowed += 1;
        document.documentElement.dataset.swallowed = String(probe.__paperhold.swallowed);
      }
      if (event.type !== "keydown") return;
      if (event.repeat && event.key !== "Backspace") return;
      const current = modeRef.current;
      if (current === "play") {
        if (toolRef.current !== "type") return;
        const desk = sessionRef.current;
        if (!desk) return;
        if (event.key === "Backspace") desk.backspace();
        else if (event.key === "Enter") desk.newline();
        else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
          desk.typeChar(event.key, swatchRef.current, sizeRef.current);
        }
        return;
      }
      if (current === "word") {
        if (event.key === "Backspace") setWord((value) => value.slice(0, -1));
        else if (event.key === "Enter") submitWord();
        else if (/^[a-z]$/i.test(event.key) && wordRef.current.length < PARENT_WORD.length) {
          setWord((value) => (value + event.key).toUpperCase().slice(0, PARENT_WORD.length));
        }
        return;
      }
      if (event.key === "Backspace") setEntry((value) => value.slice(0, -1));
      else if (event.key === "Enter") submitEntry();
      else if (/^\d$/.test(event.key)) pushDigit(event.key);
    };

    const onFocus = (event: FocusEvent) => {
      if (!root || (event.target && root.contains(event.target as Node))) return;
      focusRoot();
    };
    const block = (event: Event) => {
      event.preventDefault();
    };
    const onPop = () => {
      history.pushState({ paperhold: 1 }, "");
    };
    history.pushState({ paperhold: 1 }, "");

    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("keypress", onKey, true);
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("contextmenu", block);
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", block);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("keypress", onKey, true);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("contextmenu", block);
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", block);
    };
    // submit helpers close over latest state via refs / setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  function bumpFail(text: string) {
    failsRef.current += 1;
    setShake(true);
    setTimeout(() => setShake(false), 360);
    if (failsRef.current >= 3) {
      failsRef.current = 0;
      setCooldown(20);
      setMessage("Too many tries. Wait a moment.");
      return;
    }
    setMessage(text);
  }

  function pushDigit(digit: string) {
    if (cooldownRef.current > 0) return;
    const limit = modeRef.current === "puzzle" ? 2 : 4;
    if (entryRef.current.length >= limit) return;
    const next = entryRef.current + digit;
    setEntry(next);
    if (next.length === limit) {
      window.setTimeout(() => submitEntry(next), 40);
    }
  }

  function submitEntry(forced?: string) {
    if (cooldownRef.current > 0) return;
    const value = forced ?? entryRef.current;
    const current = modeRef.current;
    if (current === "puzzle") {
      if (value.length < 2) return;
      if (Number(value) === sumRef.current.sum) {
        setEntry("");
        setMessage("");
        setMode("word");
        return;
      }
      const fresh = makeSum();
      sumRef.current = fresh;
      setSum(fresh);
      setEntry("");
      bumpFail("Not quite. A new sum is ready.");
      return;
    }
    if (value.length < 4) return;
    if (current === "pin") {
      if (value === pinRef.current) {
        failsRef.current = 0;
        setEntry("");
        setMessage("");
        setMode("open");
        return;
      }
      setEntry("");
      bumpFail("That is not the parent code.");
      return;
    }
    if (current === "set") {
      firstPinRef.current = value;
      setEntry("");
      setMessage("");
      setMode("confirm");
      return;
    }
    if (current === "confirm") {
      if (value === firstPinRef.current) {
        pinRef.current = value;
        writePin(value);
        setHasCode(true);
        setEntry("");
        setMessage("Code saved. Next time the door asks for it.");
        setMode("open");
        return;
      }
      setEntry("");
      bumpFail("Those codes did not match.");
    }
  }

  function submitWord() {
    if (cooldownRef.current > 0) return;
    if (wordRef.current.length < PARENT_WORD.length) return;
    if (wordRef.current.toUpperCase() === PARENT_WORD) {
      failsRef.current = 0;
      setWord("");
      setMessage("");
      setMode("open");
      return;
    }
    setWord("");
    bumpFail("That word is not right.");
  }

  function openDoor() {
    setEntry("");
    setWord("");
    setMessage("");
    failsRef.current = 0;
    if (pinRef.current) setMode("pin");
    else {
      const fresh = makeSum();
      sumRef.current = fresh;
      setSum(fresh);
      setMode("puzzle");
    }
  }

  function keepPlaying() {
    setEntry("");
    setWord("");
    setMessage("");
    setMode("play");
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (modeRef.current !== "play") return;
    if (!event.isPrimary) return;
    event.preventDefault();
    activePointer.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    const rect = event.currentTarget.getBoundingClientRect();
    sessionRef.current?.pointerDown(
      event.clientX - rect.left,
      event.clientY - rect.top,
      toolRef.current,
      swatchRef.current,
      sizeRef.current,
      stampRef.current,
    );
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (modeRef.current !== "play" || activePointer.current !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const native = event.nativeEvent;
    const list = native.getCoalescedEvents?.() ?? [native];
    for (const point of list) {
      sessionRef.current?.pointerMove(point.clientX - rect.left, point.clientY - rect.top);
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    if (activePointer.current === event.pointerId) activePointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    sessionRef.current?.pointerUp();
  }

  function cyclePaper() {
    const index = PAPERS.findIndex((item) => item.id === paper);
    const next = PAPERS[(index + 1) % PAPERS.length]?.id ?? "plain";
    setPaper(next);
    sessionRef.current?.setPaper(next, true);
  }

  function chooseSize(next: number) {
    setSize(next);
    setFontPx(Math.round(next * 3.05 + 8));
  }

  const paperLabel = PAPERS.find((item) => item.id === paper)?.label ?? "Plain";
  const limit = mode === "puzzle" ? 2 : 4;
  const padDisabled = cooldown > 0;
  const night = paper === "night";

  return (
    <div
      ref={rootRef}
      className="desk-root"
      tabIndex={-1}
      role="application"
      aria-label="Paperhold drawing desk"
      data-testid="desk"
    >
      <header className="topbar" inert={mode !== "play" ? true : undefined}>
        <div>
          <h1 className="font-display text-2xl leading-none font-semibold tracking-tight">Paperhold</h1>
          <p className="mt-1 text-sm font-bold text-muted">
            {mode === "open" ? "Door open" : "Locked · keys stay inside"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="icon-btn"
            aria-label="Undo"
            disabled={!canUndo || mode !== "play"}
            onClick={() => sessionRef.current?.undo()}
          >
            <Undo2 />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Redo"
            disabled={!canRedo || mode !== "play"}
            onClick={() => sessionRef.current?.redo()}
          >
            <Redo2 />
          </button>
          <button type="button" className="parent-btn" data-testid="parent-door" onClick={openDoor}>
            <LockKeyhole />
            Parent
          </button>
        </div>
      </header>

      <div ref={stageRef} className="stage" data-testid="stage" data-paper={paper} inert={mode !== "play" ? true : undefined}>
        <canvas ref={paperRef} aria-hidden />
        <canvas ref={drawRef} aria-hidden />
        <canvas
          ref={textRef}
          aria-label="Drawing canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        {tool === "type" && mode === "play" ? (
          <span className="caret" style={{ left: caret.x, top: caret.y, height: fontPx }} />
        ) : null}
        {tool === "type" && mode === "play" ? (
          <div className="key-overlay">
            <LetterKeys
              disabled={false}
              onChar={(char) => sessionRef.current?.typeChar(char, swatch, size)}
              onBack={() => sessionRef.current?.backspace()}
              onEnter={() => sessionRef.current?.newline()}
            />
          </div>
        ) : null}
      </div>

      <footer className="dock" inert={mode !== "play" ? true : undefined}>
        <div className="tool-row" role="toolbar" aria-label="Tools">
          {TOOLS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className="tool"
                aria-pressed={tool === item.id}
                aria-label={item.label}
                data-testid={`tool-${item.id}`}
                onClick={() => setTool(item.id)}
              >
                <Icon />
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="swatch-row" role="toolbar" aria-label="Colors">
          {SWATCHES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === "rainbow" ? "swatch swatch-rainbow" : "swatch"}
              style={item.id === "rainbow" ? undefined : { background: item.color }}
              aria-label={item.label}
              aria-pressed={swatch === item.id}
              onClick={() => setSwatch(item.id)}
            />
          ))}
        </div>
        <div className="aux-row">
          <button type="button" className="chip" onClick={cyclePaper} aria-label={`Paper ${paperLabel}`}>
            {paperLabel}
          </button>
          {tool === "stamp" ? (
            <div className="flex gap-1">
              {STAMP_META.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="icon-btn"
                    aria-label={item.label}
                    aria-pressed={stamp === item.id}
                    onClick={() => setStamp(item.id)}
                  >
                    <Icon />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex gap-1" role="toolbar" aria-label="Size">
              {SIZES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="size-dot"
                  aria-label={item.label}
                  aria-pressed={size === item.id}
                  onClick={() => chooseSize(item.id)}
                >
                  <i style={{ width: item.dot, height: item.dot }} />
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="chip"
            aria-label={clearArmed ? "Confirm erase" : "Erase drawing"}
            onClick={() => {
              if (!clearArmed) {
                setClearArmed(true);
                return;
              }
              setClearArmed(false);
              sessionRef.current?.clear();
            }}
          >
            <span className="inline-flex items-center gap-1">
              <Trash2 className="h-4 w-4" />
              {clearArmed ? "Sure?" : "Clear"}
            </span>
          </button>
        </div>
        {night ? <p className="sr-only">Night paper</p> : null}
      </footer>

      {mode !== "play" ? (
        <div className="gate" role="dialog" aria-modal="true" aria-label="Parent door">
          <div className={`gate-card ${shake ? "shake" : ""}`}>
            {mode === "open" ? (
              <OpenPanel
                hasCode={hasCode}
                message={message}
                onLock={() => {
                  setMessage("");
                  setMode("play");
                }}
                onSet={() => {
                  setEntry("");
                  setMessage("");
                  setMode("set");
                }}
                onClearCode={() => {
                  pinRef.current = "";
                  writePin("");
                  setHasCode(false);
                  setMessage("Parent code removed. The door uses a puzzle again.");
                }}
              />
            ) : null}

            {mode === "pin" ? (
              <>
                <GateTitle
                  kicker="Parent door"
                  title="Type your 4-number code"
                  body="This is the only way out. A wrong code keeps the desk locked."
                />
                <Dots count={4} filled={entry.length} />
                <p className="min-h-6 text-sm font-bold text-muted" role="status">
                  {cooldown > 0 ? `Wait ${cooldown}s` : message}
                </p>
                <NumberPad
                  disabled={padDisabled}
                  onDigit={pushDigit}
                  onBack={() => setEntry((value) => value.slice(0, -1))}
                />
                <button type="button" className="quiet-btn" onClick={keepPlaying}>
                  Keep playing
                </button>
                <button
                  type="button"
                  className="quiet-btn"
                  onClick={() => {
                    const fresh = makeSum();
                    sumRef.current = fresh;
                    setSum(fresh);
                    setEntry("");
                    setMessage("");
                    setMode("puzzle");
                  }}
                >
                  Forgot the code
                </button>
              </>
            ) : null}

            {mode === "puzzle" ? (
              <>
                <GateTitle
                  kicker="Parent door"
                  title="Fill in the sum"
                  body="Only a grown-up should answer this. The desk stays locked until it is right."
                />
                <p className="font-display text-4xl font-semibold tracking-tight" data-testid="sum">
                  {sum.a} + {sum.b}
                </p>
                <Dots count={limit} filled={entry.length} />
                <p className="min-h-6 text-sm font-bold text-muted" role="status">
                  {cooldown > 0 ? `Wait ${cooldown}s` : message}
                </p>
                <NumberPad
                  disabled={padDisabled}
                  onDigit={pushDigit}
                  onBack={() => setEntry((value) => value.slice(0, -1))}
                />
                <button type="button" className="quiet-btn" onClick={keepPlaying}>
                  Keep playing
                </button>
              </>
            ) : null}

            {mode === "word" ? (
              <>
                <GateTitle
                  kicker="One more fill-in"
                  title={`Type ${PARENT_WORD}`}
                  body="Letter by letter. Then the door opens and keys work outside again."
                />
                <div className="word-slots" data-testid="word-slots">
                  {PARENT_WORD.split("").map((letter, index) => (
                    <span key={letter + index}>{word[index] ?? ""}</span>
                  ))}
                </div>
                <p className="min-h-6 text-sm font-bold text-muted" role="status">
                  {cooldown > 0 ? `Wait ${cooldown}s` : message}
                </p>
                <LetterKeys
                  disabled={padDisabled}
                  onChar={(char) =>
                    setWord((value) => (value + char).toUpperCase().slice(0, PARENT_WORD.length))
                  }
                  onBack={() => setWord((value) => value.slice(0, -1))}
                  onEnter={submitWord}
                />
                <button
                  type="button"
                  className="primary-btn"
                  data-testid="open-door"
                  disabled={word.length < PARENT_WORD.length || padDisabled}
                  onClick={submitWord}
                >
                  Open door
                </button>
                <button type="button" className="quiet-btn" onClick={keepPlaying}>
                  Keep playing
                </button>
              </>
            ) : null}

            {mode === "set" || mode === "confirm" ? (
              <>
                <GateTitle
                  kicker="Parent code"
                  title={mode === "set" ? "Choose 4 numbers" : "Type the same code again"}
                  body="Next time, the door asks for this code instead of a puzzle."
                />
                <Dots count={4} filled={entry.length} />
                <p className="min-h-6 text-sm font-bold text-muted" role="status">
                  {message}
                </p>
                <NumberPad
                  disabled={false}
                  onDigit={pushDigit}
                  onBack={() => setEntry((value) => value.slice(0, -1))}
                />
                <button
                  type="button"
                  className="quiet-btn"
                  onClick={() => {
                    setEntry("");
                    setMode("open");
                  }}
                >
                  Cancel
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function GateTitle({ kicker, title, body }: { kicker: string; title: string; body: string }) {
  return (
    <div>
      <p className="text-xs font-extrabold tracking-widest text-accent uppercase">{kicker}</p>
      <h2 className="font-display mt-1 text-3xl leading-tight font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed font-semibold text-muted">{body}</p>
    </div>
  );
}

function Dots({ count, filled }: { count: number; filled: number }) {
  return (
    <div className="dots" aria-label={`${filled} of ${count} filled`}>
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className={index < filled ? "dot on" : "dot"} />
      ))}
    </div>
  );
}

function NumberPad({
  disabled,
  onDigit,
  onBack,
}: {
  disabled: boolean;
  onDigit: (digit: string) => void;
  onBack: () => void;
}) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"];
  return (
    <div className="numpad">
      {keys.map((key, index) => {
        if (!key) return <span key={`gap-${index}`} />;
        if (key === "back") {
          return (
            <button key="back" type="button" disabled={disabled} aria-label="Delete" onClick={onBack}>
              <Delete />
            </button>
          );
        }
        return (
          <button key={key} type="button" disabled={disabled} onClick={() => onDigit(key)}>
            {key}
          </button>
        );
      })}
    </div>
  );
}

function LetterKeys({
  disabled,
  onChar,
  onBack,
  onEnter,
}: {
  disabled: boolean;
  onChar: (char: string) => void;
  onBack: () => void;
  onEnter: () => void;
}) {
  return (
    <div className="letters" aria-label="Letters">
      {LETTERS.map((row) =>
        row.split("").map((letter) => (
          <button key={letter} type="button" disabled={disabled} onClick={() => onChar(letter)}>
            {letter}
          </button>
        )),
      )}
      <button type="button" disabled={disabled} aria-label="Backspace" onClick={onBack}>
        <Delete className="mx-auto h-4 w-4" />
      </button>
      <button type="button" disabled={disabled} aria-label="New line" onClick={onEnter}>
        <CornerDownLeft className="mx-auto h-4 w-4" />
      </button>
      <button type="button" className="wide" disabled={disabled} onClick={() => onChar(" ")}>
        space
      </button>
    </div>
  );
}

function OpenPanel({
  hasCode,
  message,
  onLock,
  onSet,
  onClearCode,
}: {
  hasCode: boolean;
  message: string;
  onLock: () => void;
  onSet: () => void;
  onClearCode: () => void;
}) {
  return (
    <>
      <div>
        <p className="text-xs font-extrabold tracking-widest text-accent uppercase">Door is open</p>
        <h2 className="font-display mt-1 text-3xl leading-tight font-semibold tracking-tight">
          You can leave now
        </h2>
        <p className="mt-2 text-sm leading-relaxed font-semibold text-muted">
          Keys are no longer trapped. Close this page when you are done, or lock the desk again for your
          child.
        </p>
      </div>
      <p className="inline-flex items-center gap-2 text-sm font-extrabold">
        <LockOpen className="h-4 w-4" />
        {hasCode ? "A parent code is set." : "No parent code yet. The door uses a sum plus a word."}
      </p>
      <p className="min-h-6 text-sm font-bold text-muted" role="status">
        {message}
      </p>
      <button type="button" className="primary-btn" onClick={onLock}>
        <LockKeyhole />
        Lock the desk again
      </button>
      <button type="button" className="quiet-btn" onClick={onSet}>
        {hasCode ? "Change parent code" : "Set a parent code"}
      </button>
      {hasCode ? (
        <button type="button" className="quiet-btn" onClick={onClearCode}>
          Remove parent code
        </button>
      ) : null}
    </>
  );
}
