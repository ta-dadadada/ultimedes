# ULTIMEDES — Multi-Agent Development Guide

## Mission
Build **ULTIMEDES**, a 1–2 hour minimal mathematical incremental game where players compute $\pi$ from Archimedes' polygons to transcendental convergence using **real Go WebAssembly CPU calculation** inside a Web Worker.

- **Aesthetic**: Dark slate blackboard (`#12171c`), drafting grid, chalk white (`#f0eee6`), brass gold (`#e5c07b`), drafting cyan (`#7ec8e3`), chalk coral (`#e07a5f`), sage (`#81b29a`).
- **Core Score**: Verified accurate digits of $\pi$.
- **Core Loop (Option 1 — Simple 2-Tree Progression)**:
  - `stepDuration = requiredOps / effectiveOpsPerSec`
  - **FLOPS (`Ops/s`) is NOT a currency**; it is a throughput ceiling.
  - Real Go Wasm computes each step and returns `opsUsed` (normalized to 1-digit add/sub operations) plus real bounds/digits.
  - Before **2026 Laptop (UNLEASH)**, the game throttles real Wasm results according to the current historical hardware's `opsPerSec` (with manual click `+Ops`).
  - Once **UNLEASH** is unlocked in Phase 4, throttling is removed and the user's actual CPU speed runs uncapped, displaying measured real `Ops/s`.
  - Unlocking verified digits grants **Insight**, spent across only 2 trees: **Hardware (`Ops/s`)** and **Algorithm (Ops reduction / Multiplication method / Phase shift)**.

## Language Rules (Mandatory)
- **User-facing text & UI**: Japanese.
- **Source code comments (`.go`, `.ts`, `.css`, `.html`)**: Japanese.
- **AI-agent docs (`AGENTS.md`, `CLAUDE.md`)**: English.

## Tech Stack
- **Compute Core**: Go 1.24+ compiled via `GOOS=js GOARCH=wasm go build -trimpath -o public/pi.wasm ./wasm`
- **Frontend**: Vite + TypeScript (vanilla DOM + Canvas 2D + Web Audio API, zero UI framework overhead)
- **Worker Runtime**: `public/wasm_exec.js` loaded inside `src/worker/piWorker.ts`

## Shared Contracts (DO NOT BREAK)
- `src/types.ts` — Shared TypeScript interfaces across all tracks.
- `wasm/protocol.go` — Go JSON structs matching `WasmComputeRequest` and `WasmComputeResponse` in `src/types.ts` 1-to-1.
- Never rename or remove fields in these two files without synchronizing all tracks.

## Parallel Ownership (Zero-Conflict Boundaries)

### Track A — Go Wasm Real Compute Core (`wasm/`)
**Owned files**: `wasm/engine/**`, `wasm/main.go` (keep bridge contract intact).
**Deliverables**:
1. Arbitrary-precision arithmetic with real `OpsCounter` (`1 Op = 1 decimal digit add/sub`):
   - Support switchable multiplication methods (`schoolbook` $O(D^2)$, `karatsuba` $O(D^{1.585})$, `fft` $O(D \log D)$ via FFT/NTT) so switching methods genuinely reduces both `opsUsed` and real CPU time.
2. Real implementations for all algorithms in `ComputeRequest.Algorithm`:
   - `archimedes`: Inscribed & circumscribed $n = 6 \cdot 2^k$ polygon recurrence using arbitrary-precision square roots; outputs exact `lowerBound`, `upperBound`, `verifiedPrefix`, `verifiedDigits`, `polygonSides`, `errorExponent`.
   - `leibniz`: Alternating series with `visualSamples` recording oscillating partial sums around $\pi$.
   - `euler_series`: Euler-accelerated series converging faster, returning `visualSamples`.
   - `machin`: Machin-like $\arctan$ formula ($\frac{\pi}{4} = 4\arctan(1/5) - \arctan(1/239)$) scaling cleanly from 35 to 100,000+ digits using the selected `mulMethod`.
   - `chudnovsky`: Fast hypergeometric / Chudnovsky series (~14 digits per term) using binary splitting or series accumulation.
   - `gauss_legendre`: Quadratic convergence (AGM $a_n, b_n$) doubling digits each iteration; returns normalized convergence points in `visualSamples`.
3. Safety & Performance:
   - Never panic on large `Step` or `TargetDigits`; cap internal working precision gracefully if needed (e.g., up to browser-safe tens of thousands / 100k+ digits) and keep each single call responsive.
4. Unit Tests (`wasm/engine/*_test.go`):
   - Run `go test -v ./wasm/...` to verify accurate $\pi$ digits across all algorithms and confirm `opsUsed` strictly decreases from `schoolbook` -> `karatsuba` -> `fft` at large `TargetDigits`.

