"use strict";
/* 273 Object Counter - classical connected-components demo.
   Pure core (threshold + flood-fill counting) works on a gray grid and is
   exposed as window.ObjectCounter so it can be tested headlessly.
   No network, no libraries, no deep learning. */

var GRID_W = 180;
var GRID_H = 130;
var BG = 255;
var INK = 30;
var STORAGE_KEY = "object-counter-runs-v1";

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function makeGrid(w, h, fill) {
  var g = new Uint8Array(w * h);
  g.fill(fill);
  return g;
}

function stampCircle(grid, w, h, cx, cy, r, val) {
  var x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
  var y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (var y = y0; y <= y1; y++) {
    for (var x = x0; x <= x1; x++) {
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) grid[y * w + x] = val;
    }
  }
}

function stampRect(grid, w, h, x, y, rw, rh, val) {
  for (var yy = Math.max(0, y); yy < Math.min(h, y + rh); yy++) {
    for (var xx = Math.max(0, x); xx < Math.min(w, x + rw); xx++) {
      grid[yy * w + xx] = val;
    }
  }
}

function stampTriangle(grid, w, h, cx, cy, size, val) {
  /* Isoceles triangle: apex at (cx, cy-size), base at cy+size. */
  for (var y = Math.max(0, cy - size); y <= Math.min(h - 1, cy + size); y++) {
    var t = (y - (cy - size)) / (2 * size); /* 0 at apex, 1 at base */
    var half = Math.round(t * size);
    for (var x = Math.max(0, cx - half); x <= Math.min(w - 1, cx + half); x++) {
      grid[y * w + x] = val;
    }
  }
}

/* Sample scenes. Each returns {grid, description, expectedNote}. */
function buildScene(name) {
  var grid = makeGrid(GRID_W, GRID_H, BG);
  if (name === "five") {
    stampCircle(grid, GRID_W, GRID_H, 32, 34, 16, INK);
    stampRect(grid, GRID_W, GRID_H, 72, 18, 34, 30, INK);
    stampTriangle(grid, GRID_W, GRID_H, 140, 36, 18, INK);
    stampCircle(grid, GRID_W, GRID_H, 52, 94, 15, INK);
    stampRect(grid, GRID_W, GRID_H, 112, 80, 40, 30, INK);
    return { grid: grid, description: "Five separate shapes: two circles, two rectangles, one triangle. None of them touch, so the count should be 5." };
  }
  if (name === "touching") {
    stampCircle(grid, GRID_W, GRID_H, 40, 38, 18, INK);
    stampCircle(grid, GRID_W, GRID_H, 68, 38, 18, INK); /* overlaps the first */
    stampRect(grid, GRID_W, GRID_H, 122, 20, 36, 30, INK);
    stampTriangle(grid, GRID_W, GRID_H, 48, 96, 17, INK);
    stampCircle(grid, GRID_W, GRID_H, 132, 96, 16, INK);
    return { grid: grid, description: "Five shapes drawn, but the two circles overlap into one connected blob, so the count should be 4. The algorithm counts blobs, not intentions." };
  }
  if (name === "noise") {
    stampCircle(grid, GRID_W, GRID_H, 38, 40, 17, INK);
    stampRect(grid, GRID_W, GRID_H, 84, 24, 36, 32, INK);
    stampTriangle(grid, GRID_W, GRID_H, 140, 92, 18, INK);
    var specks = [[10, 10], [60, 8], [100, 100], [20, 110], [160, 20], [70, 70],
                  [120, 60], [30, 70], [165, 115], [90, 118], [150, 45], [55, 120]];
    specks.forEach(function (p) { stampRect(grid, GRID_W, GRID_H, p[0], p[1], 2, 2, INK); });
    return { grid: grid, description: "Three real shapes plus 12 tiny 2x2 noise specks. With minimum area 20 the specks are dropped and the count should be 3. Drop minimum area to 1 and the count jumps to 15." };
  }
  if (name === "gray") {
    stampRect(grid, GRID_W, GRID_H, 14, 45, 32, 40, 40);
    stampRect(grid, GRID_W, GRID_H, 56, 45, 32, 40, 90);
    stampRect(grid, GRID_W, GRID_H, 98, 45, 32, 40, 140);
    stampRect(grid, GRID_W, GRID_H, 140, 45, 32, 40, 190);
    return { grid: grid, description: "Four rectangles at gray levels 40, 90, 140 and 190 on white. At threshold 128 only the two darkest count. Raise the threshold to 200 and all four count." };
  }
  return { grid: grid, description: "Blank canvas. Draw with the brush or stamp a shape, then count." };
}

