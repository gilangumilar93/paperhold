export const PIN_KEY = "paperhold.pin.v1";
export const ART_KEY = "paperhold.art.v1";
export const PARENT_WORD = "GROWNUP";

export const SWATCHES = [
  { id: "ink", color: "#2c241c", label: "Ink" },
  { id: "coral", color: "#e25b3a", label: "Coral" },
  { id: "gold", color: "#e0a106", label: "Gold" },
  { id: "leaf", color: "#2f8a56", label: "Leaf" },
  { id: "sea", color: "#1f7a86", label: "Sea" },
  { id: "sky", color: "#3a6fbf", label: "Sky" },
  { id: "plum", color: "#7a458c", label: "Plum" },
  { id: "white", color: "#fffaf3", label: "White" },
  { id: "rainbow", color: "rainbow", label: "Rainbow" },
] as const;

export const SIZES = [
  { id: 4, label: "Small", dot: 6 },
  { id: 10, label: "Medium", dot: 12 },
  { id: 22, label: "Large", dot: 20 },
] as const;

export const STAMPS = ["star", "heart", "sun", "flower", "cloud"] as const;

export const PAPERS = [
  { id: "plain", label: "Plain" },
  { id: "lines", label: "Lines" },
  { id: "dots", label: "Dots" },
  { id: "night", label: "Night" },
] as const;

export type SwatchId = (typeof SWATCHES)[number]["id"];
export type ToolId = "pencil" | "marker" | "crayon" | "eraser" | "stamp" | "type";
export type PaperId = (typeof PAPERS)[number]["id"];
export type StampId = (typeof STAMPS)[number];

export type Glyph = {
  x: number;
  y: number;
  ch: string;
  color: string;
  size: number;
  lineX: number;
};

type Point = { x: number; y: number };

type TextSnap = { glyphs: Glyph[]; caret: Point; lineX: number };

type Hist = { draw?: ImageData; text?: TextSnap };

type Hooks = {
  onHistory: (canUndo: boolean, canRedo: boolean) => void;
  onCaret: (caret: Point) => void;
  onPaper: (paper: PaperId) => void;
};

const RAINBOW = [8, 28, 48, 128, 188, 214, 282];

export function makeSum() {
  const a = 20 + Math.floor(Math.random() * 30);
  const b = 20 + Math.floor(Math.random() * 30);
  return { a, b, sum: a + b };
}

function solidColor(id: SwatchId, salt: number) {
  if (id === "rainbow") {
    const hue = RAINBOW[Math.abs(salt) % RAINBOW.length] ?? 8;
    return `hsl(${hue} 72% 42%)`;
  }
  return SWATCHES.find((swatch) => swatch.id === id)?.color ?? "#2c241c";
}

function rainbowAt(dist: number) {
  const hue = (dist * 0.7) % 360;
  return `hsl(${hue} 76% 46%)`;
}

function cloneGlyphs(glyphs: Glyph[]): Glyph[] {
  return glyphs.map((glyph) => ({ ...glyph }));
}

export class DeskSession {
  glyphs: Glyph[] = [];
  caret: Point = { x: 28, y: 28 };
  lineX = 28;
  paperKind: PaperId = "plain";

  private undoStack: Hist[] = [];
  private redoStack: Hist[] = [];
  private pointer: {
    x: number;
    y: number;
    tool: ToolId;
    swatch: SwatchId;
    size: number;
    stamp: StampId;
    dist: number;
  } | null = null;
  private pending: Hist | null = null;
  private touched = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private loadGen = 0;

  constructor(
    private paper: HTMLCanvasElement,
    private draw: HTMLCanvasElement,
    private text: HTMLCanvasElement,
    private hooks: Hooks,
  ) {}

