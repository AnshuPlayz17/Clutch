# RedString

A VoiceOS-native investigation board. Point at anything on your screen, say what it means, and a red string appears — with the on-screen quote, the source document, the app and a timestamp attached. When a new string closes a suspicious loop, the board lights it up.

> **Fictional case.** Calder Freight, Larkspur Holdings, Marcus Hale and every other name, document and number in this repo are invented for the demo.

## Status — read this first

| | |
| - | - |
| Backend, detectors, board UI, brief, demo documents | Built and tested here (`bun test`: 16 passing; board checked in a real browser). |
| VoiceOS integration (9 tools, 3 hooks, cards, widgets, intents) | Built against the published docs and exercised end to end over **real MCP stdio** (`bun run verify`: all checks pass). |
| The live VoiceOS loop on a Mac | **Not yet run.** This was built in a Linux cloud session where the VoiceOS desktop app cannot be installed, so the 45-minute spike in the spec has not happened. Every `[VERIFY]` item is still open — see [DECISIONS.md](DECISIONS.md). Do the spike before anything else. |
| `@voiceos/integration-sdk` | Not on npm at build time (404). The documented inlinable helpers are written out in `integration/`; hook tool names are an inference. See DECISIONS.md. |

## Run it

Prerequisite: [bun](https://bun.sh) ≥ 1.1 (`curl -fsSL https://bun.sh/install | bash`, then reopen Terminal).

One-time setup. It installs everything, builds the board, writes bun's **absolute path** into the integration manifest (VoiceOS is a desktop app and does not see your Terminal's PATH) and verifies the integration:

```bash
bun run setup
```

Then run it:

```bash
bun run start
```

Open http://localhost:8787. A **Connect VoiceOS** checklist on the board ticks itself off as each link connects, and shows the exact folder to install. For development with hot reload, `bun run dev` serves the board on http://localhost:5173.

The board opens The board opens on the pre-seeded Calder case. With no VoiceOS attached you can still add strings by typing (`⌘K`), which is also the proof that the board does not depend on VoiceOS to hold data.

Other commands:

| Command | What it does |
| - | - |
| `bun run setup` | Install, build, pin bun's path in the manifest, validate, verify |
| `cp .env.example .env` | Then add `ANTHROPIC_API_KEY` for Claude photo analysis |
| `bun test` | Detector, resolution, trace, merge and undo tests, including the seed + the three demo captures |
| `bun run verify` | Speaks MCP over stdio to `integration/server.ts` the way VoiceOS does; checks tools, cards, hooks |
| `bun run manifest` | Regenerates `integration/voiceos.integration.json` from the live tool registrations |
| `bun run validate` | Checks the manifest against every rule in the published references (local stand-in for the SDK validator) |
| `bun run docs` | Regenerates the fictional documents into `demo-docs/out/` |
| `bun run reset` | Resets the board to the seeded case |
| `bun run replay` | Backup only — see below |

## Photos, screenshots and the background finder

**Evidence from images.** Drop a photo or screenshot on the board, paste one with ⌘V, use **Add evidence**, or say *"analyse my last screenshot"* through VoiceOS (it reads the newest image in your screenshots folder, after you approve). RedString pins the image to the board as a photo print, reads it, and suggests connections in the **Findings** panel, each with the exact text it came from. Nothing reaches the board until you click **Add** (or say *"add those"*).

- With `ANTHROPIC_API_KEY` in `.env` (copy `.env.example`), images are analysed by Claude (`claude-opus-5-5`, structured JSON output, server-side refusal fallback on).
- Without a key, offline OCR (tesseract, bundled English data, no network) reads the text and matches names, roles and companies. It is less thorough and marks everything *suspected*.
- Names come only from text visible in the image. RedString never identifies a person from their face.

**Background finder.** Open any card and click **Find background**, or say *"run a background on Hale"*. RedString searches every document in the case (the files in `demo-docs/out` or `REDSTRING_LOCKER`, plus the text of analysed photos) and turns each mention into a suggestion: roles from registry tables and staff pages, payments and approvals from ledgers, who emailed whom. For companies it also checks **GLEIF**, the free public Legal Entity Identifier registry, for legal address and parent companies; those are offered as *possible* matches to verify, because a registry hit is a name match. People are only searched for in the case's own documents. Registry lookups are switched off for the fictional demo case so invented names are never matched to real companies.

## Connect VoiceOS (Plan A — local-mcp)

