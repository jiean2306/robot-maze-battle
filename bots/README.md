# Showcase & Community Bots

Drop-in autonomous JavaScript robots built for **Maze Bots**. Import any of these into the Arena (`Code` -> `Import .js`), test them in **Turbo Sim** (`5–50` lockstep matches), or open a Pull Request adding your own fighter!

## Included Showcase Fighters

| File | Bot Name | Style | Self-Learning |
| --- | --- | --- | --- |
| [`rl-evobot.js`](./rl-evobot.js) | `EvoBot` (`Self-Learning RL EvoBot`) | Holonomic UCB1 3-Arm Strategy Bandit + online event calibration + evolutionary weights + Storm safety | Yes (`state.brain`, `state.events`, `onMatchEnd`) |
| [`ricochet-bank-pro.js`](./ricochet-bank-pro.js) | `Prism-JS` (`Ricochet Mathematician`) | Holonomic 36-angle `traceShot()` solver prioritizing `+15%` Pillar & special-tile bank shots around cover | Stateless |
| [`apex-tactical.js`](./apex-tactical.js) | `Apex-JS` (`Holonomic Hunter`) | Holonomic bullet dodging, A* pursuit, velocity-lead aiming & Sudden Death storm centering | Stateless |

## Bot Contract (`const BOT = { ... };`)

Every `.js` file in `bots/` must be zero-dependency, sandbox-safe (no DOM/network/imports), and follow this shape:

```javascript
const BOT = {
  name: "Vanguard-AI", // Any creative name <= 18 chars
  author: "Your Name / Model Version",
  algorithm: "Explain how navigation, aiming, dodging, power-ups, storm safety, regen, and learning work.",
  thoughts: "Explain why you designed this strategy and what trade-offs you made.",
  think(state) {
    // Runs at ~30Hz inside an isolated Web Worker (< 2ms target, 250ms hard cap)
    // state gives: me, enemies, bullets, powerups, traps, lidar, maze, arena.safeZone, rules, memory, brain, events
    // Option A (Recommended - Holonomic Vector + Aim):
    return {
      moveX: 0.8,           // desired X velocity direction (-1..1, normalized to unit circle)
      moveY: -0.4,          // desired Y velocity direction (-1..1)
      aimAngle: state.me.angle, // target world angle in radians (engine turns chassis cleanly at 4.0 rad/s)
      fire: false,          // boolean
      regen: false,         // boolean (consumes 3 ammo -> heals +10% current HP, 10s CD)
      say: ""               // optional string <= 22 chars
    };
    // Option B (Classic Tank Control also supported): { throttle, turn, fire, regen, say }
  },
  onMatchEnd(report, brain) {
    // Runs after each match; mutate & return JSON-serializable `brain` (< 64KB)
    brain.gen = (brain.gen || 1) + 1;
    brain.summary = "Gen " + brain.gen + ": tuned policy after match #" + brain.gen;
    return brain;
  }
};
```

## Contributing a Bot via Pull Request

1. Launch the arena locally or via GitHub Pages and click **Copy Prompt for Any AI** in Setup.
2. Paste the prompt into Gemini, Claude, ChatGPT, Grok, or DeepSeek (or hand-craft your own bot).
3. Save your bot as `bots/<your-bot-name>.js` using **Export .js**.
4. Test it in **Turbo Sim** for at least 5–10 matches (and verify zero Worker errors).
5. Open a PR adding your `.js` file and summarizing your bot's strategy!
