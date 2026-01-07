// Gpu SFC Partitioner — fixed complete component
import React, { useState, useEffect, useRef } from "react";
import { UploadCloud, RefreshCw } from "lucide-react";

export default function GPUSFCPartitioner() {
  const canvasRef = useRef(null);
  const CANVAS_SIZE = 800;

  // Core state
  const [points, setPoints] = useState([]);
  const [edges, setEdges] = useState([]);
  const [partitions, setPartitions] = useState([]);

  // Mesh & partition settings
  const [meshType, setMeshType] = useState("uniform");
  const [numPoints, setNumPoints] = useState(1000);
  const [numPartitions, setNumPartitions] = useState(8);
  const [curveType, setCurveType] = useState("hilbert");
  const [curveOrder, setCurveOrder] = useState(4);

  // UI state
  const [isProcessing, setIsProcessing] = useState(false);
  const [metrics, setMetrics] = useState(null);
  const [hoverPoint, setHoverPoint] = useState(null);

  const colors = [
    "#5eead4", "#60a5fa", "#7c3aed", "#f472b6",
    "#06b6d4", "#67e8f9", "#34d399", "#60a5fa",
    "#8b5cf6", "#a78bfa", "#38bdf8", "#06b6d4"
  ];

  // ---------------------------
  // Mesh generation
  // ---------------------------
  const generateMesh = (type, count) => {
    const pts = [];
    switch (type) {
      case "uniform":
        for (let i = 0; i < count; i++) {
          pts.push({ id: i, x: Math.random() * CANVAS_SIZE, y: Math.random() * CANVAS_SIZE, originalX: null, originalY: null });
        }
        break;

      case "clustered": {
        const k = 5;
        for (let i = 0; i < count; i++) {
          const c = Math.floor(Math.random() * k);
          const cx = (c % 3) * CANVAS_SIZE / 3 + CANVAS_SIZE / 6;
          const cy = Math.floor(c / 3) * CANVAS_SIZE / 3 + CANVAS_SIZE / 6;
          pts.push({ id: i, x: cx + (Math.random() - 0.5) * CANVAS_SIZE / 6, y: cy + (Math.random() - 0.5) * CANVAS_SIZE / 6, originalX: null, originalY: null });
        }
        break;
      }

      case "grid": {
        const grid = Math.ceil(Math.sqrt(count));
        for (let i = 0; i < count; i++) {
          const row = Math.floor(i / grid);
          const col = i % grid;
          pts.push({ id: i, x: (col + 0.5) * (CANVAS_SIZE / grid), y: (row + 0.5) * (CANVAS_SIZE / grid), originalX: null, originalY: null });
        }
        break;
      }

      case "circle":
        for (let i = 0; i < count; i++) {
          const angle = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * CANVAS_SIZE / 3;
          pts.push({ id: i, x: CANVAS_SIZE / 2 + r * Math.cos(angle), y: CANVAS_SIZE / 2 + r * Math.sin(angle), originalX: null, originalY: null });
        }
        break;

      default:
        break;
    }
    return pts;
  };

  // ---------------------------
  // CSV parsing helpers
  // ---------------------------
  const parseCSVRow = (line, delimiter = ",") => {
    const row = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (ch === delimiter && !inQuotes) {
        row.push(cur);
        cur = "";
      } else cur += ch;
    }
    row.push(cur);
    return row.map((s) => s.trim());
  };

  const parseNodeCSV = (text) => {
    if (!text) return [];
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return [];

    // detect delimiter simply by presence in header line
    const headerRow = parseCSVRow(lines[0], ",").map((h) => h.toLowerCase());
    const hasHeader = headerRow.some((h) => /lat|lon|x|y/.test(h));

    let latIndex = -1;
    let lonIndex = -1;
    if (hasHeader) {
      headerRow.forEach((h, idx) => {
        if (h.includes("lat")) latIndex = idx;
        if (h.includes("lon") || h.includes("lng") || h.includes("long")) lonIndex = idx;
      });
    }

    const pts = [];
    let idCounter = 0;
    const start = hasHeader ? 1 : 0;

    for (let i = start; i < lines.length; i++) {
      const row = parseCSVRow(lines[i], ",");
      let x = NaN, y = NaN;

      if (latIndex !== -1 && lonIndex !== -1 && row[latIndex] && row[lonIndex]) {
        const lat = parseFloat(row[latIndex].replace(/[^0-9+\-\.eE]/g, ""));
        const lon = parseFloat(row[lonIndex].replace(/[^0-9+\-\.eE]/g, ""));
        if (!isNaN(lat) && !isNaN(lon)) {
          y = lat;
          x = lon;
        }
      }

      if (isNaN(x) || isNaN(y)) {
        const numeric = [];
        for (let j = 0; j < row.length; j++) {
          const token = row[j].replace(/[^0-9+\-\.eE]/g, "");
          const n = parseFloat(token);
          if (!isNaN(n)) numeric.push(n);
          if (numeric.length >= 2) break;
        }
        if (numeric.length >= 2) {
          x = numeric[0];
          y = numeric[1];
        }
      }

      if (!isNaN(x) && !isNaN(y)) {
        pts.push({ id: idCounter++, x, y, originalX: x, originalY: y });
      }
    }
    return pts;
  };

  // ---------------------------
  // Normalize CSV points to canvas, keeping aspect ratio and padding
  // ---------------------------
  const normalizePoints = (pts) => {
    if (!pts.length) return [];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const rangeX = maxX - minX || 1;
    const rangeY = maxY - minY || 1;

    // Leave a small padding (20 px) and preserve aspect ratio
    const pad = 20;
    const availW = CANVAS_SIZE - pad * 2;
    const availH = CANVAS_SIZE - pad * 2;
    const scale = Math.min(availW / rangeX, availH / rangeY);

    // After scaling we may have leftover space; center the dataset
    const usedW = rangeX * scale;
    const usedH = rangeY * scale;
    const offsetX = pad + (availW - usedW) / 2;
    const offsetY = pad + (availH - usedH) / 2;

    return pts.map((p, i) => ({
      ...p,
      id: p.id ?? i,
      x: (p.x - minX) * scale + offsetX,
      y: (p.y - minY) * scale + offsetY,
    }));
  };

  // ---------------------------
  // SFC helpers (interleave / hilbert)
  // ---------------------------
  const interleave = (x, y) => {
    let z = 0;
    for (let i = 0; i < 16; i++) {
      z |= ((x & (1 << i)) << i) | ((y & (1 << i)) << (i + 1));
    }
    return z >>> 0;
  };

  const rot = (n, x, y, rx, ry) => {
    if (ry === 0) {
      if (rx === 1) {
        x = n - 1 - x;
        y = n - 1 - y;
      }
      return { x: y, y: x };
    }
    return { x, y };
  };

  const xy2d = (n, xin, yin) => {
    let x = xin, y = yin, d = 0;
    for (let s = n / 2; s > 0; s = Math.floor(s / 2)) {
      const rx = (x & s) > 0 ? 1 : 0;
      const ry = (y & s) > 0 ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      const r = rot(n, x, y, rx, ry);
      x = r.x;
      y = r.y;
    }
    return d;
  };

  // ---------------------------
  // Partitioning (simulated GPU)
  // ---------------------------
  const gpuPartition = (pts, nParts, type) => {
    const start = performance.now();
    const n = Math.pow(2, curveOrder);

    const maxX = Math.max(...pts.map((p) => p.x));
    const maxY = Math.max(...pts.map((p) => p.y));

    const indexed = pts.map((p) => {
      const nx = Math.floor((p.x / maxX) * (n - 1));
      const ny = Math.floor((p.y / maxY) * (n - 1));
      const idx = type === "hilbert" ? xy2d(n, nx, ny) : interleave(nx, ny);
      return { ...p, curveIndex: idx };
    });

    indexed.sort((a, b) => a.curveIndex - b.curveIndex);

    const size = Math.ceil(indexed.length / nParts);
    const parts = [];
    for (let i = 0; i < nParts; i++) parts.push(indexed.slice(i * size, i * size + size));

    const elapsed = performance.now() - start;

    const computeMetrics = () => {
      const avgSize = pts.length / nParts;
      const imbalance = Math.max(...parts.map((p) => Math.abs(p.length - avgSize) / avgSize));

      const threshold = 50;
      let edgeCut = 0;
      for (let a = 0; a < parts.length; a++) {
        for (let b = a + 1; b < parts.length; b++) {
          for (const p1 of parts[a]) {
            for (const p2 of parts[b]) {
              const dx = p1.x - p2.x;
              const dy = p1.y - p2.y;
              if (Math.hypot(dx, dy) < threshold) edgeCut++;
            }
          }
        }
      }

      let compactness = 0;
      for (const part of parts) {
        if (part.length === 0) continue;
        const cx = part.reduce((s, p) => s + p.x, 0) / part.length;
        const cy = part.reduce((s, p) => s + p.y, 0) / part.length;
        const avgDist = part.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / part.length;
        compactness += avgDist;
      }

      return {
        time: elapsed.toFixed(2),
        imbalance: (imbalance * 100).toFixed(1),
        throughput: ((pts.length / elapsed) * 1000).toFixed(0),
        edgeCut,
        compactness: compactness.toFixed(1),
      };
    };

    return { partitions: parts, metrics: computeMetrics() };
  };

  // ---------------------------
  // Convex hull
  // ---------------------------
  const convexHull = (pts) => {
    if (!pts || pts.length < 3) return pts || [];
    const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [];
    for (const p of sorted) {
      while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return [...lower, ...upper];
  };

  // ---------------------------
  // k-NN edges generator
  // ---------------------------
  const generateKnnEdges = (pts, k = 5) => {
    const out = [];
    if (!pts || pts.length === 0) return out;
    for (let i = 0; i < pts.length; i++) {
      const dists = [];
      for (let j = 0; j < pts.length; j++) {
        if (i === j) continue;
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        dists.push({ j, d: Math.hypot(dx, dy) });
      }
      dists.sort((a, b) => a.d - b.d);
      for (let n = 0; n < Math.min(k, dists.length); n++) out.push([i, dists[n].j]);
    }
    return out;
  };

  // ---------------------------
  // Auto-generate mesh OR load CSV
  // ---------------------------
  useEffect(() => {
    if (meshType === "custom") return;
    const pts = generateMesh(meshType, numPoints);
    setPoints(pts);
    setEdges(generateKnnEdges(pts, 5));
    setPartitions([]);
    setMetrics(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meshType, numPoints]);

  // ---------------------------
  // Auto partition run
  // ---------------------------
  useEffect(() => {
    if (!points || points.length === 0) return;
    runPartitioning();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, numPartitions, curveType, curveOrder]);

  const runPartitioning = () => {
    if (!points || points.length === 0) return;
    setIsProcessing(true);
    setTimeout(() => {
      const res = gpuPartition(points, numPartitions, curveType);
      setPartitions(res.partitions);
      setMetrics(res.metrics);
      setIsProcessing(false);
    }, 25);
  };

  // ---------------------------
  // CSV upload handler (nodes only)
  // ---------------------------
  const handleNodeCSV = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const raw = parseNodeCSV(e.target.result);
      const normalized = normalizePoints(raw);
      const withIds = normalized.map((p, i) => ({ ...p, id: i }));
      setPoints(withIds);
      setEdges(generateKnnEdges(withIds, 5));
      setPartitions([]);
      setMetrics(null);
      setMeshType("custom");
    };
    reader.readAsText(file);
  };

  // ---------------------------
  // Reset
  // ---------------------------
  const resetAll = () => {
    setMeshType("uniform");
    setNumPoints(1000);
    setNumPartitions(8);
    setCurveOrder(4);
    setCurveType("hilbert");
    setIsProcessing(false);
    setMetrics(null);
    const pts = generateMesh("uniform", 1000);
    setPoints(pts);
    setEdges(generateKnnEdges(pts, 5));
    setPartitions([]);
  };

  // ---------------------------
  // Hover detection
  // ---------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let found = null;
      for (const p of points) {
        const dx = p.x - mx;
        const dy = p.y - my;
        if (Math.hypot(dx, dy) < 6) {
          found = p;
          break;
        }
      }
      setHoverPoint(found);
    };
    canvas.addEventListener("mousemove", onMove);
    return () => canvas.removeEventListener("mousemove", onMove);
  }, [points]);

  // ---------------------------
  // Draw
  // ---------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // draw edges
    if (edges && edges.length) {
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      edges.forEach(([a, b]) => {
        const p1 = points[a];
        const p2 = points[b];
        if (!p1 || !p2) return;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      });
    }

    // draw partitions and points
    if (partitions && partitions.length) {
      partitions.forEach((part, idx) => {
        const color = colors[idx % colors.length];
        ctx.fillStyle = color;
        part.forEach((p) => {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
          ctx.fill();
        });
        if (part.length > 2) {
          const hull = convexHull(part);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          hull.forEach((hp, i) => (i === 0 ? ctx.moveTo(hp.x, hp.y) : ctx.lineTo(hp.x, hp.y)));
          ctx.closePath();
          ctx.stroke();
          ctx.lineWidth = 1;
        }
      });
    } else {
      ctx.fillStyle = "#aaa";
      points.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // hover highlight and tooltip
    if (hoverPoint) {
      const partIndex = partitions.findIndex((part) => part.some((p) => p.id === hoverPoint.id));
      const degree = edges.filter((e) => e[0] === hoverPoint.id || e[1] === hoverPoint.id).length;

      ctx.fillStyle = "yellow";
      ctx.beginPath();
      ctx.arc(hoverPoint.x, hoverPoint.y, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "white";
      ctx.font = "13px monospace";
      const coordText = hoverPoint.originalX !== null && hoverPoint.originalY !== null
        ? `(${Number(hoverPoint.originalX).toFixed(2)}, ${Number(hoverPoint.originalY).toFixed(2)})`
        : `(${hoverPoint.x.toFixed(1)}, ${hoverPoint.y.toFixed(1)})`;
      ctx.fillText(coordText, hoverPoint.x + 10, hoverPoint.y - 10);
      ctx.fillText(`Partition: ${partIndex}`, hoverPoint.x + 10, hoverPoint.y + 6);
      ctx.fillText(`Degree: ${degree}`, hoverPoint.x + 10, hoverPoint.y + 22);
    }
  }, [points, partitions, edges, hoverPoint]);

  // ---------------------------
  // Render UI
  // ---------------------------
  return (
    <div style={{ padding: 20, background: "#05061a", color: "white", minHeight: "100vh", fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>GPU SFC Partitioner</div>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <label style={{ cursor: "pointer", padding: "6px 10px", background: "#1f2937", borderRadius: 8, display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
            <input type="file" accept=".csv,.txt" style={{ display: "none" }} onChange={(e) => handleNodeCSV(e.target.files[0])} />
            <UploadCloud size={14} /> Upload Nodes
          </label>

          <button onClick={resetAll} style={{ padding: "6px 10px", background: "#1f2937", borderRadius: 8, display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer", border: "none", color: "white" }}>
            <RefreshCw size={14} /> Reset
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 20 }}>
        <canvas ref={canvasRef} width={CANVAS_SIZE} height={CANVAS_SIZE} style={{ border: "1px solid #333", borderRadius: 8, flexShrink: 0 }} />

        <div style={{ width: 280, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={cardStyle}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Mesh</div>
            <div style={{ fontSize: 13, marginBottom: 4 }}>Pattern:</div>
            <select value={meshType} onChange={(e) => setMeshType(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 8, background: "#020617", color: "#e5e7eb", border: "1px solid rgba(148,163,184,0.4)", fontSize: 13 }}>
              <option value="uniform">Uniform (Random)</option>
              <option value="clustered">Clustered</option>
              <option value="grid">Grid</option>
              <option value="circle">Circle</option>
              <option value="custom">Custom (CSV)</option>
            </select>

            {meshType !== "custom" && (
              <>
                <div style={{ fontSize: 13, marginTop: 10 }}>Points: {numPoints}</div>
                <input type="range" min={100} max={5000} step={50} value={numPoints} onChange={(e) => setNumPoints(parseInt(e.target.value))} style={{ width: "100%" }} />
              </>
            )}

            <div style={{ marginTop: 8, fontSize: 11, opacity: 0.8 }}>Mesh is generated directly on the canvas. For CSV mode, upload nodes; auto k-NN edges (k = 5) are created.</div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Partition Settings</div>
            <div style={{ fontSize: 13 }}>Curve type:</div>
            <select value={curveType} onChange={(e) => setCurveType(e.target.value)} style={{ width: "100%", padding: 6, borderRadius: 8, background: "#020617", color: "#e5e7eb", border: "1px solid rgba(148,163,184,0.4)", fontSize: 13, marginBottom: 6 }}>
              <option value="hilbert">Hilbert</option>
              <option value="zorder">Z-order</option>
            </select>

            <div style={{ fontSize: 13, marginTop: 4 }}>Partitions: {numPartitions}</div>
            <input type="range" min={2} max={16} value={numPartitions} onChange={(e) => setNumPartitions(parseInt(e.target.value))} style={{ width: "100%" }} />

            <div style={{ fontSize: 13, marginTop: 8 }}>Curve Order: {curveOrder}</div>
            <input type="range" min={2} max={6} value={curveOrder} onChange={(e) => setCurveOrder(parseInt(e.target.value))} style={{ width: "100%" }} />

            <div style={{ marginTop: 10 }}>
              <button onClick={runPartitioning} style={{ padding: "8px 12px", borderRadius: 8, border: "none", cursor: "pointer", background: "linear-gradient(135deg, rgba(59,130,246,0.9), rgba(236,72,153,0.9))", color: "white", fontSize: 13, fontWeight: 600, width: "100%" }}>Run Partitioning</button>
            </div>

            {isProcessing && (<div style={{ marginTop: 8, fontSize: 12 }}>Processing...</div>)}
          </div>

          <div style={cardStyle}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Metrics</div>
            {metrics ? (
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                <div>Time: {metrics.time} ms</div>
                <div>Throughput: {metrics.throughput} pts/s</div>
                <div>Imbalance: {metrics.imbalance}%</div>
                {"edgeCut" in metrics && <div>Edge Cut: {metrics.edgeCut}</div>}
                {"compactness" in metrics && (<div>Compactness: {metrics.compactness}</div>)}
                <div style={{ marginTop: 6, opacity: 0.8, fontSize: 11 }}>Imbalance measures load skew; edge cut and compactness are rough locality indicators.</div>
              </div>
            ) : (<div style={{ fontSize: 13 }}>No metrics yet.</div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

const cardStyle = {
  background: "linear-gradient(135deg, rgba(15,23,42,0.55), rgba(5,10,20,0.35))",
  border: "1px solid rgba(80, 160, 255, 0.08)",
  boxShadow: "0 8px 28px rgba(8, 20, 48, 0.6)",
  padding: 12,
  borderRadius: 8,
};
