const PALETTE = [
  "#111827", "#ffffff", "#ef4444", "#f97316",
  "#facc15", "#22c55e", "#14b8a6", "#3b82f6",
  "#6366f1", "#a855f7", "#ec4899", "#f43f5e",
  "#92400e", "#fca5a5", "#93c5fd", "#9ca3af"
];

export class CanvasDrawer {
  constructor(canvas, paletteContainer, toolbarRoot = document) {
    this.canvas = canvas;
    this.toolbarRoot = toolbarRoot;
    this.ctx = canvas.getContext("2d", { willReadFrequently: true });
    this.tool = "brush"; // brush | eraser | fill
    this.color = "#111827";
    this.size = 10;
    this.drawing = false;
    this.lastX = 0;
    this.lastY = 0;
    this.history = [];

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
  }

  undo() {
    if (this.history.length === 0) return;
    const prev = this.history.pop();
    this.ctx.putImageData(prev, 0, 0);
  }

  clear(recordHistory = true) {
    if (recordHistory) this.saveSnapshot();
    this.ctx.fillStyle = "#ffffff";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!recordHistory) this.history = [];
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
      this.lastX = x;
      this.lastY = y;
      this.drawDot(x, y);
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.drawing) return;
      e.preventDefault();
      const { x, y } = this.getCoords(e);
      this.drawLine(this.lastX, this.lastY, x, y);
      this.lastX = x;
      this.lastY = y;
    });

    const stop = () => {
      this.drawing = false;
    };
    this.canvas.addEventListener("pointerup", stop);
    this.canvas.addEventListener("pointercancel", stop);
  }

  drawDot(x, y) {
    this.ctx.beginPath();
    this.ctx.fillStyle = this.tool === "eraser" ? "#ffffff" : this.color;
    this.ctx.arc(x, y, this.size / 2, 0, Math.PI * 2);
    this.ctx.fill();
  }

  drawLine(x1, y1, x2, y2) {
    this.ctx.beginPath();
    this.ctx.strokeStyle = this.tool === "eraser" ? "#ffffff" : this.color;
    this.ctx.lineWidth = this.size;
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
  }

  hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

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

    if (sr === fr && sg === fg && sb === fb) return;

    const tolerance = 32;
    const matchesStart = (idx) =>
      Math.abs(data[idx] - sr) <= tolerance &&
      Math.abs(data[idx + 1] - sg) <= tolerance &&
      Math.abs(data[idx + 2] - sb) <= tolerance;

    const visited = new Uint8Array(width * height);
    const stack = [startX, startY];

    while (stack.length > 0) {
      const y = stack.pop();
      const x = stack.pop();
      const pos = y * width + x;
      if (visited[pos]) continue;
      const idx = pos * 4;
      if (!matchesStart(idx)) continue;

      visited[pos] = 1;
      data[idx] = fr;
      data[idx + 1] = fg;
      data[idx + 2] = fb;
      data[idx + 3] = 255;

      if (x > 0) stack.push(x - 1, y);
      if (x < width - 1) stack.push(x + 1, y);
      if (y > 0) stack.push(x, y - 1);
      if (y < height - 1) stack.push(x, y + 1);
    }

    this.ctx.putImageData(img, 0, 0);
  }

  exportDataUrl() {
    return this.canvas.toDataURL("image/png");
  }
}
