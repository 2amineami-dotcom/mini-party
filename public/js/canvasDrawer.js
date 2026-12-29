const PALETTE = [
  "#1e293b", "#ffffff", "#ef4444", "#f97316",
  "#facc15", "#84cc16", "#22c55e", "#14b8a6",
  "#06b6d4", "#3b82f6", "#6366f1", "#8b5cf6",
  "#d946ef", "#ec4899", "#92400e", "#fca5a5",
  "#fde68a", "#94a3b8"
];

const PAPER_BG = "#fffdf7";

export class CanvasDrawer {
  constructor(canvas, paletteContainer, toolbarRoot = document) {
    this.canvas = canvas;
    this.toolbarRoot = toolbarRoot;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    this.tool = "brush"; // brush | line | rect | circle | fill | eraser
    this.color = "#1e293b";
    this.size = 10;
    this.drawing = false;
    this.startX = 0;
    this.startY = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.shapeSnapshot = null;
    this.history = [];
    this.redoStack = [];

    this.initPalette(paletteContainer);
    this.bindEvents();
    this.clear(false);
  }

  initPalette(container) {
    if (!container) return;
    container.innerHTML = "";
    PALETTE.forEach((hex, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "color-swatch" + (idx === 0 ? " active" : "");
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener("click", () => {
        this.color = hex;
        if (this.tool === "eraser") this.setTool("brush");
        container.querySelectorAll(".color-swatch").forEach((el) => el.classList.remove("active"));
        btn.classList.add("active");
      });
      container.appendChild(btn);
    });
  }

  setTool(tool) {
    this.tool = tool;
    this.toolbarRoot.querySelectorAll(".tool-btn[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === tool);
    });
  }

  setSize(size) {
    this.size = Number(size) || 10;
    this.toolbarRoot.querySelectorAll(".size-btn[data-size]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.size) === this.size);
    });
  }

  getCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  saveSnapshot() {
    if (this.history.length >= 25) this.history.shift();
    this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    this.redoStack = [];
  }

  undo() {
    if (this.history.length === 0) return;
    this.redoStack.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    const prev = this.history.pop();
    this.ctx.putImageData(prev, 0, 0);
  }

  redo() {
    if (this.redoStack.length === 0) return;
    this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    const next = this.redoStack.pop();
    this.ctx.putImageData(next, 0, 0);
  }

  clear(recordHistory = true) {
    if (recordHistory) this.saveSnapshot();
    this.ctx.fillStyle = PAPER_BG;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!recordHistory) {
      this.history = [];
      this.redoStack = [];
    }
  }

  bindEvents() {
    this.canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      const { x, y } = this.getCoords(e);

      if (this.tool === "fill") {
        this.saveSnapshot();
        this.floodFill(Math.floor(x), Math.floor(y), this.color);
        return;
      }

      this.saveSnapshot();
      this.drawing = true;
      this.startX = x;
      this.startY = y;
      this.lastX = x;
      this.lastY = y;

      if (this.tool === "line" || this.tool === "rect" || this.tool === "circle") {
        this.shapeSnapshot = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
      } else {
        this.drawDot(x, y);
      }
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.drawing) return;
      e.preventDefault();
      const { x, y } = this.getCoords(e);

      if (this.tool === "line" || this.tool === "rect" || this.tool === "circle") {
        if (this.shapeSnapshot) {
          this.ctx.putImageData(this.shapeSnapshot, 0, 0);
        }
        this.drawShape(this.startX, this.startY, x, y);
      } else {
        this.drawLine(this.lastX, this.lastY, x, y);
        this.lastX = x;
        this.lastY = y;
      }
    });

    const stop = () => {
      this.drawing = false;
      this.shapeSnapshot = null;
    };
    this.canvas.addEventListener("pointerup", stop);
    this.canvas.addEventListener("pointercancel", stop);
  }

  drawDot(x, y) {
    this.ctx.beginPath();
    this.ctx.fillStyle = this.tool === "eraser" ? PAPER_BG : this.color;
    this.ctx.arc(x, y, this.size / 2, 0, Math.PI * 2);
    this.ctx.fill();
  }

  drawLine(x1, y1, x2, y2) {
    this.ctx.beginPath();
    this.ctx.strokeStyle = this.tool === "eraser" ? PAPER_BG : this.color;
    this.ctx.lineWidth = this.size;
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
  }

  drawShape(x1, y1, x2, y2) {
    this.ctx.beginPath();
    this.ctx.strokeStyle = this.color;
    this.ctx.lineWidth = this.size;
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";

    if (this.tool === "line") {
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
    } else if (this.tool === "rect") {
      this.ctx.rect(x1, y1, x2 - x1, y2 - y1);
    } else if (this.tool === "circle") {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      this.ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    }
    this.ctx.stroke();
  }

  hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  // Flood fill optimisé avec Int32Array (ultra rapide, zéro lag sur téléphone)
  floodFill(startX, startY, fillHex) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (startX < 0 || startX >= width || startY < 0 || startY >= height) return;

    const img = this.ctx.getImageData(0, 0, width, height);
    const data = img.data;
    const [fr, fg, fb] = this.hexToRgb(fillHex);

    const startIdx = (startY * width + startX) * 4;
    const sr = data[startIdx];
    const sg = data[startIdx + 1];
    const sb = data[startIdx + 2];

    if (Math.abs(sr - fr) <= 4 && Math.abs(sg - fg) <= 4 && Math.abs(sb - fb) <= 4) return;

    const tolerance = 36;
    const total = width * height;
    const visited = new Uint8Array(total);
    const stack = new Int32Array(total);
    let top = 0;
    stack[top++] = startY * width + startX;

    while (top > 0) {
      const pos = stack[--top];
      if (visited[pos]) continue;
      const idx = pos * 4;
      if (
        Math.abs(data[idx] - sr) > tolerance ||
        Math.abs(data[idx + 1] - sg) > tolerance ||
        Math.abs(data[idx + 2] - sb) > tolerance
      ) {
        continue;
      }

      visited[pos] = 1;
      data[idx] = fr;
      data[idx + 1] = fg;
      data[idx + 2] = fb;
      data[idx + 3] = 255;

      const x = pos % width;
      const y = (pos - x) / width;
      if (x > 0 && !visited[pos - 1]) stack[top++] = pos - 1;
      if (x < width - 1 && !visited[pos + 1]) stack[top++] = pos + 1;
      if (y > 0 && !visited[pos - width]) stack[top++] = pos - width;
      if (y < height - 1 && !visited[pos + width]) stack[top++] = pos + width;
    }

    this.ctx.putImageData(img, 0, 0);
  }

  // Export compressé WebP/JPEG (~30 KB au lieu de 500 KB -> zéro lag sur 4G !)
  exportDataUrl() {
    const webp = this.canvas.toDataURL("image/webp", 0.82);
    if (webp.startsWith("data:image/webp;base64,")) {
      return webp;
    }
    return this.canvas.toDataURL("image/jpeg", 0.85);
  }
}