1. Install VoiceOS and start the Pro trial (free Agent Mode is capped at 25 sessions a week — not enough to rehearse).
2. Settings → Agent Mode: turn on Agent Mode and **Point and ask about your screen**.
3. `bun run setup` once, then `bun run start`.
4. Settings → Agent Mode → Integrations → **Install from folder** → pick `integration/` (the checklist on the board shows the full path; click it to copy).
5. In the integration's Configure panel: **RedString server URL** `http://localhost:8787`, **Active case** `calder`. Optional: **Public https URL** (a tunnel) so the case-brief link is shareable.
6. The board's top bar turns to **VoiceOS connected** within two seconds. If it does not: open the integration's log view (the adapter logs to stderr), and re-run `bun run setup` so the manifest has bun's absolute path, then press **Reload** in VoiceOS.
7. On the integration's detail page, turn **Asks first** off for *Pin an entity*; leave it on for *Add a string* so the editable card shows once in the demo.

After editing anything in `integration/`, press **Reload**. If you have the SDK, also run the official `bunx @voiceos/integration-sdk validate integration/voiceos.integration.json`.

### Plan B — remote-mcp

Use only if Plan A is blocked. The backend serves the same tools (one shared module, `integration/tools.ts`) at `POST /mcp`:

```bash
bun run start
```

```bash
bash scripts/tunnel.sh
```

Set the manifest runtime to `{ "kind": "remote-mcp", "url": "https://<tunnel>/mcp" }`, or paste that URL into Integrations → Custom → "Build anything". Hooks are not registered on this path, so you lose pronoun context and the automatic `source_app`; say full names.

## Architecture

```
 Any Mac app ──hold trigger + point + speak──▶ VoiceOS Agent Mode
                                                   │ MCP tool calls + hooks (stdio)
                                                   ▼
                                    integration/server.ts   thin adapter: tools, hooks, cards, widgets
                                                   │ HTTP
                                                   ▼
 apps/server (Bun + Hono) ── graph store · entity resolution · detectors · trace · brief
        │ SSE /api/stream                          ▲ REST /api/*  (also POST /mcp for Plan B)
        ▼
 apps/web (Vite + React) ── live board (d3-force + SVG), sources rail, evidence drawer, ticker, alert banner
```

The backend is the single source of truth; the adapter and the web app are both clients. The adapter holds no graph logic.

```
apps/server/src/graph     types, store (mutations + undo log), resolve, detectors, trace, tests
apps/server/src/routes    api, stream (SSE), brief, mcp (Plan B)
apps/server/src/seed      the Calder case + the three scripted demo captures
apps/web/src/board        Board, layout (d3-force, string geometry), glyphs
apps/web/src/panels       TopBar, SourcesRail, EvidenceDrawer, CaptureTicker, AlertBanner, CommandPalette
apps/web/src/live         zustand store, SSE client
integration/              manifest, server.ts, tools.ts, cards.ts, hooks.ts, verify.ts, validate.ts
demo-docs/                generate.ts + out/ (PDF, XLSX, .eml, leadership page)
```

Pattern detectors run after every edge, merge, undo and confidence change: **self-dealing loop** (X pays Y; someone controlling Y within three control hops is an insider of X), **round trip** (a payment cycle, or money reaching an insider of the payer) and **shared footprint** (companies sharing an address, phone or email with no link between them). Alerts are deduplicated by edge signature and marked *unconfirmed* while any string in them is suspected.

## What is real and what is seeded

- **Real:** the tool calls, entity resolution, detectors, alerts, undo, trace, brief, SSE and everything the board draws. Evidence shows exactly what the tool received; a capture with no on-screen quote is labelled **SPOKEN**.
- **Seeded:** ten entities, nine strings and one hunch of the fictional Calder case (labelled *case file* in the drawer), plus the fictional documents in `demo-docs/out/`. Marcus Hale is deliberately not seeded — the live demo adds him.
- **Not built:** auth, multi-user, real registry lookups, automatic extraction from documents, import/export, the timeline view, CSV export, the LLM narrative for the brief.

## The replay backup — honest disclosure

`⇧⌥R` in the web app (or `bun run replay -- --reset`) replays the three scripted demo captures through the same backend API the adapter calls, with pauses. It exists for one situation: the live VoiceOS path fails on stage. It is not the product and must not be presented as VoiceOS. While it runs the top bar shows **REPLAY · NOT LIVE**, every ticker entry carries a **REPLAY** tag, the captures are stamped `replay: true` in the brief's timeline, and the VoiceOS status dot stays grey. If you use it, say so.

## Data note

Case state is kept in memory and written to `apps/server/data/<case>.json` (git-ignored). There is no authentication and no retention policy; do not put real case material in this build. The hooks read your Agent Mode requests and the frontmost app's name only to resolve names against the board and to log each capture, and send them nowhere but your own RedString server.