### Track B — Blackboard Visual Renderer (`src/visual/`)
**Owned files**: `src/visual/**`.
**Deliverables**:
Implement `IBlackboardRenderer` in `src/visual/BlackboardRenderer.ts` (split cleanly into `src/visual/phases/*.ts`):
1. **Shared Blackboard Backdrop**: Slate background (`#12171c`), subtle drafting major/minor grid, corner registration marks, click ripple & digit-lock golden glow pulse (`lastDigitLockAt`, `lastClickAt`, `lastUnleashAt`).
2. **Phase 1 (`archimedes`)**:
   - True circle in brass gold, inscribed polygon (coral), circumscribed polygon (cyan dashed), compass guidelines.
   - **Automatic Infinite Edge Zoom**: Past 96-gon (`step >= 4`), smoothly zoom into the top arc of the circle (`10x` -> `10^4x` -> `10^12x`...) showing the magnified circular arc sandwiched between polygonal chords/tangents, with a live `ZOOM: ×...` drafting readout.
3. **Phase 2 (`leibniz`, `euler_series`, `machin` w/ schoolbook)**:
   - Smooth transition unfolding the circle into a horizontal `y = π` reference line.
   - Chalk polyline plotting oscillating convergence from `visualSamples` tightening toward `y = π`.
4. **Phase 3 (`karatsuba` / `fft` active in Phase 3)**:
   - Layer geometric FFT phase rings / concentric butterfly ripples behind the convergence graph, pulsing with `taskProgressRatio`.
5. **Phase 4 (`chudnovsky`, `gauss_legendre`)**:
   - AGM $(a_n, b_n)$ dual-orbit converging onto the center point + faint cascading stream of verified $\pi$ digits falling across the blackboard + dramatic golden shockwave on `lastUnleashAt`.
6. **Phase 5 (`endingTriggered === true`)**:
   - Driven by `endingProgress` (`0..1`): swirl and pull all digits/grid noise smoothly into the center until only a quiet slate board, one perfect golden circle, and a single serene serif `π` remain.

### Track C — Game Loop, Catalog, UI Shell & Audio (`src/game/`, `src/ui/`, `src/audio/`, `src/worker/`, `src/styles/`, `src/main.ts`)
**Owned files**: `src/game/**`, `src/ui/**`, `src/audio/**`, `src/worker/**`, `src/styles/**`, `src/main.ts`.
**Deliverables**:
1. **5-Phase Progression Catalog (`src/game/catalog.ts`)**:
   - Hardware tiers: Hand calculation (`1 Ops/s`) -> Abacus (`8`) -> Assistants & Log Tables (`80`) -> Pascaline (`600`) -> Difference Engine (`4,000`) -> Relay Computer (`25,000`) -> ENIAC (`150,000`) -> 1960 IBM 7090 (`1.2M`) -> Early PC (`20M`) -> **2026 Personal Laptop (`isUnleashed: true`)**.
   - Algorithm & Multiplication upgrades across Phases 1–5 (Polygon optimizations -> Phase 2 Infinite Series -> Euler Transform -> Machin -> Phase 3 Karatsuba -> FFT Multiplication -> Phase 4 Chudnovsky -> Gauss-Legendre -> Phase 5 Proof of Transcendence / Definition of `π`).
   - Physical milestones: `39` digits (Hydrogen atom across observable universe), `62` digits (Planck length — physically a perfect circle), `1000`, `10000`, etc.
2. **Game Controller (`src/game/GameController.ts`)**:
   - Worker IPC manager calling `src/worker/piWorker.ts`.
   - Throttling engine: fetches real Wasm step result (`opsUsed`), fills `progressOps` at `effectiveOpsPerSec * dt` + manual click `manualClickOps`, commits digits & awards Insight upon completion.
   - **UNLEASH mode**: bypasses throttling so real Wasm execution speed drives step completion directly and displays real measured `opsUsed / (computeTimeMs / 1000)`!
   - Era comparison helper: computes & displays the theoretical/real digit ceiling if the player's *current* hardware were still running Phase 1 polygons.
   - `localStorage` auto-save/load + reset button + `Shift+D` debug drawer (speed multiplier / jump phase) for fast end-to-end playtesting.
3. **Blackboard UI (`src/ui/AppView.ts` & `src/styles/board.css`)**:
   - Single-screen drafting layout matching `docs/slides.html` slide 9:
     - Top bar: Verified $\pi$ digit ribbon (locked digits in gold, pending in dim chalk), verified digit counter, Insight counter, Phase badge, mute & reset buttons.
     - Center: `BlackboardRenderer` canvas + right-side live step panel (Ops breakdown: `AddSub / Mul / Div / Sqrt`, required Ops, current `Ops/s` + era name, progress bar + ETA, manual compute button, era comparison note).
     - Bottom: Two clean upgrade columns (`HARDWARE` and `ALGORITHM`).
     - Non-intrusive toast banner for Physical Milestones (39 digits, 62 digits) and Phase Shifts.
4. **Procedural Web Audio (`src/audio/SoundEngine.ts`)**:
   - Zero external audio files; subtle chalk tap (`click`), crystalline pentatonic bell (`digit_lock`), harmonic chord (`phase_shift`, `unleash`), serene resolution chord (`ending`).

## Commands & Verification
```bash
npm run build:wasm   # Compile Go -> public/pi.wasm
npm run test:wasm    # Run Go unit tests (go test -v ./wasm/...)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm run test         # Vitest unit tests
npm run build        # Full production build (Wasm + tsc + Vite)
npm run check:billing # Fail if wrangler.jsonc goes beyond free static asset hosting; do not extend its allowlist without user approval
npm run dev          # Build Wasm + start Vite dev server
```
