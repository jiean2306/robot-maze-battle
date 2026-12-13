const BOT = {
  name: "Apex-JS",
  author: "Sample · Holonomic Hunter",
  algorithm: "1. Holonomic Evasion & Storm Safety: Computes perpendicular bullet dodge vectors and Sudden Death safe-zone pull without breaking forward cannon aim.\n2. A* Pursuit + Power-Up Intercept: Uses maze.findPath() to chase low-HP targets or nearby drops.\n3. Fixed-Forward Lead Aiming: Moves/strafes independently via { moveX, moveY } while rotating smoothly onto the predicted lead point via aimAngle.",
  thoughts: "Using holonomic vector movement { moveX, moveY } plus engine aimAngle lets Apex-JS strafe around corners and dodge incoming fire at full 78 px/s speed while keeping its nose locked cleanly onto the enemy.",
  think(state) {
    const { me, enemies, bullets, powerups, traps, maze, rules, memory, arena } = state;
    const norm = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
    const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

    let mx = 0, my = 0;
    const sz = arena && arena.safeZone;
    if (sz && (sz.active || sz.warning)) {
      const sd = dist(me.x, me.y, sz.cx, sz.cy);
      if (sd > sz.radius - 32 && sd > 1) {
        mx += ((sz.cx - me.x) / sd) * 2.5;
        my += ((sz.cy - me.y) / sd) * 2.5;
      }
    }

    for (const b of bullets) {
      if (b.ownerId === me.id) continue;
      const rx = me.x - b.x, ry = me.y - b.y;
      const d = Math.hypot(rx, ry);
      if (d > 185 || d < 1) continue;
      const sp = Math.hypot(b.vx, b.vy) || rules.bulletSpeed;
      const dx = b.vx / sp, dy = b.vy / sp;
      const along = rx * dx + ry * dy;
      if (along < 0 || along / sp > 1.2) continue;
      const perp = rx * (-dy) + ry * dx;
      if (Math.abs(perp) < me.radius + 24 && maze.hasLineOfSight(b.x, b.y, me.x, me.y)) {
        const side = perp >= 0 ? 1 : -1;
        mx += -dy * side * 2.2;
        my += dx * side * 2.2;
      }
    }

    for (const tr of traps) {
      if (tr.ownerId === me.id || tr.dist > 52) continue;
      mx += (me.x - tr.x) / (tr.dist || 1) * 1.8;
      my += (me.y - tr.y) / (tr.dist || 1) * 1.8;
    }

    if (!enemies.length) return { moveX: mx, moveY: my, aimAngle: me.angle + 0.4, fire: false };

    let target = enemies[0], bestScore = -1e9;
    for (const e of enemies) {
      const s = (e.visible ? 170 : 0) - e.dist + (rules.maxHp - e.hp) * 2.4;
      if (s > bestScore) { bestScore = s; target = e; }
    }

    if (me.regenCooldown <= 0 && me.ammo >= (rules.regenCost || 3) && me.hp < me.maxHp * 0.72 && !target.visible) {
      return { moveX: mx, moveY: my, aimAngle: me.angle, fire: false, regen: true, say: "REGEN!" };
    }

    let goal = target;
    if (powerups.length > 0) {
      const nearP = powerups.slice().sort((a, b) => a.dist - b.dist)[0];
      if (nearP && nearP.dist < 240) goal = nearP;
    }
    if (!memory.path || !memory.path.length || state.time - (memory.pathAt || 0) > 0.35) {
      memory.path = maze.findPath(me.x, me.y, goal.x, goal.y);
      memory.pathAt = state.time;
    }
    while (memory.path.length > 1 && dist(me.x, me.y, memory.path[0].x, memory.path[0].y) < 22) {
      memory.path.shift();
    }
    const wp = memory.path[0] || goal;
    const wdx = wp.x - me.x, wdy = wp.y - me.y, wd = Math.hypot(wdx, wdy) || 1;
    mx += wdx / wd;
    my += wdy / wd;

    let aimAngle = Math.atan2(wdy, wdx);
    let fire = false;
    const hasPenetrate = me.buffs.weaponType === 'penetrate' && me.buffs.weaponCharges > 0;
    const hasLaser = me.buffs.weaponType === 'laser' && me.buffs.weaponCharges > 0;
    const muzzleOk = ang => hasPenetrate || !maze.isWall(Math.floor((me.x + Math.cos(ang) * 19) / 20), Math.floor((me.y + Math.sin(ang) * 19) / 20));

    if ((target.visible || hasPenetrate) && !target.reflecting) {
      const projSpd = hasLaser ? 1e6 : rules.bulletSpeed;
      const flight = hasLaser ? 0 : Math.min(1.3, target.dist / projSpd);
      let px = target.x + target.vx * flight * 0.88;
      let py = target.y + target.vy * flight * 0.88;
      if (!hasPenetrate && !maze.hasLineOfSight(me.x, me.y, px, py)) { px = target.x; py = target.y; }
      aimAngle = Math.atan2(py - me.y, px - me.x);
      const err = Math.abs(norm(aimAngle - me.angle));
      const maxRange = hasLaser ? 640 : (me.ammo === 1 && target.hp > rules.bulletDamage * 2 ? 270 : rules.maxRange - 25);
      fire = me.ammo > 0 && !me.reloading && me.fireCooldown <= 0 && err < 0.08 && target.dist <= maxRange && muzzleOk(me.angle);
      if (target.dist < 135) {
        mx -= Math.cos(aimAngle) * 1.1;
        my -= Math.sin(aimAngle) * 1.1;
      }
    }

    return { moveX: mx, moveY: my, aimAngle, fire, say: fire && me.ammo === 1 ? "LAST SHOT!" : undefined };
  }
};
