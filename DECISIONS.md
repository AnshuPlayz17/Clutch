# Decisions

## 0. The one thing to know

This was built in a Linux cloud session. VoiceOS is a Mac/Windows desktop app and could not be installed, so **the spike in section 10 of the spec has not been run and no `[VERIFY]` item has been tested against real VoiceOS.** What was tested is everything on our side of the wire: the integration server over real MCP stdio (handshake, `tools/list`, every tool, every card, the hooks called by their tool names), the backend, and the board in a real browser.

First thing to do on the demo Mac: install from `integration/`, then run the spike and fill in the table in section 2.

## 1. The VoiceOS docs versus the build prompt

All 17 doc pages listed in the spec were read before writing integration code. Where they differ from the prompt, the docs won:

| Topic | Prompt said | Docs say | What the code does |
| - | - | - | - |
| SDK | `bunx @voiceos/integration-sdk init …` | Developer preview; ships inside the VoiceOS repo if not on npm | `npm view` returned 404. No scaffold was run. The helpers the docs describe as inlinable (`glanceResult`, the raw `widget` block) are written out in `integration/cards.ts`. |
| Glance `keyValue` | "keyValue (≤5 rows)" | `pairs: [label, value][]`, label ≤32, value ≤64 | Uses `pairs`, pre-trimmed. |
| Confirmation bindings | `{{arg}}` inside `keyValue` values, marked [VERIFY] | Bindings interpolate **in `text`**, and bind on inputs | Source, amount and date are `text` blocks with `visibleIf`, not `keyValue`. |
| Button labels | "Merge into {{keep}}" marked [VERIFY] | Interpolation documented for `text` only | Static label "Merge entries"; the names are in a `text` block above it. |
| Result-card link | "a link (https only)" on the brief card | No link block exists in the glance vocabulary; only widgets can open URLs | `brief_url` is in the tool data and in a `keyValue` row. |
| Widget Kit | copy `widgetKit.ts` into the folder | Part of the SDK | Not obtainable. The two widgets are hand-rolled on the documented minimal pattern: theme and `radius` from `voiceos:init`, `--k-radius`, `ResizeObserver` with the collapsed-measurement guard, no network. |
| Hook tool names | — | "reserved names (`voiceos_hook_*`)", exact names not listed | See V2 below. |
| Fast intents + hooks | Intents as speed-ups | "Requests with … transcript-hook rewrites/context use the normal pipeline" | **Our transcript hook adds context on every turn, so the three fast intents will probably never take the fast path.** Pronoun resolution matters more to the demo than 600 ms on "case status", so the hook stays. The intents are declared and harmless. |
| Reminders | read `tools.md` for signatures | Wire protocol documented: `voiceos/reminders/trigger`, `voiceos/reminders/action` | Implemented directly on the wire protocol in `server.ts`. Untested against a host. |

## 2. [VERIFY] items — all still open

| # | Question | Status | What to do in the spike | If it fails |
| - | - | - | - | - |
| V1 | Does the agent copy on-screen text into `quote`, `source_title`, `amount`, `date`? | **Not tested.** | 10 tries across PDF, Excel, browser; count correct fields. Record the score here. | Evidence with no quote is already stored as `spokenOnly` and shown as **SPOKEN** on the board and in the brief. Say names and amounts aloud. |
| V2 | Do hooks work on local-mcp, and what is `frontmostApp`? | **Not tested.** Hooks are registered as `voiceos_hook_transcript`, `voiceos_hook_pre_tool_use`, `voiceos_hook_turn_complete` — an inference from "reserved names (`voiceos_hook_*`)". | Watch the integration log for `[hook:transcript] app=…`. If nothing appears, the names are wrong: install the SDK into `integration/` (the code auto-detects `defineHooks` and hands over to it) or correct `FALLBACK_HOOK_TOOL` in `hooks.ts`. | Hooks fail open. Tools still work; you lose pronoun context and auto `source_app`. `appName()` already accepts a bundle id, a name, or an object. |
| V3 | Does `additionalContext` let the agent resolve "he" / "them"? | **Not tested.** | Say "he's the CFO of Calder" after pinning Hale. | Use the backup lines in DEMO.md. The backend also resolves short names ("Hale", "Calder") on its own. |
| V4 | Does `preToolUse` run before the confirmation card is drawn? | **Unknown.** | Say "Calder paid Larkspur…" and see whether the card shows the canonical names. | Nothing breaks: the handler and backend canonicalise again. To keep the card readable either way, `relation_label` is **required** in the schema and `undo_last_capture.description` is described so the agent can fill it from the hook's "Last capture" line. |
| V5 | Is `localhost` accepted in `network.domains`? | **Not tested.** Manifest lists `localhost` and `127.0.0.1`. | Install; check for a validation error or a blocked fetch. | Use the tunnel URL as the server URL and add its domain. |
| V6 | Is a top-level `hooks` key valid? | hooks.md declares it; the manifest reference's field table omits it. Kept, per hooks.md. | Run the official validator. | Remove `hooks` and the `transcript` permission; tools are unaffected. |
| V7 | `uiCallable` widget buttons | **Not built** (stretch). | — | — |

## 3. Product and design decisions

