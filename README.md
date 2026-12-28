# Glow Breaker — Neon Brick-Breaker Arcade Game

A complete, playable brick-breaker game rendered on an HTML5 `<canvas>` with a synthwave arcade cabinet look. Vanilla HTML, CSS and JavaScript — no frameworks, no images, no game libraries.

## Files

```
05-glow-breaker/
├── index.html   → page shell, game cabinet, HUD, overlays, how-to & leaderboard
├── style.css    → neon arcade design system + responsive cabinet/overlay layout
├── script.js    → game loop, physics, canvas rendering, audio, input & storage
└── README.md    → this file
```

## How to run

Double-click `index.html` in any modern browser. The game starts on the "Ready to glow?" screen.

## Controls

| Action | Input |
|---|---|
| Move paddle | `←` / `→`, `A` / `D`, mouse hover, touch drag, or the ◀ ▶ touch buttons |
| Serve / launch ball | `Space`, click/tap the board, or press a touch button |
| Pause / resume | `P` or `Esc` (auto-pauses when the tab/window loses focus) |
| Restart | `R` or the **Restart** button |
| Sound on/off | Header sound toggle (persisted) |

## Gameplay

- Break every brick to clear a level. You start with **3 lives**; drop the ball and you lose one.
- **Scoring:** +10 per brick hit, +30 for destroying a brick, and a **100 × level** bonus for clearing a board.
- **Levels:** endless, cycling through five brick patterns (pyramid, checkerboard, diamond, twin gates, wave). From level 3, some bricks are "strong" and need two hits.
- **Angle control:** hitting with the paddle edge changes the bounce angle — useful for reaching corners.
- The ball speeds up gently with each level and each paddle hit (capped).
- **Local leaderboard:** top 5 runs (score, level, date) are saved in `localStorage`; high score also shows live in the HUD.
- **Touch:** drag anywhere on the board or hold the ◀ ▶ buttons.

## Technical highlights

- **Fixed-timestep sub-stepping** (up to 1/200 s steps) so fast balls never tunnel through bricks
- **Circle-vs-rectangle brick collision** with axis detection via previous position + overlap fallback
- **Pre-rendered background and cached brick glow sprites** for smooth 60 fps rendering
- **Canvas effects:** glow, ball trail, brick particles, floating score pop-ups, paddle/brick flashes and screen shake
- **WebAudio synth sounds** generated in code (no audio files): paddle, walls, hits, breaks, life lost, level clear, game over — with a persisted mute toggle
- **High-DPI canvas** (up to 2× device pixel ratio) with responsive 4:3 CSS scaling
- **Accessible overlays** with focus management, Tab trap, Space/Enter button support, ARIA live HUD labels and reduced-motion support for page animations

## Customising

- Colours: CSS custom properties in `:root` (top of `style.css`) and the `COLORS` array in `script.js`.
- Brick layout and dimensions: `BRICK` and `WAVE_ROWS` / `patternFns` in `script.js`.
- Ball speed per level: `getBallSpeed` values inside `launchBall` (`360 + (level - 1) * 26`, capped at 640).
- Paddle size / speed: `PADDLE_BASE_W`, `PADDLE_H`, `PADDLE_KEY_SPEED`.
- Storage keys: `glowbreaker-scores-v1` and `glowbreaker-sound-v1`.

## Browser support

Chrome, Edge, Firefox and Safari (current versions). Uses Canvas 2D, Pointer Events, WebAudio (with safe fallbacks if audio is blocked), `<dialog>`-style focus handling, `localStorage` and IntersectionObserver.

> Fonts (Oxanium + Press Start 2P) load from Google Fonts when online; the game falls back to system fonts offline.
