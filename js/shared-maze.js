(function (root) {
  'use strict';

  const TILE = 20;
  const GRID_W = 45;
  const GRID_H = 33;
  const CANVAS_W = 900;
  const CANVAS_H = 660;

  function specialTileName(t) {
    return t === 3 ? 'range' : t === 4 ? 'speed' : t === 5 ? 'spread' : null;
  }

  function getTileGrid(grid, tx, ty) {
    if (!grid || tx < 0 || ty < 0 || tx >= GRID_W || ty >= GRID_H) return 1;
    return grid[ty][tx];
  }

  function isWallGrid(grid, tx, ty) {
    return getTileGrid(grid, tx, ty) !== 0;
  }

  // Exact Amanatides-Woo DDA raycast given unit direction (dx, dy)
  function castRayDir(grid, ox, oy, dx, dy, maxDist) {
    let mapX = Math.floor(ox / TILE);
    let mapY = Math.floor(oy / TILE);

    if (isWallGrid(grid, mapX, mapY)) {
      const tt = getTileGrid(grid, mapX, mapY);
      return {
        hit: true,
        x: ox,
        y: oy,
        dist: 0,
        nx: -Math.sign(dx),
        ny: -Math.sign(dy),
        tileX: mapX,
        tileY: mapY,
        tileType: tt,
        isPillar: tt === 2,
        specialTile: specialTileName(tt)
      };
    }

    const deltaDistX = dx === 0 ? 1e30 : Math.abs(TILE / dx);
    const deltaDistY = dy === 0 ? 1e30 : Math.abs(TILE / dy);

    const stepX = dx < 0 ? -1 : 1;
    let sideDistX = dx < 0 ? ((ox / TILE) - mapX) * deltaDistX : (mapX + 1 - (ox / TILE)) * deltaDistX;
    const stepY = dy < 0 ? -1 : 1;
    let sideDistY = dy < 0 ? ((oy / TILE) - mapY) * deltaDistY : (mapY + 1 - (oy / TILE)) * deltaDistY;

    let dist = 0;
    let side = 0;

    for (let iter = 0; iter < 120; iter++) {
      if (sideDistX < sideDistY) {
        dist = sideDistX;
        sideDistX += deltaDistX;
        mapX += stepX;
        side = 0;
      } else {
        dist = sideDistY;
        sideDistY += deltaDistY;
        mapY += stepY;
        side = 1;
      }

      if (dist > maxDist) {
        return {
          hit: false,
          x: ox + dx * maxDist,
          y: oy + dy * maxDist,
          dist: maxDist,
          nx: 0,
          ny: 0,
          tileX: mapX,
          tileY: mapY,
          tileType: 0,
          isPillar: false,
          specialTile: null
        };
      }

      if (isWallGrid(grid, mapX, mapY)) {
        const tt = getTileGrid(grid, mapX, mapY);
        return {
          hit: true,
          x: ox + dx * dist,
          y: oy + dy * dist,
          dist,
          nx: side === 0 ? -stepX : 0,
          ny: side === 1 ? -stepY : 0,
          tileX: mapX,
          tileY: mapY,
          tileType: tt,
          isPillar: tt === 2,
          specialTile: specialTileName(tt)
        };
      }
    }

    return {
      hit: false,
      x: ox + dx * maxDist,
      y: oy + dy * maxDist,
      dist: maxDist,
      nx: 0,
      ny: 0,
      tileX: mapX,
      tileY: mapY,
      tileType: 0,
      isPillar: false,
      specialTile: null
    };
  }

  function castRayGrid(grid, ox, oy, angle, maxDist) {
    return castRayDir(grid, ox, oy, Math.cos(angle), Math.sin(angle), maxDist);
  }

  function hasLineOfSightGrid(grid, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const d = Math.hypot(dx, dy);
    if (d < 1) return true;
    const res = castRayDir(grid, x1, y1, dx / d, dy / d, d);
    return !res.hit || res.dist >= d - 2;
  }

  function nearestWalkableGrid(walkableCenter, x, y) {
    const cx = Math.max(1, Math.min(GRID_W - 2, Math.floor(x / TILE)));
    const cy = Math.max(1, Math.min(GRID_H - 2, Math.floor(y / TILE)));
    if (walkableCenter && walkableCenter[cy] && walkableCenter[cy][cx]) {
      return { tx: cx, ty: cy };
    }

    let best = null;
    let bestD = 1e9;
    for (let r = 1; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx > 0 && ny > 0 && nx < GRID_W - 1 && ny < GRID_H - 1 && walkableCenter && walkableCenter[ny] && walkableCenter[ny][nx]) {
            const d = dx * dx + dy * dy;
            if (d < bestD) {
              bestD = d;
              best = { tx: nx, ty: ny };
            }
          }
        }
      }
      if (best) return best;
    }
    return { tx: 2, ty: 2 };
  }

  function findPathGrid(walkableCenter, sx, sy, gx, gy) {
    if (!walkableCenter) return [];
    const start = nearestWalkableGrid(walkableCenter, sx, sy);
    const goal = nearestWalkableGrid(walkableCenter, gx, gy);
    if (start.tx === goal.tx && start.ty === goal.ty) {
      return [{ x: goal.tx * TILE + TILE * 0.5, y: goal.ty * TILE + TILE * 0.5 }];
    }

    const total = GRID_W * GRID_H;
    const gScore = new Float32Array(total).fill(1e9);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const sIdx = start.ty * GRID_W + start.tx;
    const gIdx = goal.ty * GRID_W + goal.tx;
    gScore[sIdx] = 0;

    const open = [{ idx: sIdx, f: Math.abs(goal.tx - start.tx) + Math.abs(goal.ty - start.ty) }];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    while (open.length > 0) {
      let bp = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bp].f) bp = i;
      }
      const cur = open.splice(bp, 1)[0];
      if (cur.idx === gIdx) break;
      if (closed[cur.idx]) continue;
      closed[cur.idx] = 1;

      const cx = cur.idx % GRID_W;
      const cy = (cur.idx - cx) / GRID_W;
      const cg = gScore[cur.idx];

      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx <= 0 || ny <= 0 || nx >= GRID_W - 1 || ny >= GRID_H - 1) continue;
        if (!walkableCenter[ny][nx]) continue;
        const nIdx = ny * GRID_W + nx;
        if (closed[nIdx]) continue;
        const tg = cg + 1;
        if (tg < gScore[nIdx]) {
          gScore[nIdx] = tg;
          cameFrom[nIdx] = cur.idx;
          open.push({ idx: nIdx, f: tg + Math.abs(goal.tx - nx) + Math.abs(goal.ty - ny) });
        }
      }
    }

    if (cameFrom[gIdx] === -1) return [];
    const raw = [];
    let cur = gIdx;
    while (cur !== -1 && cur !== sIdx) {
      const tx = cur % GRID_W;
      const ty = (cur - tx) / GRID_W;
      raw.push({ x: tx * TILE + TILE * 0.5, y: ty * TILE + TILE * 0.5 });
      cur = cameFrom[cur];
    }
    raw.reverse();

    const smooth = [];
    for (let i = 0; i < raw.length; i++) {
      if (i === 0 || i === raw.length - 1) {
        smooth.push(raw[i]);
      } else {
        const prev = raw[i - 1];
        const next = raw[i + 1];
        const sameX = prev.x === raw[i].x && raw[i].x === next.x;
        const sameY = prev.y === raw[i].y && raw[i].y === next.y;
        if (!sameX && !sameY) smooth.push(raw[i]);
      }
    }
    return smooth;
  }

  function segmentCircleHitDir(x1, y1, dx, dy, segLen, cx, cy, r) {
    const fx = x1 - cx;
    const fy = y1 - cy;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - r * r;
    let disc = b * b - 4 * c;
    if (disc < 0) return null;
    disc = Math.sqrt(disc);
    const t1 = (-b - disc) * 0.5;
    if (t1 >= 0 && t1 <= segLen) return t1;
    const t2 = (-b + disc) * 0.5;
    if (t2 >= 0 && t2 <= segLen) return t2;
    return null;
  }

  function segmentCircleHitSeg(x1, y1, x2, y2, cx, cy, r) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const len = Math.hypot(sx, sy);
    if (len < 1e-6) return Math.hypot(cx - x1, cy - y1) <= r ? 0 : null;
    return segmentCircleHitDir(x1, y1, sx / len, sy / len, len, cx, cy, r);
  }

  function traceShotGrid(grid, ox, oy, angle, maxRange, maxBounces) {
    let capBounces = Math.max(0, Math.min(12, Math.floor(maxBounces === undefined ? 3 : maxBounces)));
    let x = ox;
    let y = oy;
    let dx = Math.cos(angle);
    let dy = Math.sin(angle);
    let remaining = Math.max(1, Number(maxRange) || 550);
    let bounces = 0;
    let totalDist = 0;
    let hitPillar = false;
    let supercharged = false;
    const points = [{ x, y }];
    const segments = [];
    const specialTilesHit = [];

    for (let seg = 0; seg <= capBounces && remaining > 1; seg++) {
      const r = castRayDir(grid, x, y, dx, dy, remaining);
      const len = r.dist;
      segments.push({
        x1: x,
        y1: y,
        x2: r.x,
        y2: r.y,
        len,
        bounceIndex: bounces,
        supercharged,
        tileType: r.tileType
      });
      points.push({ x: r.x, y: r.y });
      totalDist += len;
      remaining -= len;
      if (!r.hit) break;
      if (r.tileType === 3) {
        remaining += 350;
        capBounces = Math.min(12, capBounces + 2);
      }
      if (r.specialTile) specialTilesHit.push(r.specialTile);
      if (bounces >= capBounces) break;
      if (r.isPillar) {
        hitPillar = true;
        supercharged = true;
      }
      if (r.nx !== 0) dx = -dx;
      if (r.ny !== 0) dy = -dy;
      x = r.x + r.nx * 0.75;
      y = r.y + r.ny * 0.75;
      bounces++;
    }

    return { points, segments, bounces, hitPillar, specialTilesHit, totalDist };
  }

  function scanGridCaches(grid) {
    const pillarsCache = [];
    const specialTilesCache = [];
    if (grid) {
      for (let ty = 0; ty < GRID_H; ty++) {
        for (let tx = 0; tx < GRID_W; tx++) {
          const cell = grid[ty][tx];
          if (cell === 2) {
            pillarsCache.push({ tx, ty, x: tx * TILE + 10, y: ty * TILE + 10 });
          } else if (cell >= 3 && cell <= 5) {
            specialTilesCache.push({
              tx,
              ty,
              x: tx * TILE + 10,
              y: ty * TILE + 10,
              tileType: cell,
              type: specialTileName(cell)
            });
          }
        }
      }
    }
    return { pillarsCache, specialTilesCache };
  }

  function createMazeApi(grid, walkableCenter, precomputedCaches) {
    const caches = precomputedCaches || scanGridCaches(grid);
    return {
      tileSize: TILE,
      gridW: GRID_W,
      gridH: GRID_H,
      width: CANVAS_W,
      height: CANVAS_H,
      getTile: (tx, ty) => getTileGrid(grid, tx, ty),
      isWall: (tx, ty) => isWallGrid(grid, tx, ty),
      castRay: (ox, oy, angle, maxDist) => castRayGrid(grid, ox, oy, angle, maxDist),
      hasLineOfSight: (x1, y1, x2, y2) => hasLineOfSightGrid(grid, x1, y1, x2, y2),
      findPath: (sx, sy, gx, gy) => findPathGrid(walkableCenter, sx, sy, gx, gy),
      traceShot: (ox, oy, angle, maxRange = 550, maxBounces = 3) =>
        traceShotGrid(grid, ox, oy, angle, maxRange, maxBounces),
      segmentCircleHit: (x1, y1, x2, y2, cx, cy, r) => segmentCircleHitSeg(x1, y1, x2, y2, cx, cy, r),
      getPillars: () => caches.pillarsCache.map(p => ({ tx: p.tx, ty: p.ty, x: p.x, y: p.y })),
      getSpecialTiles: () =>
        caches.specialTilesCache.map(s => ({
          tx: s.tx,
          ty: s.ty,
          x: s.x,
          y: s.y,
          tileType: s.tileType,
          type: s.type
        }))
    };
  }

  // Serializes the exact shared geometry core for Web Workers so there is zero drift
  function getWorkerMazeHelperSource() {
    return [
      `const TILE = ${TILE}, GRID_W = ${GRID_W}, GRID_H = ${GRID_H}, CANVAS_W = ${CANVAS_W}, CANVAS_H = ${CANVAS_H};`,
      specialTileName.toString(),
      getTileGrid.toString(),
      isWallGrid.toString(),
      castRayDir.toString(),
      castRayGrid.toString(),
      hasLineOfSightGrid.toString(),
      nearestWalkableGrid.toString(),
      findPathGrid.toString(),
      segmentCircleHitDir.toString(),
      segmentCircleHitSeg.toString(),
      traceShotGrid.toString(),
      scanGridCaches.toString(),
      createMazeApi.toString()
    ].join('\n');
  }

  const MazeCore = {
    TILE,
    GRID_W,
    GRID_H,
    CANVAS_W,
    CANVAS_H,
    specialTileName,
    getTileGrid,
    isWallGrid,
    castRayDir,
    castRayGrid,
    hasLineOfSightGrid,
    nearestWalkableGrid,
    findPathGrid,
    segmentCircleHitDir,
    segmentCircleHitSeg,
    traceShotGrid,
    scanGridCaches,
    createMazeApi,
    getWorkerMazeHelperSource
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MazeCore;
  }
  root.MazeBots = root.MazeBots || {};
  root.MazeBots.MazeCore = MazeCore;
})(typeof window !== 'undefined' ? window : globalThis);