/* Core algorithm: threshold, then flood-fill connected components.
   Returns {count, components:[{area,minX,minY,maxX,maxY,cx,cy}],
            foreground, dropped} where dropped = blobs under minArea. */
function countComponents(grid, w, h, opts) {
  opts = opts || {};
  var threshold = (typeof opts.threshold === "number") ? opts.threshold : 128;
  var minArea = (typeof opts.minArea === "number" && opts.minArea >= 1) ? Math.floor(opts.minArea) : 1;
  var connectivity = (opts.connectivity === 8) ? 8 : 4;
  var invert = !!opts.invert;
  if (!grid || grid.length !== w * h) {
    throw new Error("Grid size does not match width and height.");
  }
  if (threshold < 0 || threshold > 255) {
    throw new Error("Threshold must be between 0 and 255.");
  }
  var fg = new Uint8Array(w * h);
  var foreground = 0;
  for (var i = 0; i < w * h; i++) {
    var isFg = invert ? (grid[i] >= threshold) : (grid[i] <= threshold);
    if (isFg) { fg[i] = 1; foreground++; }
  }
  var visited = new Uint8Array(w * h);
  var dirs = connectivity === 8
    ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
    : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  var components = [];
  var dropped = 0;
  var stack = [];
  for (var start = 0; start < w * h; start++) {
    if (!fg[start] || visited[start]) continue;
    var area = 0, sumX = 0, sumY = 0;
    var minX = w, maxX = -1, minY = h, maxY = -1;
    stack.length = 0;
    stack.push(start);
    visited[start] = 1;
    while (stack.length) {
      var idx = stack.pop();
      var x = idx % w, y = (idx - x) / w;
      area++; sumX += x; sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (var d = 0; d < dirs.length; d++) {
        var nx = x + dirs[d][0], ny = y + dirs[d][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var nIdx = ny * w + nx;
        if (fg[nIdx] && !visited[nIdx]) {
          visited[nIdx] = 1;
          stack.push(nIdx);
        }
      }
    }
    if (area >= minArea) {
      components.push({
        area: area, minX: minX, minY: minY, maxX: maxX, maxY: maxY,
        cx: Math.round((sumX / area) * 10) / 10,
        cy: Math.round((sumY / area) * 10) / 10
      });
    } else {
      dropped++;
    }
  }
  return { count: components.length, components: components, foreground: foreground, dropped: dropped };
}

function loadRuns() {
  try {
    var raw = window.localStorage.getItem(STORAGE_KEY);
    var parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function saveRuns(runs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(runs));
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------------- UI layer ---------------- */
var state = {
  grid: null,
  sceneName: "five",
  lastResult: null,
  lastSettings: null,
  drawing: false
};

function el(id) { return document.getElementById(id); }

function currentSettings() {
  return {
    threshold: parseInt(el("threshold").value, 10),
    minArea: parseInt(el("minArea").value, 10),
    connectivity: parseInt(el("connectivity").value, 10),
    invert: el("invert").checked
  };
}

function renderCanvas() {
  var canvas = el("sceneCanvas");
  var ctx = null;
  try { ctx = canvas.getContext("2d"); } catch (e) { ctx = null; }
  if (!ctx) return; /* headless environment: model still works */
  var sx = canvas.width / GRID_W, sy = canvas.height / GRID_H;
  ctx.fillStyle = "#f7f5ee";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#e3ded0";
  ctx.lineWidth = 1;
  for (var gx = 0; gx <= GRID_W; gx += 10) {
    ctx.beginPath(); ctx.moveTo(gx * sx, 0); ctx.lineTo(gx * sx, canvas.height); ctx.stroke();
  }
  for (var gy = 0; gy <= GRID_H; gy += 10) {
    ctx.beginPath(); ctx.moveTo(0, gy * sy); ctx.lineTo(canvas.width, gy * sy); ctx.stroke();
  }
  for (var y = 0; y < GRID_H; y++) {
    for (var x = 0; x < GRID_W; x++) {
      var v = state.grid[y * GRID_W + x];
      if (v !== BG) {
        ctx.fillStyle = "rgb(" + v + "," + v + "," + v + ")";
        ctx.fillRect(x * sx, y * sy, Math.ceil(sx), Math.ceil(sy));
      }
    }
  }
  if (state.lastResult) {
    state.lastResult.components.forEach(function (c, i) {
      ctx.strokeStyle = "#b3541e";
      ctx.lineWidth = 2;
      ctx.strokeRect(c.minX * sx, c.minY * sy, (c.maxX - c.minX + 1) * sx, (c.maxY - c.minY + 1) * sy);
      ctx.fillStyle = "#b3541e";
      ctx.beginPath();
      ctx.arc(c.cx * sx, c.cy * sy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), c.cx * sx, c.cy * sy);
    });
  }
}

function loadScene(name) {
  var scene = buildScene(name);
  state.grid = scene.grid;
  state.sceneName = name;
  state.lastResult = null;
  el("sceneInfo").textContent = scene.description;
  el("resultBox").textContent = "Not counted yet.";
  el("detailBox").textContent = "";
  el("compBody").innerHTML = "";
  el("errorBox").textContent = "";
  renderCanvas();
}

function runCount() {
  var settings = currentSettings();
  if (isNaN(settings.threshold) || settings.threshold < 10 || settings.threshold > 245) {
    el("errorBox").textContent = "Threshold must be between 10 and 245.";
    return null;
  }
  if (isNaN(settings.minArea) || settings.minArea < 1 || settings.minArea > 10000) {
    el("errorBox").textContent = "Minimum area must be between 1 and 10000 pixels.";
    return null;
  }
  el("errorBox").textContent = "";
  var result;
  try {
    result = countComponents(state.grid, GRID_W, GRID_H, settings);
  } catch (err) {
    el("errorBox").textContent = "Counting failed: " + err.message;
    return null;
  }
  state.lastResult = result;
  state.lastSettings = settings;
  if (result.foreground === 0) {
    el("resultBox").textContent = "Count: 0 objects. No foreground pixels at this threshold. Draw something, load a sample, or raise the threshold.";
  } else {
    el("resultBox").textContent = "Count: " + result.count + (result.count === 1 ? " object" : " objects");
  }
  el("detailBox").textContent =
    "Foreground pixels: " + result.foreground +
    ". Blobs dropped as noise (area under " + settings.minArea + "): " + result.dropped +
    ". Threshold " + settings.threshold + ", " + settings.connectivity + "-way connectivity" +
    (settings.invert ? ", inverted." : ".");
  var rows = result.components.map(function (c, i) {
    return "<tr><td>" + (i + 1) + "</td><td>" + c.area + "</td><td>" +
      c.minX + ", " + c.minY + "</td><td>" + (c.maxX - c.minX + 1) + " x " + (c.maxY - c.minY + 1) +
      "</td><td>" + c.cx + ", " + c.cy + "</td></tr>";
  }).join("");
  el("compBody").innerHTML = rows || '<tr><td colspan="5">No objects at these settings.</td></tr>';
  renderCanvas();
  return result;
}

function renderHistory() {
  var runs = loadRuns();
  var list = el("historyList");
  if (!runs.length) {
    el("historyInfo").textContent = "No saved runs yet. Saved runs stay in this browser only.";
    list.innerHTML = "";
    return;
  }
  el("historyInfo").textContent = runs.length + " saved run(s) in this browser.";
  list.innerHTML = runs.map(function (r) {
    return "<li><strong>" + escapeHtml(r.label) + "</strong> - count " + escapeHtml(r.count) +
      " (threshold " + escapeHtml(r.threshold) + ", min area " + escapeHtml(r.minArea) +
      ", " + escapeHtml(r.connectivity) + "-way) - " + escapeHtml(r.when) + "</li>";
  }).join("");
}

function canvasToGrid(evt) {
  var canvas = el("sceneCanvas");
  var rect = canvas.getBoundingClientRect();
  var px = (evt.clientX - rect.left) / rect.width;
  var py = (evt.clientY - rect.top) / rect.height;
  return {
    x: Math.max(0, Math.min(GRID_W - 1, Math.floor(px * GRID_W))),
    y: Math.max(0, Math.min(GRID_H - 1, Math.floor(py * GRID_H)))
  };
}

function applyTool(pos) {
  var tool = el("toolSelect").value;
  var size = parseInt(el("brushSize").value, 10) || 6;
  if (tool === "brush") stampCircle(state.grid, GRID_W, GRID_H, pos.x, pos.y, size, INK);
  else if (tool === "eraser") stampCircle(state.grid, GRID_W, GRID_H, pos.x, pos.y, size, BG);
  else if (tool === "circle") stampCircle(state.grid, GRID_W, GRID_H, pos.x, pos.y, size * 2, INK);
  else if (tool === "square") stampRect(state.grid, GRID_W, GRID_H, pos.x - size, pos.y - size, size * 2, size * 2, INK);
  else if (tool === "triangle") stampTriangle(state.grid, GRID_W, GRID_H, pos.x, pos.y, size * 2, INK);
  state.sceneName = "custom";
  state.lastResult = null;
  el("sceneInfo").textContent = "Custom drawing. Press Count objects when ready.";
  renderCanvas();
}

function init() {
  var sceneBtns = document.querySelectorAll(".sceneBtn");
  Array.prototype.forEach.call(sceneBtns, function (btn) {
    btn.addEventListener("click", function () { loadScene(btn.getAttribute("data-scene")); });
  });
  el("clearBtn").addEventListener("click", function () { loadScene("blank"); });
  el("countBtn").addEventListener("click", runCount);
  ["threshold", "minArea"].forEach(function (id) {
    el(id).addEventListener("input", function () {
      el(id + "Val").textContent = el(id).value;
    });
  });
  el("brushSize").addEventListener("input", function () {
    el("brushVal").textContent = el("brushSize").value;
  });
  var canvas = el("sceneCanvas");
  canvas.addEventListener("pointerdown", function (evt) {
    state.drawing = true;
    applyTool(canvasToGrid(evt));
  });
  canvas.addEventListener("pointermove", function (evt) {
    if (!state.drawing) return;
    var tool = el("toolSelect").value;
    if (tool === "brush" || tool === "eraser") applyTool(canvasToGrid(evt));
  });
  canvas.addEventListener("pointerup", function () { state.drawing = false; });
  canvas.addEventListener("pointerleave", function () { state.drawing = false; });

  el("saveRunBtn").addEventListener("click", function () {
    if (!state.lastResult || !state.lastSettings) {
      el("errorBox").textContent = "Count objects first, then save the run.";
      return;
    }
    var label = el("runLabel").value.trim() || ("Scene: " + state.sceneName);
    if (label.length > 60) label = label.slice(0, 60);
    var runs = loadRuns();
    runs.unshift({
      label: label,
      count: state.lastResult.count,
      threshold: state.lastSettings.threshold,
      minArea: state.lastSettings.minArea,
      connectivity: state.lastSettings.connectivity,
      when: new Date().toLocaleString()
    });
    runs = runs.slice(0, 30);
    if (!saveRuns(runs)) {
      el("errorBox").textContent = "Could not save: browser storage is unavailable or full.";
      return;
    }
    el("errorBox").textContent = "";
    el("runLabel").value = "";
    renderHistory();
  });
  el("clearHistoryBtn").addEventListener("click", function () {
    saveRuns([]);
    renderHistory();
  });

  loadScene("five");
  renderHistory();
}

window.ObjectCounter = {
  GRID_W: GRID_W, GRID_H: GRID_H,
  makeGrid: makeGrid, stampCircle: stampCircle, stampRect: stampRect,
  stampTriangle: stampTriangle, buildScene: buildScene,
  countComponents: countComponents, escapeHtml: escapeHtml
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
