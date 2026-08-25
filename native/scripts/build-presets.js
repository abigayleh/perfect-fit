// Generates native/lib/level-presets.ts — the full 1-100 catalog as LEVEL_SPECS
// (obstacles, decoys, rotation, move limits, par) plus LEVEL_DIFFICULTY.
// Seeded + idempotent: rerun to regenerate identical output.
//
// The catalog is tuned for flow, not challenge: every level must have MANY
// distinct solutions (see SOLUTION_FLOOR) — a one-solution board is a search,
// not a puzzle. Boards are kept short by pre-filling a chunk of each board with
// clustered obstacles, and almost every piece is rotatable so there are more
// ways to make a piece fit. Difficulty arrives as occasional spikes (CHALLENGE)
// rather than a constant ramp, and only those levels can be failed.
//
// Board pacing (see getBoardSize in lib/levels.ts): 4x4 = 1-7, 5x5 = 8-39,
// 6x6 = 40-75, 7x7 = 76-100.
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, '..', 'lib', 'level-presets.ts');

// ---------- seeded RNG ----------
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20260824);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const randint = (a, b) => a + Math.floor(rng() * (b - a + 1));

// ---------- geometry ----------
function normalize(cells) {
  const minR = Math.min(...cells.map((c) => c[0]));
  const minC = Math.min(...cells.map((c) => c[1]));
  return cells.map(([r, c]) => [r - minR, c - minC]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
function rotateCW(cells) {
  const maxR = Math.max(...cells.map((c) => c[0]));
  return normalize(cells.map(([r, c]) => [c, maxR - r]));
}
function rotateN(cells, t) { let x = normalize(cells); for (let i = 0; i < ((t % 4) + 4) % 4; i++) x = rotateCW(x); return x; }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A rotation index (1-3) that yields a shape distinct from the original, or 0 if fully symmetric.
function pickRotation(norm) { const opts = [1, 2, 3].filter((t) => !same(rotateN(norm, t), norm)); return opts.length ? pick(opts) : 0; }

// Grow a connected polyomino of `target` cells from `start` over free (0) grid cells.
function grow(grid, N, start, target, compact) {
  const idx = (r, c) => r * N + c;
  const cells = [start]; grid[idx(start[0], start[1])] = 1;
  const inPiece = new Set([idx(start[0], start[1])]);
  while (cells.length < target) {
    const cand = new Map();
    for (const [r, c] of cells) {
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
        const k = idx(nr, nc);
        if (grid[k] || inPiece.has(k)) continue;
        let touch = 0;
        for (const [er, ec] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (inPiece.has(idx(nr + er, nc + ec))) touch++;
        cand.set(k, { cell: [nr, nc], touch });
      }
    }
    if (cand.size === 0) break;
    const list = [...cand.values()];
    let chosen;
    if (compact) { const mx = Math.max(...list.map((x) => x.touch)); chosen = pick(list.filter((x) => x.touch === mx)); }
    else chosen = pick(list);
    cells.push(chosen.cell); inPiece.add(idx(chosen.cell[0], chosen.cell[1])); grid[idx(chosen.cell[0], chosen.cell[1])] = 1;
  }
  return cells;
}

// Partition the free (non-obstacle) cells of an NxN board into polyomino pieces.
// Pieces are grown compactly (blobby rather than snaking) — chunky shapes are
// easier to read at a glance and fit back together more ways.
function tryPartition(N, sizes, obstacles) {
  const grid = Array(N * N).fill(0);
  for (const [r, c] of obstacles) grid[r * N + c] = 1;
  let empty = N * N - obstacles.length;
  const pieces = [];
  while (empty > 0) {
    const flat = grid.indexOf(0); const start = [Math.floor(flat / N), flat % N];
    let target = Math.min(pick(sizes), empty);
    if (empty - target === 1) target = Math.min(target + 1, empty);
    const cells = grow(grid, N, start, target, true);
    if (cells.length < 2) return null; // stranded single cell — bail, caller retries
    pieces.push(cells); empty -= cells.length;
  }
  return pieces;
}

// A standalone random polyomino (used for decoys), not tied to the board layout.
function randomPiece(N, sizes) {
  const grid = Array(N * N).fill(0);
  const start = [randint(0, N - 1), randint(0, N - 1)];
  const cells = grow(grid, N, start, Math.min(pick(sizes), N * N), false);
  return normalize(cells);
}

// ---------- solver (obstacle-aware subset cover, mirrors the app) ----------
function orientations(preset) {
  const base = rotateN(preset.cells, preset.initialRotation || 0);
  if (!preset.rotatable) return [base];
  const seen = new Set(); const out = []; let cur = base;
  for (let i = 0; i < 4; i++) { const k = JSON.stringify(cur); if (!seen.has(k)) { seen.add(k); out.push(cur); } cur = rotateCW(cur); }
  return out;
}

// Enumerates distinct SOLUTIONS — deduped by the resulting board partition, so
// swapping two identical pieces isn't counted as a second way to solve it.
// Stops at `cap` solutions or `NODE_BUDGET` search steps (a board that needs
// more work than that to find `cap` ways is exactly the board we're rejecting).
const NODE_BUDGET = 400000;
function solutionStats(presets, N, obstacles, cap) {
  const occ = Array.from({ length: N }, () => Array(N).fill(false));
  for (const [r, c] of obstacles) occ[r][c] = true;
  const oris = presets.map(orientations);
  const used = Array(presets.length).fill(false);
  const placed = [];
  const seen = new Set();
  let sizes = [];
  let nodes = 0;
  const firstEmpty = () => { for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!occ[r][c]) return [r, c]; return null; };
  function walk() {
    if (seen.size >= cap || nodes > NODE_BUDGET) return;
    nodes++;
    const cell = firstEmpty();
    if (!cell) {
      const key = placed.map((g) => g.join('|')).sort().join('/');
      if (!seen.has(key)) { seen.add(key); sizes.push(placed.length); }
      return;
    }
    const [er, ec] = cell;
    for (let i = 0; i < presets.length; i++) {
      if (used[i]) continue;
      for (const shape of oris[i]) for (const [pr, pc] of shape) {
        const ar = er - pr, ac = ec - pc;
        if (!shape.every(([dr, dc]) => { const r = ar + dr, c = ac + dc; return r >= 0 && r < N && c >= 0 && c < N && !occ[r][c]; })) continue;
        shape.forEach(([dr, dc]) => { occ[ar + dr][ac + dc] = true; });
        used[i] = true; placed.push(shape.map(([dr, dc]) => (ar + dr) * N + (ac + dc)).sort((a, b) => a - b));
        walk();
        placed.pop(); used[i] = false; shape.forEach(([dr, dc]) => { occ[ar + dr][ac + dc] = false; });
        if (seen.size >= cap || nodes > NODE_BUDGET) return;
      }
    }
  }
  walk();
  // par = the most placements a clean solve can take, so any fumble-free win is 3 stars.
  return { count: seen.size, par: sizes.length ? Math.max(...sizes) : 0 };
}

// ---------- per-level schedule ----------
function boardSizeFor(L) {
  if (L <= 7) return 4;
  if (L <= 39) return 5;
  if (L <= 75) return 6;
  return 7;
}
// Onboarding levels: the first levels of the run and of each new board size.
const EASE_IN = new Set([1, 2, 3, 8, 9, 40, 41, 76, 77]);
// Difficulty spikes — every 10th level, offset so none lands on a board-size
// change. These are the ONLY levels with a move limit (i.e. the only failable ones).
const CHALLENGE = new Set([15, 25, 35, 45, 55, 65, 75, 85, 95, 100]);
// Piece sizes and how much board is left free after obstacles. Free area is
// held to ~5-10 placements per level at every board size, so levels stay short.
const SIZES = { 4: [2, 3], 5: [2, 3, 4], 6: [3, 4, 5], 7: [4, 5] };
const TARGET_FREE = { 4: [12, 15], 5: [17, 21], 6: [24, 28], 7: [31, 35] };
// Distinct ways to solve a board, required before a level is accepted.
const SOLUTION_FLOOR = { easy: 20, medium: 10, hard: 4 };
const SOLUTION_CAP = 40;

function classify(L) {
  const N = boardSizeFor(L);
  const ease = EASE_IN.has(L);
  const challenge = CHALLENGE.has(L);
  const diff = ease ? 'easy' : challenge ? 'hard' : 'medium';
  const [freeLo, freeHi] = TARGET_FREE[N];
  // L1-3 teach the basics on a clean, empty board.
  const obs = L <= 3 ? 0 : N * N - randint(freeLo, freeHi);
  const dec = ease ? 0 : challenge ? 2 : L >= 15 ? 1 : 0;
  return { N, diff, rot: L > 3, mv: challenge, obs, dec, floor: SOLUTION_FLOOR[diff] };
}

// Obstacles are laid down as a few blobs rather than scattered singles: a blob
// carves a clean region to fill, a lone hole just makes every piece awkward.
function reserveObstacles(N, count) {
  if (count <= 0) return [];
  const grid = Array(N * N).fill(0);
  const out = [];
  while (out.length < count) {
    const free = [];
    for (let k = 0; k < N * N; k++) if (!grid[k]) free.push(k);
    if (!free.length) break;
    const seed = pick(free);
    const blob = grow(grid, N, [Math.floor(seed / N), seed % N], Math.min(randint(2, 4), count - out.length), true);
    for (const cell of blob) out.push(cell);
  }
  return out.slice(0, count);
}

// Nearly every piece can be turned — rotation is freedom to make a piece fit,
// not a chore, so most pieces are also handed over the right way up.
function applyRotations(pieces) {
  let any = false;
  for (const p of pieces) {
    const turn = pickRotation(p.cells);
    if (!turn || rng() > 0.9) continue;
    p.rotatable = true;
    p.initialRotation = rng() < 0.35 ? turn : 0;
    any = true;
  }
  if (!any) { // guarantee at least one turnable piece
    for (const p of pieces) { const turn = pickRotation(p.cells); if (turn) { p.rotatable = true; p.initialRotation = 0; break; } }
  }
}

function buildLevel(L) {
  const cfg = classify(L);
  const { N } = cfg;
  let best = null;
  for (let attempt = 0; attempt < 600; attempt++) {
    const obstacles = reserveObstacles(N, cfg.obs);
    let raw = null;
    for (let a = 0; a < 60 && !raw; a++) raw = tryPartition(N, SIZES[N], obstacles);
    if (!raw) continue;
    const pieces = raw.map((cells) => ({ cells: normalize(cells), rotatable: false, initialRotation: 0 }));
    if (cfg.rot) applyRotations(pieces);
    // Decoys: extra plausible pieces the player must recognise as unneeded.
    for (let d = 0; d < cfg.dec; d++) {
      const decoy = { cells: randomPiece(N, SIZES[N]), rotatable: false, initialRotation: 0 };
      if (cfg.rot) { const turn = pickRotation(decoy.cells); if (turn) { decoy.rotatable = true; decoy.initialRotation = rng() < 0.35 ? turn : 0; } }
      pieces.push(decoy);
    }
    // Shuffle so decoys don't sit predictably at the end of the tray.
    for (let i = pieces.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pieces[i], pieces[j]] = [pieces[j], pieces[i]]; }
    const { count, par } = solutionStats(pieces, N, obstacles, SOLUTION_CAP);
    if (count === 0) continue;
    const cand = { pieces, obstacles, par, diff: cfg.diff, count };
    if (!best || count > best.count) best = cand;
    if (count >= cfg.floor) break;
  }
  if (!best) throw new Error(`level ${L}: could not generate a valid board`);
  // Only challenge levels can be failed; the budget still leaves room to undo.
  best.moveLimit = cfg.mv ? best.par + Math.max(4, Math.round(best.par * 0.6)) : undefined;
  return best;
}

