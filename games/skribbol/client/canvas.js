/**
 * Wiederverwendbare HTML5 Canvas Draw-Engine (Desktop + Touch + Live-Sync).
 * Unterstützt sowohl lokales Parallel-Malen (Draw-Battle, Stille Post, Blur-Kopie)
 * als auch Echtzeit-Streaming für 1 oder mehrere gleichzeitige Maler (Klassisch, Duo/Team).
 */

export const FULL_PALETTE = [
  "#111827", "#ffffff", "#9ca3af", "#ef4444", "#f97316", "#facc15",
  "#22c55e", "#10b981", "#06b6d4", "#3b82f6", "#6366f1", "#a855f7",
  "#ec4899", "#92400e", "#fca5a5", "#fde68a",
];

export class DrawCanvas {
  constructor(canvasEl, noticeEl, { onLocalOp = null } = {}) {
    this.display = canvasEl;
    this.dctx = canvasEl.getContext("2d", { willReadFrequently: true });
    this.noticeEl = noticeEl;
    this.onLocalOp = onLocalOp;

    this.width = canvasEl.width;
    this.height = canvasEl.height;

    this.master = document.createElement("canvas");
    this.master.width = this.width;
    this.master.height = this.height;
    this.mctx = this.master.getContext("2d", { willReadFrequently: true });

    this.tool = "pen";
    this.color = "#111827";
    this.size = 10;
    this.mutators = new Set();

    this.drawing = false;
    this.locked = false;
    this.liveMode = false;
    this.oneStrokeUsed = false;
    this.lastPt = null;
    this.history = [];
    this.redoStack = [];
    this._fadeTimer = null;

    this._bindEvents();
    this.reset([], false);
  }

  reset(mutators = [], liveMode = false) {
    this.mutators = new Set(mutators || []);
    this.liveMode = liveMode;
    this.locked = false;
    this.oneStrokeUsed = false;
    this.drawing = false;
    this.lastPt = null;
    this.history = [];
    this.redoStack = [];
    this._stopFadeLoop();

    this._fillWhite(this.mctx);
    this._fillWhite(this.dctx);
    this._pushHistory();
    this._updateNotice();

    if (this.mutators.has("fading_ink")) {
      this._startFadeLoop();
    }
  }

  setLocked(flag, message = "") {
    this.locked = flag;
    if (flag) this.drawing = false;
    this._updateNotice(message);
  }

  setTool(tool) {
    this.tool = tool;
  }

  setColor(color) {
    this.color = color;
    if (this.tool === "eraser") this.tool = "pen";
  }

  setSize(size) {
    this.size = size;
  }

