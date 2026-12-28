# Tetris

A Tetris game that runs in the browser. There is nothing to install or build.

**Play:** double-click `index.html`.

| Key | Action |
| --- | --- |
| ← → | Move |
| ↑ or X | Rotate right |
| Z | Rotate left |
| ↓ | Soft drop |
| Space | Hard drop |
| C or Shift | Hold |
| P or Esc | Pause |
| R | Restart |
| M | Music on or off |

The level goes up every 10 lines and the pieces fall faster. The browser remembers the best score.

## Files

- `engine.js`: the rules (pieces, rotation, scoring, levels)
- `ui.js`: drawing, keyboard and game loop
- `music.js`: the music, the folk song "Korobeiniki", synthesized in the browser (no audio files)
- `engine.test.js`, `music.test.js`: tests, run with `node --test` (Node 18 or later)