  dispose() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  resize() {
    const parent = this.paper.parentElement;
    if (!parent) return;
    const cssW = parent.clientWidth;
    const cssH = parent.clientHeight;
    if (cssW < 2 || cssH < 2) return;
    const dpr = this.dpr();
    const nextW = Math.round(cssW * dpr);
    const nextH = Math.round(cssH * dpr);
    const changed = this.draw.width !== nextW || this.draw.height !== nextH;
    if (changed) {
      this.scaleInto(this.draw, nextW, nextH);
      this.scaleInto(this.text, nextW, nextH);
      this.paper.width = nextW;
      this.paper.height = nextH;
      this.undoStack = [];
      this.redoStack = [];
      this.emit();
    } else {
      this.applyTransform(this.draw);
      this.applyTransform(this.text);
      this.applyTransform(this.paper);
    }
    this.paintPaper();
  }

  setPaper(kind: PaperId, silent = false) {
    this.paperKind = kind;
    this.paintPaper();
    if (!silent) this.hooks.onPaper(kind);
    this.queueSave();
  }

  restore() {
    try {
      const raw = localStorage.getItem(ART_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as { v?: number; paper?: PaperId; draw?: string; text?: string };
      if (data.paper && PAPERS.some((paper) => paper.id === data.paper)) {
        this.paperKind = data.paper;
        this.paintPaper();
        this.hooks.onPaper(data.paper);
      }
      const gen = ++this.loadGen;
      if (data.draw) this.loadLayer(this.draw, data.draw, gen);
      if (data.text) this.loadLayer(this.text, data.text, gen);
    } catch {
      /* ignore broken saves */
    }
  }

  pointerDown(x: number, y: number, tool: ToolId, swatch: SwatchId, size: number, stamp: StampId) {
    this.pointer = { x, y, tool, swatch, size, stamp, dist: 0 };
    if (tool === "type") {
      this.caret = { x, y };
      this.lineX = x;
      this.hooks.onCaret({ ...this.caret });
      return;
    }
    this.pending = {
      draw: this.snapshot(this.draw),
      text:
        tool === "eraser"
          ? { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX }
          : undefined,
    };
    if (tool === "stamp") {
      this.paintStamp(x, y, stamp, swatch, size);
      return;
    }
    this.paintDot(x, y, tool, swatch, size);
    if (tool === "eraser") this.eraseNear(x, y, size * 2.8);
  }

  pointerMove(x: number, y: number) {
    const pointer = this.pointer;
    if (!pointer || pointer.tool === "type") return;
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    if (dx * dx + dy * dy < 1) return;
    if (pointer.tool === "stamp") {
      if (Math.hypot(dx, dy) < 36) return;
      this.paintStamp(x, y, pointer.stamp, pointer.swatch, pointer.size);
      pointer.x = x;
      pointer.y = y;
      return;
    }
    const dist = pointer.dist + Math.hypot(dx, dy);
    this.paintSegment(pointer.x, pointer.y, x, y, pointer.tool, pointer.swatch, pointer.size, dist);
    pointer.dist = dist;
    pointer.x = x;
    pointer.y = y;
    if (pointer.tool === "eraser") this.eraseNear(x, y, pointer.size * 2.8);
  }

  pointerUp() {
    if (this.pending) {
      this.pushHist(this.pending);
      this.pending = null;
      this.touched = true;
      this.emit();
      this.queueSave();
    }
    this.pointer = null;
  }

  typeChar(ch: string, swatch: SwatchId, size: number) {
    if (ch.length !== 1) return;
    const { w, h } = this.cssSize(this.text);
    const px = this.fontPx(size);
    if (this.caret.y > h - px - 12) {
      this.caret = { x: 28, y: 28 };
      this.lineX = 28;
    }
    this.pushHist({
      text: { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX },
    });
    const color = solidColor(swatch, this.glyphs.length * 3);
    const width = ch === " " ? px * 0.38 : this.measure(ch, size);
    this.glyphs.push({
      x: this.caret.x,
      y: this.caret.y,
      ch,
      color,
      size,
      lineX: this.lineX,
    });
    this.caret.x += width + 1;
    if (this.caret.x > w - 20) {
      this.caret.x = this.lineX;
      this.caret.y += px * 1.18;
    }
    this.afterText();
  }

  newline() {
    const px = this.fontPx(10);
    const last = this.glyphs.at(-1);
    const step = last ? this.fontPx(last.size) * 1.18 : px * 1.18;
    this.pushHist({
      text: { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX },
    });
    this.glyphs.push({
      x: this.caret.x,
      y: this.caret.y,
      ch: "\n",
      color: "transparent",
      size: last?.size ?? 10,
      lineX: this.lineX,
    });
    this.caret = { x: this.lineX, y: this.caret.y + step };
    this.afterText();
  }

  backspace() {
    const last = this.glyphs.at(-1);
    if (!last) return;
    this.pushHist({
      text: { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX },
    });
    this.glyphs.pop();
    this.caret = { x: last.x, y: last.y };
    this.lineX = last.lineX;
    this.afterText();
  }

  undo() {
    this.step(this.undoStack, this.redoStack);
  }

  redo() {
    this.step(this.redoStack, this.undoStack);
  }

  clear() {
    this.pushHist({
      draw: this.snapshot(this.draw),
      text: { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX },
    });
    this.wipe(this.draw);
    this.glyphs = [];
    this.caret = { x: 28, y: 28 };
    this.lineX = 28;
    this.redrawText();
    this.touched = true;
    this.hooks.onCaret({ ...this.caret });
    this.emit();
    this.queueSave();
  }

  private step(from: Hist[], to: Hist[]) {
    const item = from.pop();
    if (!item) return;
    const back: Hist = {};
    if (item.draw) {
      back.draw = this.snapshot(this.draw);
      this.put(this.draw, item.draw);
    }
    if (item.text) {
      back.text = { glyphs: cloneGlyphs(this.glyphs), caret: { ...this.caret }, lineX: this.lineX };
      this.glyphs = item.text.glyphs;
      this.caret = { ...item.text.caret };
      this.lineX = item.text.lineX;
      this.redrawText();
      this.hooks.onCaret({ ...this.caret });
    }
    to.push(back);
    this.touched = true;
    this.emit();
    this.queueSave();
  }

  private afterText() {
    this.redrawText();
    this.touched = true;
    this.hooks.onCaret({ ...this.caret });
    this.emit();
    this.queueSave();
  }

  private eraseNear(x: number, y: number, radius: number) {
    const next = this.glyphs.filter((glyph) => {
      if (glyph.ch === "\n" || glyph.ch === " ") return true;
      const px = this.fontPx(glyph.size);
      const cx = glyph.x + px * 0.25;
      const cy = glyph.y + px * 0.45;
      return Math.hypot(cx - x, cy - y) > radius + px * 0.45;
    });
    if (next.length === this.glyphs.length) return;
    this.glyphs = next;
    this.redrawText();
  }

  private paintDot(x: number, y: number, tool: ToolId, swatch: SwatchId, size: number) {
    const ctx = this.ink();
    const width = this.lineWidth(tool, size);
    ctx.save();
    if (tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalAlpha = tool === "marker" ? 0.45 : tool === "crayon" ? 0.7 : 1;
      ctx.fillStyle = swatch === "rainbow" ? rainbowAt(0) : solidColor(swatch, 0);
    }
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.8, width / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private paintSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    tool: ToolId,
    swatch: SwatchId,
    size: number,
    dist: number,
  ) {
    const ctx = this.ink();
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
      ctx.lineWidth = this.lineWidth(tool, size);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (tool === "crayon") {
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = this.lineWidth(tool, size);
      for (let i = 0; i < 3; i += 1) {
        const jx = (Math.random() - 0.5) * size * 0.35;
        const jy = (Math.random() - 0.5) * size * 0.35;
        ctx.strokeStyle = swatch === "rainbow" ? rainbowAt(dist + i * 18) : solidColor(swatch, i);
        ctx.beginPath();
        ctx.moveTo(x0 + jx, y0 + jy);
        ctx.lineTo(x1 + jx, y1 + jy);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    ctx.globalAlpha = tool === "marker" ? 0.38 : 1;
    ctx.lineWidth = this.lineWidth(tool, size);
    ctx.strokeStyle = swatch === "rainbow" ? rainbowAt(dist) : solidColor(swatch, 0);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  private paintStamp(x: number, y: number, stamp: StampId, swatch: SwatchId, size: number) {
    const ctx = this.ink();
    const radius = 16 + size * 1.35;
    const color = solidColor(swatch, Math.round(x + y));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((Math.random() - 0.5) * 0.35);
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(42,34,27,0.25)";
    ctx.lineWidth = 1.5;
    if (stamp === "star") this.star(ctx, radius);
    else if (stamp === "heart") this.heart(ctx, radius);
    else if (stamp === "sun") this.sun(ctx, radius);
    else if (stamp === "flower") this.flower(ctx, radius);
    else this.cloud(ctx, radius);
    ctx.restore();
  }

  private star(ctx: CanvasRenderingContext2D, radius: number) {
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? radius : radius * 0.42;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  private heart(ctx: CanvasRenderingContext2D, radius: number) {
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.72);
    ctx.bezierCurveTo(-radius * 1.15, radius * 0.05, -radius * 0.7, -radius * 0.95, 0, -radius * 0.28);
    ctx.bezierCurveTo(radius * 0.7, -radius * 0.95, radius * 1.15, radius * 0.05, 0, radius * 0.72);
    ctx.closePath();
    ctx.fill();
  }

  private sun(ctx: CanvasRenderingContext2D, radius: number) {
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = Math.max(3, radius * 0.12);
    ctx.lineCap = "round";
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * radius * 0.68, Math.sin(angle) * radius * 0.68);
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      ctx.stroke();
    }
  }

  private flower(ctx: CanvasRenderingContext2D, radius: number) {
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        Math.cos(angle) * radius * 0.42,
        Math.sin(angle) * radius * 0.42,
        radius * 0.28,
        radius * 0.42,
        angle,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.beginPath();
    ctx.fillStyle = "#fff8ee";
    ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  private cloud(ctx: CanvasRenderingContext2D, radius: number) {
    const puffs = [
      [-radius * 0.38, radius * 0.08, radius * 0.38],
      [0, -radius * 0.12, radius * 0.48],
      [radius * 0.4, radius * 0.08, radius * 0.36],
    ];
    for (const [px, py, r] of puffs) {
      ctx.beginPath();
      ctx.arc(px ?? 0, py ?? 0, r ?? radius * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private lineWidth(tool: ToolId, size: number) {
    if (tool === "marker") return size * 2.15;
    if (tool === "crayon") return size * 1.35;
    if (tool === "eraser") return size * 2.5;
    return Math.max(1.6, size * 0.72);
  }

  private redrawText() {
    const ctx = this.text.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = this.cssSize(this.text);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    for (const glyph of this.glyphs) {
      if (glyph.ch === "\n" || glyph.ch === " ") continue;
      ctx.font = `800 ${this.fontPx(glyph.size)}px Nunito, ui-rounded, sans-serif`;
      ctx.fillStyle = glyph.color;
      ctx.fillText(glyph.ch, glyph.x, glyph.y);
    }
  }

  private measure(ch: string, size: number) {
    const ctx = this.text.getContext("2d");
    if (!ctx) return this.fontPx(size) * 0.6;
    ctx.font = `800 ${this.fontPx(size)}px Nunito, ui-rounded, sans-serif`;
    return ctx.measureText(ch).width;
  }

  private fontPx(size: number) {
    return Math.round(size * 3.05 + 8);
  }

  private paintPaper() {
    const ctx = this.paper.getContext("2d");
    if (!ctx) return;
    const { w, h, dpr } = this.cssSize(this.paper);
    const night = this.paperKind === "night";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = night ? "#1b1714" : "#f7f1e6";
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = night ? 0.18 : 0.22;
    ctx.fillStyle = night ? "#000000" : "#c8b496";
    for (let i = 0; i < 90; i += 1) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.3, 1.3);
    }
    ctx.globalAlpha = 1;
    if (this.paperKind === "lines" || night) {
      ctx.strokeStyle = night ? "rgba(255,244,230,0.08)" : "rgba(176, 132, 90, 0.38)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = 40; y < h; y += 32) {
        ctx.moveTo(18, y);
        ctx.lineTo(w - 18, y);
      }
      ctx.stroke();
    }
    if (this.paperKind === "dots") {
      ctx.fillStyle = "rgba(150, 112, 74, 0.45)";
      for (let y = 22; y < h; y += 24) {
        for (let x = 18; x < w; x += 24) {
          ctx.beginPath();
          ctx.arc(x, y, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.fillStyle = night ? "rgba(232, 214, 190, 0.34)" : "rgba(120, 92, 64, 0.42)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "680 28px Fraunces, Palatino, serif";
    ctx.fillText("Draw or type", w / 2, h / 2 - 16);
    ctx.font = "700 15px Nunito, ui-rounded, sans-serif";
    ctx.fillStyle = night ? "rgba(232, 214, 190, 0.28)" : "rgba(120, 92, 64, 0.36)";
    ctx.fillText("Keys stay on this desk", w / 2, h / 2 + 18);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  private ink() {
    const ctx = this.draw.getContext("2d");
    if (!ctx) throw new Error("canvas");
    const dpr = this.dpr();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  private pushHist(item: Hist) {
    this.undoStack.push(item);
    if (this.undoStack.length > 8) this.undoStack.shift();
    this.redoStack = [];
  }

  private emit() {
    this.hooks.onHistory(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  private queueSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 350);
  }

  private save() {
    try {
      const payload = {
        v: 1,
        paper: this.paperKind,
        draw: this.draw.toDataURL("image/png"),
        text: this.text.toDataURL("image/png"),
      };
      localStorage.setItem(ART_KEY, JSON.stringify(payload));
    } catch {
      /* quota */
    }
  }

  private loadLayer(canvas: HTMLCanvasElement, url: string, gen: number) {
    const image = new Image();
    image.onload = () => {
      if (gen !== this.loadGen || this.touched || canvas.width < 2) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    };
    image.src = url;
  }

  private snapshot(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    if (canvas.width < 1 || canvas.height < 1) return new ImageData(1, 1);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    ctx.restore();
    return data;
  }

  private put(canvas: HTMLCanvasElement, data: ImageData) {
    if (data.width !== canvas.width || data.height !== canvas.height) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.putImageData(data, 0, 0);
    ctx.restore();
  }

  private wipe(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  private scaleInto(canvas: HTMLCanvasElement, width: number, height: number) {
    const prev = document.createElement("canvas");
    prev.width = canvas.width;
    prev.height = canvas.height;
    if (canvas.width > 0 && canvas.height > 0) {
      prev.getContext("2d")?.drawImage(canvas, 0, 0);
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (prev.width > 0 && prev.height > 0) ctx.drawImage(prev, 0, 0, width, height);
  }

  private applyTransform(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    ctx?.setTransform(this.dpr(), 0, 0, this.dpr(), 0, 0);
  }

  private cssSize(canvas: HTMLCanvasElement) {
    const dpr = this.dpr();
    return { w: canvas.width / dpr, h: canvas.height / dpr, dpr };
  }

  private dpr() {
    return Math.min(window.devicePixelRatio || 1, 2);
  }
}