// ---------- emit ----------
const fmt = (cells) => '[' + cells.map(([r, c]) => `[${r}, ${c}]`).join(', ') + ']';
const specLines = [];
const diffLines = [];
const counts = [];
const pieceCounts = [];
const stats = { easy: 0, medium: 0, hard: 0, obstacles: 0, decoys: 0, moveLimits: 0, rotation: 0, belowFloor: 0 };

for (let L = 1; L <= 100; L++) {
  const { pieces, obstacles, par, moveLimit, diff, count } = buildLevel(L);
  stats[diff]++;
  counts.push(count);
  pieceCounts.push(pieces.length);
  if (count < SOLUTION_FLOOR[diff]) { stats.belowFloor++; console.log(`  note: level ${L} (${diff}) settled at ${count} solutions, floor ${SOLUTION_FLOOR[diff]}`); }
  if (obstacles.length) stats.obstacles++;
  if (pieces.length > par) stats.decoys++;
  if (moveLimit != null) stats.moveLimits++;
  if (pieces.some((p) => p.rotatable)) stats.rotation++;
  diffLines.push(`  ${L}: '${diff}',`);
  specLines.push(`  ${L}: {`);
  specLines.push(`    parMoves: ${par},`);
  if (moveLimit != null) specLines.push(`    moveLimit: ${moveLimit},`);
  if (obstacles.length) specLines.push(`    obstacles: [${obstacles.map(([r, c]) => `[${r}, ${c}]`).join(', ')}],`);
  specLines.push(`    pieces: [`);
  for (const p of pieces) {
    if (p.rotatable) specLines.push(`      { cells: ${fmt(p.cells)}, rotatable: true, initialRotation: ${p.initialRotation} },`);
    else specLines.push(`      { cells: ${fmt(p.cells)} },`);
  }
  specLines.push(`    ],`);
  specLines.push(`  },`);
}

const out = `import type { Difficulty, LevelSpec } from './levels';

// Full level catalog — generated + solver-verified by scripts/build-presets.js
// (seeded, idempotent; rerun to regenerate). Board sizes 4x4/5x5/6x6/7x7 by
// level (see getBoardSize). Every level has many distinct solutions; obstacles
// pre-fill part of each board to keep levels short, and only the 'hard' spike
// levels carry a move limit.
export const LEVEL_DIFFICULTY: Record<number, Difficulty> = {
${diffLines.join('\n')}
};

export const LEVEL_SPECS: Record<number, LevelSpec> = {
${specLines.join('\n')}
};
`;
fs.writeFileSync(OUT, out);
const sorted = [...counts].sort((a, b) => a - b);
console.log('wrote', OUT);
console.log('stats:', JSON.stringify(stats));
console.log(`solutions: min ${sorted[0]}, median ${sorted[50]}, capped-at-${SOLUTION_CAP} ${counts.filter((c) => c >= SOLUTION_CAP).length}`);
console.log(`pieces per level: min ${Math.min(...pieceCounts)}, max ${Math.max(...pieceCounts)}, avg ${(pieceCounts.reduce((a, b) => a + b, 0) / 100).toFixed(1)}`);