- **`focus_board` has no confirmation.** It changes only the web app's camera and filter, which is instantly reversible; the docs class instantly reversible controls as reads.
- **`generate_case_brief` has no confirmation**, although the prompt calls it acting. It writes nothing: the brief page is rendered from the board on request. A confirmation on a read is what the docs warn against.
- **`relation_label` is required** (the prompt had it optional) so the confirmation title never reads "→ →" if V4 goes the wrong way.
- **The loop is three hops and three apps, not four.** The self-dealing loop is payment + directorship + officer role. The numbers on the banner, widget and brief are computed, never hard-coded, so they say 3. The pitch line in DEMO.md was changed to match. The email is the fourth app in the extended demo.
- **Initials auto-match** ("M. Hale" → "Marcus Hale") as the spec's resolution rules require, with the alias recorded and reported in the tool result. For a real fraud tool this should probably be a candidate, not a merge; one line in `resolve.ts` (`initialsMatch` → 0.88) changes it. The scripted merge demo therefore needs a name that does not auto-match.
- **Ambiguous short names are never guessed.** If "Hale" could be two people, the backend returns a 409 naming both and the `preToolUse` hook escalates to a confirmation.
- **Undo is an inverse log per capture**, so a specific capture can be undone, not only the last. An entity created by an undone capture is removed only if nothing else has been tied to it since.
- **Seeded alerts start acknowledged**: they show as a chip, not the banner. New alerts raise the banner after 900 ms so the closing string finishes drawing first.
- **Preview fixtures are read-only tools only** (`case_status`, `trace_connection`, `focus_board`) because the Studio really runs them against the active case. Acting tools are exercised by `verify.ts` against a separate `sandbox` case.
- **The manifest is generated** (`bun run manifest`) from the live tool registrations, so its input schemas cannot drift from what the server serves.
- **`integration/validate.ts`** is a local stand-in for the SDK validator, implementing the rules stated in the manifest, UI-block, hooks and intents references. It is not the official validator.
- **Alerts raised outside a voice turn** (typed palette, merges) are queued for the adapter to announce as a reminder with *Show on board* / *Dismiss*.

## 4. Cut, with reasons

- **LLM narrative in the brief** — optional in the spec, and a model-written paragraph is the one thing on the page that could invent something. The brief is templated from captured data only.
- **framer-motion** — panels use CSS transitions; one less dependency.
- **SQLite** — JSON file persistence was faster to ship and is enough for a demo.
- **Timeline view, CSV export, `uiCallable` buttons** — stretch goals 3, 4, 5.
- **`_turn` argument** — turn correlation is done in-process in the adapter instead of adding a field to every schema.

## 5. Definition of done — where it stands

| Item | State |
| - | - |
| Point-and-speak in three apps produces correct strings | **Needs the Mac.** Same tool calls verified over MCP stdio. |
| Third capture raises SELF-DEALING LOOP with choreography and widget | Verified over MCP + in the browser. Narration by VoiceOS needs the Mac. |
| Editing confidence on the card changes what is stored | Handler stores whatever arguments arrive; card binds `confidence`. Needs the Mac. |
| `trace_connection` highlights a path on board and notch | Board verified; notch needs the Mac. |
| `undo_last_capture` works and alerts re-evaluate | Verified (tests + verify.ts). |
| `verify.ts` passes, manifest validates | Passes; manifest passes the local validator. Official validator not run. |
| Reset under 1 s | 5 ms. |
| Demo runs 10 times in a row | **Needs the Mac.** |
| README and DECISIONS | Done; V-results are "not tested" rather than results. |

## 6. Photo analysis and the background finder (added later)

- **What "abg finder" was taken to mean:** a *background finder*. For people it searches only the case's own documents and analysed photos; it never queries outside databases about individuals. For companies it also queries GLEIF, the free public LEI registry.
- **Registry hits are name matches, so they are always *suspected*.** The demo's fictional "Larkspur Holdings Ltd" collides with a real "Larkspur Holdings, Ltd." in Chicago on GLEIF. To avoid ever tying an invented shell company to a real business, registry lookups are switched off for cases marked `fictional` (the seeded Calder case). **Consider renaming Larkspur** if the demo will be public.
- **Suggestions, not writes.** Both features produce suggestions with their quote and source; nothing reaches the board until accepted (button, "Add all", or the `add_suggested_strings` voice tool behind a confirmation). Accepted photo suggestions also string the photo print to what it shows. Accepting is one capture, so one undo removes it.
- **Claude vision path not exercised live.** It type-checks against `@anthropic-ai/sdk` 1.14 (`beta.messages.create`, `output_config.format` JSON schema, `fallbacks: "default"` under `server-side-fallback-2026-07-01`), and the response parsing is unit-tested with a Claude-shaped payload, but no API key was available in the build environment. Test it with a real key before the demo. Any Claude failure (bad key, rate limit, refusal, timeout) falls back to offline OCR and says so in the panel.
- **Offline OCR** uses tesseract.js with bundled English data and sparse-text mode; names are paired with the cell to their right and the line beneath, which reads registry tables and staff cards. Tested on two screenshots.
- **Faces:** the prompt forbids identifying people from appearance; names come only from visible text. No face detection is built.
- **Screenshots via voice** read the newest image (last 30 minutes) in the macOS screenshot folder (or `REDSTRING_SCREENSHOT_DIR`), only after the confirmation card shows the file name; `sips` shrinks retina screenshots and converts HEIC.
