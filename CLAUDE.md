# CLAUDE.md

Read and follow `AGENTS.md` in the repository root as the single source of truth for architecture, contracts, track ownership, and verification commands.

## Key Reminders
- User communication & code comments: **Japanese**.
- Shared contracts (`src/types.ts`, `wasm/protocol.go`): **do not break** field names or types.
- Respect your assigned track directory boundary to avoid merge conflicts with other agents running in parallel.
- Before finishing any task, run the relevant checks:
  - Track A (Go Wasm): `npm run test:wasm && npm run build:wasm`
  - Track B / C (Frontend): `npm run typecheck && npm run build`
