# Spider Solitaire Classic

**Classic 104-card double-deck Spider Solitaire** — 1 / 2 / 4 suits, smooth smart tap & same-suit run drag, unlimited `↶ Undo` / `↷ Forward`, fair `Lv.1`–`Lv.6` hint & autoplay engine (zero hidden-card peeking), daily challenge QR races, 10 curated puzzles, 18 languages, and standalone offline HTML.

> Live URL (once published): `https://peterkuo.github.io/spider-solitaire/`
> Public catalog: `https://peterkuo.github.io/webApps/`

## Features

- **Complete 104-card double-deck rules across 10 columns**: left 4 columns × 6 cards, right 6 columns × 5 cards (54 tableau cards, top card face-up), plus 5 stock deals × 10 cards (50 cards). Every card instance has a unique `uid` (0..103) paired with standard `cardId` (0..51).
- **Same-suit run dragging & auto suit completion**: drag any face-up same-suit descending run onto a card 1 rank higher (any suit) or an empty column. Completing a same-suit `K → A` run automatically clears it into the 8-slot foundation row (+100 points in standard mode) and flips the newly exposed card beneath.
- **Standard empty-column deal limit + relaxed toggle**: standard rules block dealing 10 cards while any column is empty (unless fewer than 10 cards remain on the tableau). Toggle **Allow dealing with empty columns (relaxed mode)** inside `☰ Mode`.
- **Smart single-tap & crisp mobile 10-column layout**: single tap prioritizes suit completion → same-suit merge → uncover hidden card → different-suit build → empty column. On `390×844` phones, 10 columns fit with `0px` horizontal overflow using oversized side-by-side rank/suit header strips (`touch-action: none` drag + adaptive vertical overlap).
- **Unlimited `↶ Undo` / `↷ Forward` & Replay Same Deal**: atomically restores flipped cards, completed suits, dealt stock batches, and exact scores. Jump to any step from the Move Record list.
- **Fair human-ceiling hints & `◎ Eval` (`Lv.1`–`Lv.6`)**: strictly strips face-down card identities and undealt stock cards before reasoning (verified zero hidden-card leakage). Ranks empty-column leverage, same-suit cohesion, hidden-card flips, and multi-ply beam search plans with top-3 suggestions, deadlock alerts, and one-step auto-play (`▶ Play 1 Step`).
- **Rule variants synced end-to-end**: **1 Suit** (Spades, default), **2 Suits** (Spades & Hearts), or **4 Suits** (Master), relaxed empty-column dealing toggle, and Standard (500 start, `-1`/move, `+100`/suit) vs Moves & Timer scoring. All rule parameters encode directly into share URLs, QR codes, and `SPIDER-RECORD v1`.
- **Daily challenge, seed deals & 10 curated puzzles**: share `#deal=...`, `#daily=...`, or `#puzzle=...` links and scannable SVG QR codes. Export/download `.txt` records or paste saved records to replay step by step.
- **18 languages, 4 felt themes & offline HTML**: Pine Green (default), Warm Linen, Deep Navy, Low-Glare Dark, plus 4-color colorblind-friendly suits. Zero external CDN dependencies — press `Ctrl+S` / `⌘S` (or use `?`) to download a standalone `offline.html` file.

## Add to Home Screen & Offline Updates

- **iPhone / iPad (Safari):** Open the site URL, tap **Share** → **Add to Home Screen**, keep **Open as Web App** enabled.
- **Android (Chrome):** Open the site URL, open the browser menu → **Install app** or **Add to Home screen**.
- Normal browser tabs and catalog launches check for updates automatically when online; standalone home-screen copies update only when you tap **Check for updates and install** inside `?`. Downloaded `offline.html` copies stay fixed forever.

## Privacy & Analytics

Pure leisure, free, no login, no ads, no gambling. All game state, preferences, and per-suit statistics are saved locally in your browser. On the live GitHub Pages origin only, a single anonymous page-view hit (fixed path `/spider-solitaire/`, zero URL fragments/parameters/game data) is sent to GoatCounter (`https://taione.goatcounter.com/count`). Local, preview, installed offline, and downloaded HTML copies never send analytics.

## Development & Verification

```sh
node tools/prepare-preview.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node tools/preview.mjs 4173
```

## License

I write under the pen name **TaiOne**, which sounds like Taiwan. Released under the [MIT License](LICENSE) © 2026 TaiOne.