  getActivePalette() {
    if (!this.mutators.has("limited_palette")) return FULL_PALETTE;
    const pool = FULL_PALETTE.filter((c) => c !== "#ffffff");
    const picked = [];
    const copy = [...pool];
    while (picked.length < 4 && copy.length) {
      const idx = Math.floor(Math.random() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    return picked;
  }

  clear(emit = true) {
    if (emit && (this.locked || (this.mutators.has("one_stroke") && this.oneStrokeUsed))) return;
    this._fillWhite(this.mctx);
    this._fillWhite(this.dctx);
    this._pushHistory();
    if (emit && this.liveMode && this.onLocalOp) {
      this.onLocalOp({ k: "clear" });
    }
  }

  undo() {
    if (this.locked || this.liveMode || this.mutators.has("one_stroke") || this.history.length <= 1) return;
    const current = this.history.pop();
    this.redoStack.push(current);
    const prev = this.history[this.history.length - 1];
    this.mctx.putImageData(prev, 0, 0);
    if (!this.mutators.has("blind") && !this.mutators.has("fading_ink")) {
      this.dctx.putImageData(prev, 0, 0);
    }
  }

  redo() {
    if (this.locked || this.liveMode || this.mutators.has("one_stroke") || this.redoStack.length === 0) return;
    const next = this.redoStack.pop();
    this.history.push(next);
    this.mctx.putImageData(next, 0, 0);
    if (!this.mutators.has("blind") && !this.mutators.has("fading_ink")) {
      this.dctx.putImageData(next, 0, 0);
    }
  }

  applyRemoteOp(op) {
    if (!op || !op.k) return;
    if (op.k === "clear") {
      this._fillWhite(this.mctx);
      this._fillWhite(this.dctx);
      return;
    }
    if (op.k === "seg") {
      const from = { x: op.x0, y: op.y0 };
      const to = { x: op.x1, y: op.y1 };
      this._drawSegment(this.mctx, from, to, op.c, op.s);
      // Remote-Striche sind immer sichtbar (z. B. für Rater oder Co-Maler)
      this._drawSegment(this.dctx, from, to, op.c, op.s);
    } else if (op.k === "fill") {
      this._floodFill(op.x, op.y, op.c, false);
    }
  }

  replayOps(ops) {
    this._fillWhite(this.mctx);
    this._fillWhite(this.dctx);
    for (const op of ops || []) {
      this.applyRemoteOp(op);
    }
  }

  exportDataUrl() {
    return this.master.toDataURL("image/png");
  }

  _fillWhite(ctx) {
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.restore();
  }

  _pushHistory() {
    if (this.liveMode) return;
    this.history.push(this.mctx.getImageData(0, 0, this.width, this.height));
    if (this.history.length > 25) this.history.shift();
    this.redoStack = [];
  }

  _updateNotice(overrideMsg = "") {
    if (!this.noticeEl) return;
    if (overrideMsg) {
      this.noticeEl.textContent = overrideMsg;
      this.noticeEl.className = "canvas-notice locked";
      return;
    }
    if (!this.locked && this.mutators.has("one_stroke") && this.oneStrokeUsed) {
      this.noticeEl.textContent = "Ein-Strich-Pflicht erfüllt.";
      this.noticeEl.className = "canvas-notice locked";
      return;
    }
    if (!this.locked && this.mutators.has("blind")) {
      this.noticeEl.textContent = "Blinder Stift aktiv – deine Striche werden unsichtbar aufgenommen.";
      this.noticeEl.className = "canvas-notice";
      return;
    }
    this.noticeEl.className = "canvas-notice hidden";
  }

  _startFadeLoop() {
    this._stopFadeLoop();
    this._fadeTimer = setInterval(() => {
      if (!this.locked && this.mutators.has("fading_ink") && !this.mutators.has("blind")) {
        this.dctx.save();
        this.dctx.fillStyle = "rgba(255, 255, 255, 0.08)";
        this.dctx.fillRect(0, 0, this.width, this.height);
        this.dctx.restore();
      }
    }, 120);
  }

  _stopFadeLoop() {
    if (this._fadeTimer) {
      clearInterval(this._fadeTimer);
      this._fadeTimer = null;
    }
  }

  _getPoint(e) {
    const rect = this.display.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.width,
      y: ((e.clientY - rect.top) / rect.height) * this.height,
    };
  }

  _drawSegment(ctx, from, to, color, size) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  _floodFill(startX, startY, fillHex, isLocal = true) {
    const x0 = Math.floor(startX);
    const y0 = Math.floor(startY);
    if (x0 < 0 || y0 < 0 || x0 >= this.width || y0 >= this.height) return;

    const img = this.mctx.getImageData(0, 0, this.width, this.height);
    const data = img.data;
    const idx0 = (y0 * this.width + x0) * 4;
    const sr = data[idx0], sg = data[idx0 + 1], sb = data[idx0 + 2];

    const fr = parseInt(fillHex.slice(1, 3), 16);
    const fg = parseInt(fillHex.slice(3, 5), 16);
    const fb = parseInt(fillHex.slice(5, 7), 16);
    if (Math.abs(sr - fr) < 8 && Math.abs(sg - fg) < 8 && Math.abs(sb - fb) < 8) return;

    const tol = 32;
    const visited = new Uint8Array(this.width * this.height);
    const stack = [x0, y0];

    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      const pos = y * this.width + x;
      if (visited[pos]) continue;
      const i = pos * 4;
      if (
        Math.abs(data[i] - sr) > tol ||
        Math.abs(data[i + 1] - sg) > tol ||
        Math.abs(data[i + 2] - sb) > tol
      ) {
        continue;
      }
      visited[pos] = 1;
      data[i] = fr;
      data[i + 1] = fg;
      data[i + 2] = fb;
      data[i + 3] = 255;

      if (x > 0) stack.push(x - 1, y);
      if (x + 1 < this.width) stack.push(x + 1, y);
      if (y > 0) stack.push(x, y - 1);
      if (y + 1 < this.height) stack.push(x, y + 1);
    }

    this.mctx.putImageData(img, 0, 0);
    if (!isLocal || !this.mutators.has("blind")) {
      this.dctx.putImageData(img, 0, 0);
    }
    if (isLocal) {
      this._pushHistory();
      if (this.liveMode && this.onLocalOp) {
        this.onLocalOp({ k: "fill", x: x0, y: y0, c: fillHex });
      }
    }
  }

  _bindEvents() {
    this.display.addEventListener("pointerdown", (e) => {
      if (this.locked) return;
      if (this.mutators.has("one_stroke") && this.oneStrokeUsed) return;
      e.preventDefault();
      this.display.setPointerCapture(e.pointerId);
      const pt = this._getPoint(e);

      if (this.tool === "fill") {
        this._floodFill(pt.x, pt.y, this.color, true);
        if (this.mutators.has("one_stroke")) {
          this.oneStrokeUsed = true;
          this._updateNotice();
        }
        if (this.liveMode && this.onLocalOp) {
          this.onLocalOp({ k: "stroke_end" });
        }
        return;
      }

      this.drawing = true;
      this.lastPt = pt;
      const col = this.tool === "eraser" ? "#ffffff" : this.color;
      const to = { x: pt.x + 0.1, y: pt.y + 0.1 };
      this._drawSegment(this.mctx, pt, to, col, this.size);
      if (!this.mutators.has("blind")) {
        this._drawSegment(this.dctx, pt, to, col, this.size);
      }
      if (this.liveMode && this.onLocalOp) {
        this.onLocalOp({ k: "seg", x0: pt.x, y0: pt.y, x1: to.x, y1: to.y, c: col, s: this.size });
      }
    });

    this.display.addEventListener("pointermove", (e) => {
      if (!this.drawing || this.locked) return;
      e.preventDefault();
      const pt = this._getPoint(e);
      const col = this.tool === "eraser" ? "#ffffff" : this.color;
      this._drawSegment(this.mctx, this.lastPt, pt, col, this.size);
      if (!this.mutators.has("blind")) {
        this._drawSegment(this.dctx, this.lastPt, pt, col, this.size);
      }
      if (this.liveMode && this.onLocalOp) {
        this.onLocalOp({ k: "seg", x0: this.lastPt.x, y0: this.lastPt.y, x1: pt.x, y1: pt.y, c: col, s: this.size });
      }
      this.lastPt = pt;
    });

    const endStroke = () => {
      if (!this.drawing) return;
      this.drawing = false;
      this.lastPt = null;
      this._pushHistory();
      if (this.mutators.has("one_stroke")) {
        this.oneStrokeUsed = true;
        this._updateNotice();
      }
      if (this.liveMode && this.onLocalOp) {
        this.onLocalOp({ k: "stroke_end" });
      }
    };

    this.display.addEventListener("pointerup", endStroke);
    this.display.addEventListener("pointercancel", endStroke);
  }
}
