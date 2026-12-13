const BOT = {
  name: "Prism-JS",
  author: "Sample · Ricochet Math",
  algorithm: "1. Exact traceShot() Multi-Bounce Solver: Evaluates 36 angles using maze.traceShot() + segmentCircleHit(), prioritizing +15% Pillar boosts and 3× Splitter/Turbo/Range special walls.\n2. Holonomic Cover Strafe: Moves to safe angles and dodges bullets via { moveX, moveY } while snapping aimAngle directly onto the bank-shot line.\n3. Storm Awareness: Pulls inward if Sudden Death activates.",
  thoughts: "With full vector movement and traceShot() simulation, Prism-JS can peek corners just enough to fire boosted multi-bounce shots while dodging return fire.",
  think(state) {
    const { me, enemies, bullets, maze, rules, memory, arena } = state;
    const norm = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
    let mx = 0, my = 0;

    const sz = arena && arena.safeZone;
    if (sz && (sz.active || sz.warning)) {
      const sd = Math.hypot(me.x - sz.cx, me.y - sz.cy);
      if (sd > sz.radius - 30 && sd > 1) {
        mx += ((sz.cx - me.x) / sd) * 2.4;
        my += ((sz.cy - me.y) / sd) * 2.4;
      }
    }

    for (const b of bullets) {
      if (b.ownerId === me.id) continue;
      const rx = me.x - b.x, ry = me.y - b.y;
      const d = Math.hypot(rx, ry);
      if (d > 190 || d < 1) continue;
      const sp = Math.hypot(b.vx, b.vy) || rules.bulletSpeed;
      const dx = b.vx / sp, dy = b.vy / sp;
      const along = rx * dx + ry * dy;
      if (along < 0 || along / sp > 1.2) continue;
      const perp = rx * (-dy) + ry * dx;
      if (Math.abs(perp) < me.radius + 24) {
        const side = perp >= 0 ? 1 : -1;
        mx += -dy * side * 2.2;
        my += dx * side * 2.2;
      }
    }

    if (!enemies.length) return { moveX: mx, moveY: my, aimAngle: me.angle + 0.4, fire: false };
    const target = enemies.reduce((a, b) => (a.dist < b.dist ? a : b));
    const muzzleOk = ang => !maze.isWall(Math.floor((me.x + Math.cos(ang) * 19) / 20), Math.floor((me.y + Math.sin(ang) * 19) / 20));

    if (me.reloading || me.ammo <= 0) {
      memory.bankAngle = null;
    } else if (state.time - (memory.probeAt || 0) > 0.16) {
      memory.probeAt = state.time;
      memory.bankAngle = null;
      memory.bankTag = '';
      const steps = 36;
      let bestScore = -1e9;
      const hasUltra = me.buffs.weaponType === 'ultra_ricochet' && me.buffs.weaponCharges > 0;
      const sRange = hasUltra ? 1350 : rules.maxRange - 15;
      const sBounces = hasUltra ? 5 : Math.min(3, rules.maxBounces);
      for (let i = 0; i < steps; i++) {
        const ang = -Math.PI + ((i + Math.random()) / steps) * Math.PI * 2;
        if (!muzzleOk(ang)) continue;
        const ox = me.x + Math.cos(ang) * 19, oy = me.y + Math.sin(ang) * 19;
        const tr = maze.traceShot(ox, oy, ang, sRange, sBounces);
        for (const seg of tr.segments) {
          if (seg.bounceIndex < 1) continue;
          for (const e of enemies) {
            if (e.reflecting) continue;
            if (maze.segmentCircleHit(seg.x1, seg.y1, seg.x2, seg.y2, e.x, e.y, 17) !== null) {
              const specialBonus = tr.specialTilesHit.length * 60 + (tr.hitPillar ? 110 : 0);
              const sc = 200 + specialBonus - seg.bounceIndex * 35 + (!e.visible ? 80 : 0);
              if (sc > bestScore) {
                bestScore = sc;
                memory.bankAngle = ang;
                memory.bankTag = tr.hitPillar ? 'PILLAR BANK!' : (tr.specialTilesHit.length ? 'SPECIAL BANK!' : 'CALCULATED!');
              }
            }
          }
        }
      }
    }

    if (me.ammo > 0 && !me.reloading && memory.bankAngle !== null && (!target.visible || me.ammo >= 2)) {
      const err = Math.abs(norm(memory.bankAngle - me.angle));
      const fire = err < 0.065 && me.fireCooldown <= 0 && muzzleOk(me.angle);
      return {
        moveX: mx * 0.6,
        moveY: my * 0.6,
        aimAngle: memory.bankAngle,
        fire,
        say: fire ? memory.bankTag : undefined
      };
    }

    if (me.ammo > 0 && !me.reloading && target.visible && !target.reflecting && target.dist < 400) {
      const flight = Math.min(1.2, target.dist / rules.bulletSpeed);
      const aim = Math.atan2(target.y + target.vy * flight * 0.85 - me.y, target.x + target.vx * flight * 0.85 - me.x);
      const err = Math.abs(norm(aim - me.angle));
      const fire = err < 0.075 && me.fireCooldown <= 0 && muzzleOk(me.angle) && (me.ammo >= 2 || target.dist < 260);
      if (target.dist < 170) {
        mx -= Math.cos(aim) * 0.9;
        my -= Math.sin(aim) * 0.9;
      }
      return { moveX: mx, moveY: my, aimAngle: aim, fire };
    }

    if (!memory.path || !memory.path.length || state.time - (memory.pathAt || 0) > 0.4) {
      memory.path = maze.findPath(me.x, me.y, target.x, target.y);
      memory.pathAt = state.time;
    }
    while (memory.path.length > 1 && Math.hypot(memory.path[0].x - me.x, memory.path[0].y - me.y) < 22) {
      memory.path.shift();
    }
    const wp = memory.path[0] || target;
    const dx = wp.x - me.x, dy = wp.y - me.y, d = Math.hypot(dx, dy) || 1;
    mx += dx / d;
    my += dy / d;
    return { moveX: mx, moveY: my, aimAngle: Math.atan2(dy, dx), fire: false };
  }
};
