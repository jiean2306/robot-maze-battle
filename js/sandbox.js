(function (root) {
  'use strict';

  const MAX_BRAIN_BYTES = 64000;
  const BLOCKED_WORKER_GLOBALS = [
    'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts',
    'indexedDB', 'caches', 'BroadcastChannel', 'navigator', 'location',
    'self', 'globalThis', 'postMessage', 'onmessage', 'close'
  ];
  const BLOCKED_SYNC_GLOBALS = [
    'window', 'document', 'localStorage', 'sessionStorage', 'fetch',
    'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches',
    'BroadcastChannel', 'navigator', 'location', 'globalThis', 'self',
    'postMessage', 'onmessage', 'close'
  ];

  function getMazeCore() {
    const core = root.MazeBots && root.MazeBots.MazeCore;
    if (!core) throw new Error('MazeCore must be loaded before Sandbox');
    return core;
  }

  function stripCodeFences(raw) {
    let s = String(raw || '').trim();
    const fenceMatch = s.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
      s = fenceMatch[1].trim();
    }
    s = s.replace(/^\s*export\s+default\s+/m, 'const BOT = ');
    s = s.replace(/^\s*module\.exports\s*=\s*/m, 'const BOT = ');
    return s;
  }

  function normalizeAction(act) {
    const a = act && typeof act === 'object' ? act : {};
    const hasVec = Number.isFinite(a.moveX) || Number.isFinite(a.moveY);
    let moveX = null;
    let moveY = null;
    if (hasVec) {
      let mx = Number.isFinite(a.moveX) ? a.moveX : 0;
      let my = Number.isFinite(a.moveY) ? a.moveY : 0;
      const mag = Math.hypot(mx, my);
      if (mag > 1) {
        mx /= mag;
        my /= mag;
      }
      moveX = mx;
      moveY = my;
    }
    const aimAngle = Number.isFinite(a.aimAngle) ? a.aimAngle : null;
    const throttle = Number.isFinite(a.throttle) ? Math.max(-1, Math.min(1, a.throttle)) : 0;
    const turn = Number.isFinite(a.turn) ? Math.max(-1, Math.min(1, a.turn)) : 0;
    return {
      moveX,
      moveY,
      aimAngle,
      throttle,
      turn,
      fire: Boolean(a.fire),
      regen: Boolean(a.regen),
      say: typeof a.say === 'string' ? a.say.trim().slice(0, 22) : ''
    };
  }

  function cleanBotSlug(botName) {
    return String(botName || 'bot').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 28) || 'bot';
  }

  function getBrainKeyV2(botName) {
    return `mazebots_brain_v2_${cleanBotSlug(botName)}`;
  }

  function getBrainKeyV1(slotId, botName) {
    const legacyClean = String(botName || 'bot').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 24);
    return `mazebots_brain_v1_s${slotId}_${legacyClean}`;
  }

  function sanitizeBrainData(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    try {
      const json = JSON.stringify(raw);
      if (json.length > MAX_BRAIN_BYTES) {
        return {
          _truncated: true,
          summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 140) : 'Brain exceeded 64KB cap'
        };
      }
      return JSON.parse(json);
    } catch (_) {
      return {};
    }
  }

  function parseStoredBrainRecord(raw) {
    const empty = {
      meta: { matches: 0, wins: 0, totalKills: 0, totalDamage: 0, logs: [] },
      data: {}
    };
    if (!raw) return empty;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return empty;
      return {
        meta: {
          matches: Number(parsed.meta?.matches) || 0,
          wins: Number(parsed.meta?.wins) || 0,
          totalKills: Number(parsed.meta?.totalKills) || 0,
          totalDamage: Number(parsed.meta?.totalDamage) || 0,
          logs: Array.isArray(parsed.meta?.logs) ? parsed.meta.logs.slice(0, 14) : []
        },
        data: sanitizeBrainData(parsed.data)
      };
    } catch (_) {
      return empty;
    }
  }

  function loadBotBrainRecord(slotId, botName) {
    try {
      const v2Raw = localStorage.getItem(getBrainKeyV2(botName));
      if (v2Raw) return parseStoredBrainRecord(v2Raw);
      // Migrate legacy slot-bound v1 brain automatically if present
      if (slotId !== undefined && slotId !== null) {
        const v1Raw = localStorage.getItem(getBrainKeyV1(slotId, botName));
        if (v1Raw) {
          const rec = parseStoredBrainRecord(v1Raw);
          try {
            localStorage.setItem(getBrainKeyV2(botName), JSON.stringify(rec));
          } catch (_) {}
          return rec;
        }
      }
    } catch (_) {}
    return parseStoredBrainRecord(null);
  }

  function saveBotBrainRecord(slotId, botName, newBrainData, matchReport) {
    const rec = loadBotBrainRecord(slotId, botName);
    const cleanData = sanitizeBrainData(newBrainData);
    rec.data = cleanData;
    if (matchReport) {
      rec.meta.matches += 1;
      if (matchReport.won) rec.meta.wins += 1;
      rec.meta.totalKills += matchReport.kills || 0;
      rec.meta.totalDamage += matchReport.damageDealt || 0;
      const summary =
        (typeof cleanData.summary === 'string' && cleanData.summary.trim()) ||
        (typeof cleanData.lastLesson === 'string' && cleanData.lastLesson.trim()) ||
        `Completed match #${rec.meta.matches} (${matchReport.won ? 'WIN' : `#${matchReport.rank}`}, ${matchReport.accuracy}% acc)`;
      rec.meta.logs.unshift({
        match: rec.meta.matches,
        won: Boolean(matchReport.won),
        rank: matchReport.rank,
        kills: matchReport.kills,
        acc: matchReport.accuracy,
        summary: summary.slice(0, 180)
      });
      if (rec.meta.logs.length > 14) rec.meta.logs.length = 14;
    }
    try {
      localStorage.setItem(getBrainKeyV2(botName), JSON.stringify(rec));
    } catch (_) {}
    return rec;
  }

  function resetBotBrainRecord(slotId, botName) {
    try {
      localStorage.removeItem(getBrainKeyV2(botName));
      if (slotId !== undefined && slotId !== null) {
        localStorage.removeItem(getBrainKeyV1(slotId, botName));
      }
    } catch (_) {}
  }

  function exportBrainJson(slotId, botName) {
    const rec = loadBotBrainRecord(slotId, botName);
    return JSON.stringify({
      format: 'mazebots-brain-v2',
      botName: String(botName || 'Bot'),
      exportedAt: new Date().toISOString(),
      meta: rec.meta,
      data: rec.data
    }, null, 2);
  }

  function importBrainJson(slotId, botName, rawJsonStr) {
    let parsed;
    try {
      parsed = JSON.parse(String(rawJsonStr || ''));
    } catch (_) {
      return { ok: false, error: 'Invalid JSON file.' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Brain JSON must be an object.' };
    }
    const rawData = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    const jsonSize = JSON.stringify(rawData).length;
    if (jsonSize > MAX_BRAIN_BYTES) {
      return { ok: false, error: `Brain data exceeds 64KB cap (${Math.round(jsonSize / 1024)}KB).` };
    }
    const cleanData = sanitizeBrainData(rawData);
    const metaIn = parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {};
    const rec = {
      meta: {
        matches: Math.max(0, Number(metaIn.matches) || 0),
        wins: Math.max(0, Number(metaIn.wins) || 0),
        totalKills: Math.max(0, Number(metaIn.totalKills) || 0),
        totalDamage: Math.max(0, Number(metaIn.totalDamage) || 0),
        logs: Array.isArray(metaIn.logs) ? metaIn.logs.slice(0, 14) : []
      },
      data: cleanData
    };
    try {
      localStorage.setItem(getBrainKeyV2(botName), JSON.stringify(rec));
    } catch (err) {
      return { ok: false, error: 'Failed to save to localStorage.' };
    }
    return { ok: true, record: rec };
  }

  function buildWorkerBootstrapSource() {
    const mazeHelperSrc = getMazeCore().getWorkerMazeHelperSource();
    const blockedParams = BLOCKED_WORKER_GLOBALS.map(n => `'${n}'`).join(', ');
    const undefinedArgs = BLOCKED_WORKER_GLOBALS.map(() => 'undefined').join(', ');

    return `
      'use strict';
      ${mazeHelperSrc}
      let grid = null, walkableCenter = null, mazeApi = null, botThink = null, botOnMatchEnd = null, memory = {}, brain = {};

      function normalizeAction(act) {
        const a = act && typeof act === 'object' ? act : {};
        const hasVec = Number.isFinite(a.moveX) || Number.isFinite(a.moveY);
        let moveX = null, moveY = null;
        if (hasVec) {
          let mx = Number.isFinite(a.moveX) ? a.moveX : 0;
          let my = Number.isFinite(a.moveY) ? a.moveY : 0;
          const mag = Math.hypot(mx, my);
          if (mag > 1) { mx /= mag; my /= mag; }
          moveX = mx; moveY = my;
        }
        const aimAngle = Number.isFinite(a.aimAngle) ? a.aimAngle : null;
        const throttle = Number.isFinite(a.throttle) ? Math.max(-1, Math.min(1, a.throttle)) : 0;
        const turn = Number.isFinite(a.turn) ? Math.max(-1, Math.min(1, a.turn)) : 0;
        return {
          moveX, moveY, aimAngle, throttle, turn,
          fire: Boolean(a.fire),
          regen: Boolean(a.regen),
          say: typeof a.say === 'string' ? a.say.trim().slice(0, 22) : ''
        };
      }

      self.onmessage = function(ev) {
        const msg = ev.data;
        if (msg.type === 'init') {
          grid = msg.grid;
          walkableCenter = msg.walkableCenter;
          mazeApi = createMazeApi(grid, walkableCenter);
          memory = {};
          brain = (msg.brain && typeof msg.brain === 'object') ? msg.brain : {};
          try {
            const factory = new Function(
              ${blockedParams},
              msg.source + '\\n; if (typeof BOT !== "undefined") return BOT; if (typeof think === "function") return { think }; throw new Error("Code must define const BOT = { name, author, algorithm, thoughts, think(state) { ... } }");'
            );
            const obj = factory(${undefinedArgs});
            if (!obj || typeof obj.think !== 'function') throw new Error('BOT.think must be a function(state)');
            botThink = obj.think;
            botOnMatchEnd = typeof obj.onMatchEnd === 'function' ? obj.onMatchEnd : (typeof obj.learn === 'function' ? obj.learn : null);
            self.postMessage({
              type: 'ready',
              hasLearner: Boolean(botOnMatchEnd),
              meta: {
                name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 18) : '',
                author: typeof obj.author === 'string' ? obj.author.trim().slice(0, 28) : 'Custom AI',
                algorithm: typeof obj.algorithm === 'string' ? obj.algorithm.trim() : '',
                thoughts: typeof obj.thoughts === 'string' ? obj.thoughts.trim() : ''
              }
            });
          } catch (err) {
            self.postMessage({ type: 'error', error: err.message || String(err) });
          }
        } else if (msg.type === 'tick') {
          if (!botThink) return;
          const t0 = performance.now();
          try {
            const state = msg.state;
            state.maze = mazeApi;
            state.memory = memory;
            state.brain = brain;
            state.events = Array.isArray(state.events) ? state.events : [];
            const act = botThink(state);
            self.postMessage({
              type: 'action',
              reqId: msg.reqId,
              elapsedMs: performance.now() - t0,
              action: normalizeAction(act)
            });
          } catch (err) {
            self.postMessage({ type: 'error', error: err.message || String(err) });
          }
        } else if (msg.type === 'match_end') {
          let prevBrain = {};
          try {
            prevBrain = JSON.parse(JSON.stringify(brain || {}));
          } catch (_) {
            prevBrain = {};
          }
          try {
            if (botOnMatchEnd) {
              const ret = botOnMatchEnd(msg.report, brain);
              if (ret && typeof ret === 'object' && !Array.isArray(ret)) {
                brain = ret;
              }
            }
            const clean = JSON.parse(JSON.stringify(brain || {}));
            self.postMessage({
              type: 'brain_saved',
              brain: clean,
              summary: typeof clean.summary === 'string' ? clean.summary.slice(0, 180) : ''
            });
          } catch (err) {
            brain = prevBrain;
            self.postMessage({ type: 'brain_saved', brain: prevBrain, summary: 'Learning error: ' + (err.message || String(err)) });
          }
        }
      };
    `;
  }

  let workerBlobUrl = null;
  function getWorkerUrl() {
    if (!workerBlobUrl) {
      const blob = new Blob([buildWorkerBootstrapSource()], { type: 'application/javascript' });
      workerBlobUrl = URL.createObjectURL(blob);
    }
    return workerBlobUrl;
  }

  function compileSyncBot(cleanedSource) {
    const fn = new Function(
      ...BLOCKED_SYNC_GLOBALS,
      cleanedSource + '\n; if (typeof BOT !== "undefined") return BOT; if (typeof think === "function") return { think }; throw new Error("Missing BOT object or think(state)");'
    );
    return fn(...BLOCKED_SYNC_GLOBALS.map(() => undefined));
  }

  function buildDummyState(arenaRules, grid) {
    return {
      time: 0.1,
      arena: {
        width: 900,
        height: 660,
        safeZone: {
          active: false,
          warning: false,
          cx: 450,
          cy: 330,
          radius: 560,
          maxRadius: 560,
          dps: arenaRules.suddenDeathDps || 8,
          startsIn: arenaRules.suddenDeathStart || 45
        }
      },
      me: {
        id: 0, x: 50, y: 50, vx: 0, vy: 0, angle: 0.5, hp: arenaRules.maxHp, maxHp: arenaRules.maxHp,
        ammo: arenaRules.aiAmmo, maxAmmo: arenaRules.aiAmmo, reloading: false, reloadTimer: 0,
        fireCooldown: 0, regenCooldown: 0, radius: 14,
        buffs: { shieldHp: 0, shieldTimer: 0, reflectTimer: 0, speedTimer: 0, stunTimer: 0, weaponType: null, weaponCharges: 0 }
      },
      lidar: Array.from({ length: 15 }, (_, i) => ({
        relAngle: -2 + i * 0.28, worldAngle: -1.5 + i * 0.28, dist: 100, x: 100, y: 100,
        hitWall: true, hitPillar: false, tileType: 1, specialTile: null, hitEnemy: false
      })),
      enemies: [{
        id: 1, name: 'Dummy', x: 300, y: 200, vx: 0, vy: 0, angle: 0, hp: arenaRules.maxHp, maxHp: arenaRules.maxHp,
        isPlayer: false, dist: 290, visible: false, shieldHp: 0, reflecting: false,
        reloading: false, stunned: false, speedBoost: false, weaponType: null
      }],
      bullets: [],
      powerups: [],
      traps: [],
      events: [],
      rules: {
        maxAmmo: arenaRules.aiAmmo,
        reloadPerBullet: arenaRules.reloadPerBullet,
        maxHp: arenaRules.maxHp,
        playerMaxHp: arenaRules.playerHp,
        playerMaxAmmo: arenaRules.playerAmmo,
        playerAimbot: Boolean(arenaRules.playerAimbot),
        bulletDamage: arenaRules.bulletDamage,
        bulletSpeed: arenaRules.bulletSpeed,
        maxRange: arenaRules.maxRange,
        maxBounces: arenaRules.maxBounces,
        fogOfWar: Boolean(arenaRules.fogOfWar),
        suddenDeathStart: arenaRules.suddenDeathStart,
        suddenDeathDps: arenaRules.suddenDeathDps,
        regenCost: 3,
        regenPct: 0.10,
        regenCooldown: 10.0,
        botSpeed: 78,
        codeBotSpeed: 78,
        maxTurnRate: 4.0,
        fireCooldown: 0.36,
        muzzleOffset: 19,
        botRadius: 14,
        bulletRadius: 4,
        pickupRadius: 28,
        trapTriggerRadius: 27
      }
    };
  }

  function validateBotCode(rawSource, arenaRules, grid, walkableCenter) {
    const cleaned = stripCodeFences(rawSource);
    if (!cleaned) {
      return Promise.resolve({ ok: false, error: 'Code is empty. Paste a const BOT = { ... } script.' });
    }
    const dummyState = buildDummyState(arenaRules, grid);

    return new Promise(resolve => {
      try {
        const w = new Worker(getWorkerUrl());
        let meta = null;
        const timer = setTimeout(() => {
          w.terminate();
          resolve({ ok: false, error: 'Validation timed out (>600ms) — possible infinite loop.' });
        }, 600);

        w.onmessage = ev => {
          const d = ev.data;
          if (d.type === 'ready') {
            meta = d.meta;
            w.postMessage({ type: 'tick', reqId: 1, state: dummyState });
          } else if (d.type === 'action') {
            clearTimeout(timer);
            w.terminate();
            resolve({ ok: true, cleaned, meta, elapsedMs: d.elapsedMs, syncFallback: false });
          } else if (d.type === 'error') {
            clearTimeout(timer);
            w.terminate();
            resolve({ ok: false, error: d.error });
          }
        };

        w.onerror = err => {
          clearTimeout(timer);
          w.terminate();
          resolve({ ok: false, error: err.message || 'Worker syntax/runtime error' });
        };

        w.postMessage({ type: 'init', source: cleaned, grid, walkableCenter, brain: {} });
      } catch (e) {
        try {
          const obj = compileSyncBot(cleaned);
          if (!obj || typeof obj.think !== 'function') throw new Error('BOT.think must be a function');
          const t0 = performance.now();
          obj.think({
            ...dummyState,
            memory: {},
            brain: {},
            maze: getMazeCore().createMazeApi(grid, walkableCenter)
          });
          resolve({
            ok: true,
            cleaned,
            elapsedMs: performance.now() - t0,
            syncFallback: true,
            meta: {
              name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 18) : '',
              author: typeof obj.author === 'string' ? obj.author.trim().slice(0, 28) : 'Custom AI',
              algorithm: typeof obj.algorithm === 'string' ? obj.algorithm.trim() : '',
              thoughts: typeof obj.thoughts === 'string' ? obj.thoughts.trim() : ''
            }
          });
        } catch (syncErr) {
          resolve({ ok: false, error: syncErr.message || String(syncErr) });
        }
      }
    });
  }

  function createCodeBotRunner(bot, rawSource, grid, walkableCenter, activeCodeWorkers, onFeed) {
    const cleaned = stripCodeFences(rawSource);
    const savedRecord = loadBotBrainRecord(bot.slotId, bot.name);
    const runner = {
      worker: null,
      syncThink: null,
      syncOnMatchEnd: null,
      syncMemory: {},
      syncBrain: savedRecord.data,
      syncFallback: false,
      hasLearner: false,
      onBrainSaved: null,
      ready: false,
      pending: false,
      pendingSince: 0,
      pendingSimTime: 0,
      reqId: 0,
      lastAction: { moveX: null, moveY: null, aimAngle: null, throttle: 0, turn: 0, fire: false, regen: false, say: '' },
      error: null,
      // Online bots think on the friend's computer: allow for network round-trips
      timeoutMs: bot.remote ? 3000 : 650
    };

    try {
      // Online 1v1: a remote bot's "worker" is a network proxy (see netplay.js)
      const w = (bot.remote && root.MazeNet)
        ? root.MazeNet.createRemoteWorker(bot)
        : new Worker(getWorkerUrl());
      runner.worker = w;
      if (Array.isArray(activeCodeWorkers)) activeCodeWorkers.push(w);

      w.onmessage = ev => {
        const d = ev.data;
        if (d.type === 'ready') {
          runner.ready = true;
          runner.hasLearner = Boolean(d.hasLearner);
        } else if (d.type === 'action') {
          if (d.reqId !== undefined && d.reqId !== runner.reqId) return;
          runner.pending = false;
          runner.pendingSimTime = 0;
          runner.lastAction = d.action;
          if (Number.isFinite(d.elapsedMs)) {
            bot.thinkTotalMs += d.elapsedMs;
            bot.thinkTicks++;
            if (d.elapsedMs > bot.thinkMaxMs) bot.thinkMaxMs = d.elapsedMs;
          }
        } else if (d.type === 'brain_saved') {
          if (typeof runner.onBrainSaved === 'function') {
            const cb = runner.onBrainSaved;
            runner.onBrainSaved = null;
            cb(d.brain, d.summary);
          }
        } else if (d.type === 'error') {
          runner.pending = false;
          runner.pendingSimTime = 0;
          runner.error = d.error;
          bot.codeError = d.error;
          if (onFeed) onFeed(`${bot.name} code error: ${d.error}`, '#b71c1c');
        }
      };

      w.onerror = err => {
        runner.pending = false;
        runner.error = err.message || 'Worker error';
        bot.codeError = runner.error;
      };

      w.postMessage({ type: 'init', source: cleaned, grid, walkableCenter, brain: savedRecord.data });
    } catch (_) {
      try {
        const obj = compileSyncBot(cleaned);
        runner.syncThink = obj.think;
        runner.syncOnMatchEnd = typeof obj.onMatchEnd === 'function' ? obj.onMatchEnd : (typeof obj.learn === 'function' ? obj.learn : null);
        runner.hasLearner = Boolean(runner.syncOnMatchEnd);
        runner.syncFallback = true;
        runner.ready = true;
      } catch (err) {
        runner.error = err.message || String(err);
        bot.codeError = runner.error;
      }
    }

    return runner;
  }

  function generateAIPrompt(r) {
    const fogLine = r.fogOfWar
      ? 'ON — `state.enemies` ONLY contains enemies within 580px AND in direct Line-of-Sight. Use `state.memory` to remember last-seen positions & patrol corridors when no enemy is visible!'
      : 'OFF — `state.enemies` contains ALL living enemies on the map (each has a boolean `visible` Line-of-Sight flag within 580px).';
    const pillarDmg = Math.round(r.bulletDamage * 1.15);
    const ultraSpeed = Math.round(r.bulletSpeed * 1.2);
    const ultraRange = Math.max(1450, Math.round(r.maxRange * 2.5));
    const ultraBounces = Math.max(8, r.maxBounces + 5);
    const stormLine = r.suddenDeathStart > 0
      ? `Starts after \`${r.suddenDeathStart}s\` (5s warning, then shrinks over 35s from radius \`560px\` down to \`72px\` around center \`(450, 330)\`). Standing outside deals \`${r.suddenDeathDps} HP/s\`!`
      : 'Disabled for this match.';
    const aimbotLine = r.playerAimbot ? 'automatic Aimbot lock on every 2nd shot' : 'manual fixed-forward aim (Fair PvP)';

    return `You are competing in **Maze Bots**, a top-down 2D autonomous robot battle arena!
Your mission is to engineer a championship-grade JavaScript robot. We set up a **100% equalized battlefield** (identical speed, turn rate, acceleration, and cooldowns across all bots) and give you **full movement & aiming freedom** — design whatever combat, math, or self-learning strategy you want!

================================================================
1. EQUALIZED BATTLEFIELD & PHYSICS (100% FAIR ACROSS ALL ROBOTS)
================================================================
- **Arena & Grid**: \`900×660\` px canvas (\`45×33\` tiles, \`TILE = 20px\`). Corridors are 3 tiles (\`60px\`) wide; robot radius = \`14px\`.
- **Randomized Spawns**: Every match spawns robots at fresh open maze coordinates with random facing angles. Always read \`state.me\` and \`state.enemies\`.
- **Coordinates**: \`x\` right (\`0..900\`), \`y\` down (\`0..660\`). \`angle = 0\` faces East (+X), \`+PI/2\` faces South (+Y).
- **FIXED-FORWARD CANNON**: Your robot fires straight ahead along \`state.me.angle\` (tiny \`±0.032 rad\` spread).
- **MUZZLE WALL-CHECK**: Bullets spawn \`19px\` ahead of center. If that point is inside a wall tile, firing is silently blocked (EXCEPT with \`penetrate\`). Keep \`>= 20px\` nose clearance before shooting.
- **Equalized Movement & Firing Caps**:
  - Max Speed: \`78 px/s\` (smooth acceleration \`accel = 9.0/s\`).
  - Max Turn Rate: \`4.0 rad/s\` (\`~229°/s\`).
  - Fire Cooldown: \`0.36s\` | Max HP: \`${r.maxHp}\` | Magazine: \`${r.aiAmmo}\` | Reload: \`1 bullet / ${r.reloadPerBullet}s\`.
  - Human Player Opponents (if \`e.isPlayer === true\`): Max HP = \`${r.playerHp}\`, Magazine = \`${r.playerAmmo}\`, ${aimbotLine}.
- **FULL CONTROL FREEDOM (Choose Either Mode Each Tick!)**:
  - **Option A — Holonomic Vector + Aim Control (Recommended!):**
    Return \`{ moveX, moveY, aimAngle, fire, regen, say }\`:
    - \`moveX, moveY\`: Any 2D desired velocity vector (clamped to unit circle \`hypot <= 1\`). Lets you **strafe, kite, or dodge bullets perpendicular** while keeping your cannon aimed at the enemy!
    - \`aimAngle\`: Target world angle in radians — the engine rotates your chassis cleanly toward \`aimAngle\` at up to \`4.0 rad/s\` with **zero overshoot**! (Omit or \`null\` to face movement direction.)
  - **Option B — Classic Tank Control (Backwards-Compatible):**
    Return \`{ throttle, turn, fire, regen, say }\` where \`throttle\` is \`-1..1\` (reverse is 72% speed) and \`turn\` is \`-1..1\`.
- **Sudden Death Safe Zone (\`state.arena.safeZone\`)**:
  ${stormLine}
  Read \`state.arena.safeZone\` (\`{ active, warning, cx, cy, radius, maxRadius, dps, startsIn }\`) so you never get caught in the storm!
- **Tactical Regen (\`regen: true\`)**:
  Consumes \`3\` ammo to heal \`+10%\` of **current** HP (\`10.0s\` cooldown). Works best behind cover at 60–85% HP!
- **Standard Bullets & Hitboxes**:
  - \`${r.bulletDamage}\` dmg | \`${r.bulletSpeed} px/s\` | \`${r.maxRange}px\` range | up to \`${r.maxBounces}\` wall bounces.
  - Hit radius: \`16.6px\` (\`18px\` for Laser). **Your own bullets NEVER hurt you** unless reflected by an enemy's \`reflect_shield\`.
- **Special Walls & Pillars** (bounce bullets off them for upgrades):
  - \`tile === 2\` **Reinforced Pillar**: \`+15%\` dmg (\`${pillarDmg}\` HP) & \`+8%\` speed per bounce.
  - \`tile === 3\` **Range Booster (\`range\`)**: \`+350px\` max range & \`+2\` extra bounces.
  - \`tile === 4\` **Turbo Wall (\`speed\`)**: \`+45%\` projectile speed (up to \`2.4×\`).
  - \`tile === 5\` **3-Way Splitter (\`spread\`)**: Splits into a 3-way fan (\`0, ±16°\`, up to 2 split gens).
- **Fog of War**: ${fogLine}

================================================================
2. ALL 8 POWER-UPS (SPAWN AT 2s, THEN EVERY 5–10s, MAX 5 ON MAP)
================================================================
Pickup radius = \`28px\`. Picking up a new weapon replaces current special weapon charges:
1. \`piercing\` (2 shots): Passes through enemies AND **bypasses Energy Shields**.
2. \`penetrate\` (2 shots): Drills through up to 2 interior walls! **Ignores muzzle-wall block & shoots without LOS.**
3. \`speed\` (7.0s): \`+55%\` movement speed & \`+35%\` turn rate.
4. \`ultra_ricochet\` (2 shots): \`${ultraBounces}\` bounces, \`${ultraRange}px\` range, \`+20%\` speed (\`${ultraSpeed} px/s\`).
5. \`laser\` (1 shot): Instant hitscan beam with **2 wall bounces**, \`650px\` range, \`28\` HP dmg (blocked/reflected by \`reflecting\`).
6. \`shield\` (10.0s): \`45 HP\` barrier (bypassed only by \`piercing\`).
7. \`trap\` (instant): Proximity mine (arms in \`1.25s\`, lasts \`24s\`, \`27px\` trigger, \`30\` dmg + \`1.5s\` stun). Safe for owner.
8. \`reflect_shield\` (6.0s): Reflects enemy bullets back (flips ownership!) & blocks lasers. **Do not shoot enemies with \`e.reflecting === true\`!**

================================================================
3. COMPLETE BOT API — \`think(state)\` (~30Hz SANDBOXED WEB WORKER)
================================================================
- **Budget**: Keep \`think(state)\` under **2ms/tick** (250ms hard cap). No DOM/network/imports.
- **\`state.time\`**: Match elapsed seconds.
- **\`state.arena\`**: \`{ width: 900, height: 660, safeZone: { active, warning, cx, cy, radius, maxRadius, dps, startsIn } }\`.
- **\`state.me\`**: \`{ id, x, y, vx, vy, angle, hp, maxHp, ammo, maxAmmo, reloading, reloadTimer, fireCooldown, regenCooldown, radius, buffs: { shieldHp, shieldTimer, reflectTimer, speedTimer, stunTimer, weaponType, weaponCharges } }\`.
- **\`state.lidar\`**: 15 raycasts (\`-117°..+117°\`, range \`215px\`): \`{ relAngle, worldAngle, dist, x, y, hitWall, hitPillar, tileType, specialTile, hitEnemy }\`.
- **\`state.enemies\`**: \`[{ id, name, x, y, vx, vy, angle, hp, maxHp, isPlayer, dist, visible, shieldHp, reflecting, reloading, stunned, speedBoost, weaponType }]\`.
- **\`state.bullets\`**: \`[{ ownerId, x, y, vx, vy, bounces, maxBounces, supercharged, piercing, penetrate, penetrateLeft, ultraRicochet, splitCount, remainingRange }]\`.
- **\`state.powerups\`**: \`[{ id, type, x, y, dist }]\`.
- **\`state.traps\`**: \`[{ x, y, ownerId, armed, armTimer, life, dist }]\`.
- **\`state.maze\`**:
  - \`tileSize\` (20), \`gridW\` (45), \`gridH\` (33), \`width\` (900), \`height\` (660).
  - \`getTile(tx, ty)\`, \`isWall(tx, ty)\`, \`hasLineOfSight(x1, y1, x2, y2)\`.
  - \`castRay(x, y, angle, maxDist)\` -> \`{ hit, x, y, dist, nx, ny, tileX, tileY, tileType, isPillar, specialTile }\`.
  - \`findPath(x1, y1, x2, y2)\` -> smoothed A* \`[{ x, y }]\` waypoints (cache every ~0.3s).
  - \`traceShot(x, y, angle, maxRange, maxBounces)\` -> \`{ points, segments: [{x1, y1, x2, y2, len, bounceIndex, supercharged, tileType}], bounces, hitPillar, specialTilesHit, totalDist }\`.
  - \`segmentCircleHit(x1, y1, x2, y2, cx, cy, radius)\` -> hit distance \`t\` or \`null\`.
  - \`getPillars()\` -> \`[{ tx, ty, x, y }]\` | \`getSpecialTiles()\` -> \`[{ tx, ty, x, y, tileType, type }]\`.
- **\`state.rules\`**: \`{ maxAmmo, reloadPerBullet, maxHp, playerMaxHp, playerMaxAmmo, playerAimbot, bulletDamage, bulletSpeed, maxRange, maxBounces, fogOfWar, suddenDeathStart, suddenDeathDps, regenCost, regenPct, regenCooldown, botSpeed, codeBotSpeed, maxTurnRate, fireCooldown, muzzleOffset, botRadius, bulletRadius, pickupRadius, trapTriggerRadius }\`.
- **\`state.memory\`**: Ephemeral per-match \`{}\` (resets each match).
- **\`state.events\`**: Live events since previous tick (\`hit_dealt\`, \`hit_taken\`, \`kill\`, \`dodge_close\`, \`shot_missed\`, \`powerup\`, \`regen\`, \`special_wall\`).
- **\`state.brain\` & \`onMatchEnd(report, brain)\`**: Persistent JSON-serializable \`{}\` (< 64KB) saved in browser \`localStorage\` across matches! At match end, \`onMatchEnd(report, brain)\` receives \`report = { won, rank, totalBots, matchTime, hp, maxHp, kills, damageDealt, damageTaken, shotsFired, shotsHit, accuracy, shotsMissedRange, shotsMissedWall, bankHits, pillarHits, powerupsCollected, regenUses, hpRegened, directHitsTaken, bankHitsTaken, closeDodges, timeInLOS, timeStuck, wallBumps, timeEmptyAmmo, killedBy, deathDetails, opponents }\`. Set \`brain.summary = "Gen X: ..."\` to display what your bot learned!

================================================================
4. YOUR BATTLEFIELD, YOUR STRATEGY
================================================================
There is no single prescribed playstyle — invent your own! Combine holonomic strafing, multi-bounce bank solvers, special wall exploitation (\`3×\` spread / \`+R\` / \`»\` / pillars), predictive dodging, power-up control, storm awareness, and online/cross-match self-learning however you think wins best.

================================================================
5. REQUIRED OUTPUT FORMAT
================================================================
Respond with ONE self-contained JavaScript code block defining \`const BOT = { ... };\`:
1. \`name\`: Any creative fighter name (<= 18 chars) or your model name.
2. \`author\`: Your model / creator name (e.g., "Gemini 2.5 Pro", "Claude Sonnet", "ChatGPT o3", "Grok", "DeepSeek").
3. \`algorithm\`: Clear explanation of how your navigation, aiming, dodging, power-ups, storm handling, and learning work.
4. \`thoughts\`: Why you designed this architecture and what trade-offs you made.
5. \`think(state)\`: Fast (< 2ms) function returning \`{ moveX, moveY, aimAngle, fire, regen, say }\` (or \`{ throttle, turn, fire, regen, say }\`).
6. \`onMatchEnd(report, brain)\`: Cross-match learning update returning updated \`brain\` with \`brain.summary\`.

Template:
\`\`\`javascript
const BOT = {
  name: "Vanguard-AI",
  author: "Model Version",
  algorithm: "Explain your strategy...",
  thoughts: "Explain your design reasoning...",
  think(state) {
    return { moveX: 0, moveY: 0, aimAngle: state.me.angle, fire: false, regen: false };
  },
  onMatchEnd(report, brain) {
    brain.gen = (brain.gen || 1) + 1;
    brain.summary = "Gen " + brain.gen + ": adapted weights from match telemetry";
    return brain;
  }
};
\`\`\`
Constraints: Zero external imports, no DOM/window/fetch/network access, handle empty arrays safely, guard against \`NaN\`, and never infinite-loop.`;
  }

  const Sandbox = {
    MAX_BRAIN_BYTES,
    stripCodeFences,
    normalizeAction,
    getBrainKeyV2,
    loadBotBrainRecord,
    saveBotBrainRecord,
    resetBotBrainRecord,
    exportBrainJson,
    importBrainJson,
    buildWorkerBootstrapSource,
    getWorkerUrl,
    validateBotCode,
    createCodeBotRunner,
    generateAIPrompt
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Sandbox;
  }
  root.MazeBots = root.MazeBots || {};
  root.MazeBots.Sandbox = Sandbox;
})(typeof window !== 'undefined' ? window : globalThis);
