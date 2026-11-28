# Demo script

## Setup

- Two displays: laptop shows the source apps, projector shows the board in full-screen Chrome (`http://localhost:8787` after `bun run start`). One display: 60/40 split, board on the right.
- VoiceOS Agent Mode on, **Point and ask about your screen** enabled, RedString installed from `integration/`. Top bar must read **VoiceOS connected**.
- **Asks first**: off for *Pin an entity*, on for *Add a string*.
- Open in separate windows, from `demo-docs/out/`:
  - `Registry_Larkspur_Holdings.pdf` in Preview
  - `Calder_Vendor_Payments_Q1_2026.xlsx` in Excel or Numbers
  - `Re_Larkspur_advisory_invoice.eml` in Mail (or `http://localhost:8787/demo-site/mail.html`)
  - `http://localhost:8787/demo-site/calder/leadership.html` in the browser
- Warm up with one throwaway capture, then reset just before going on:

```bash
bun run reset
```

## Open with the presenter intro

Press **P** on the board (or open `http://localhost:8787/?intro`). Three slides — the problem, the idea, the payoff — then Enter drops you onto the live board. Use it for the first 20 seconds of the pitch.

## What the judges should see (rubric)

| Category | Where it shows |
| - | - |
| Technical execution (30) | Real VoiceOS → MCP tools → live board, three apps, one alert. The top bar's green pill counts **hands-free captures, 0 keystrokes, average speech-to-board time** — measured, not scripted. `bun test` and `bun run verify` both pass. |
| Impact (25) | Fraud / AML / due-diligence analysts lose their reasoning when a case changes hands. Every string carries its quote, document and app, and **Brief** turns the board into a sourced write-up a manager can act on. |
| Innovation (20) | Capture from apps with no API, by pointing and speaking; pattern detection over human judgments rather than scraped data. |
| Design / UX (15) | One board, no forms. Setup checklist, evidence drawer, numbered evidence chain, alert lighting. |
| Pitch (10) | Intro slides → three live captures → the loop lights up → evidence chain → brief. |

## 60-second version

| Time | Action | Expected |
| - | - | - |
| 0:00 | "Investigators keep a cork board in their head. The evidence lives in PDFs, spreadsheets and inboxes that will never integrate." | Seeded board on screen. One amber SHARED FOOTPRINT chip. |
| 0:08 | **Preview.** Hold the trigger, sweep over `Marcus James HALE` in the directors table: **"Larkspur's sole director — Marcus Hale."** | Confirmation card `Marcus Hale → sole director → Larkspur Holdings Ltd`. Say "yes". Hale's card drops in, the string draws to Larkspur, the ticker shows the words. |
| 0:20 | **Excel.** Point at the INV-0419 row: **"Calder paid them two-forty for advisory on March third — I'm not sure it's legit, mark it suspected."** | Card shows `Calder Freight Inc → advisory fee → Larkspur Holdings Ltd`, Suspected, 240000 USD, 2026-03-03. "Yes". A dashed money string with a `$240,000 · Mar 3 ?` tag. |
| 0:35 | **Browser.** Point at Hale's card: **"And he's Calder's CFO."** | The board dims, the loop glows, a light travels round it, the banner types **SELF-DEALING LOOP DETECTED**. The notch shows the loop widget and VoiceOS says the loop closed. |
| 0:50 | "Three strings, three apps, every one sourced. Nothing uploaded, nothing typed." Point at the green **hands-free · 0 keystrokes** pill, then click **View evidence chain**. | Drawer: three numbered hops, each with its quote, source, app and what was said. |

The alert is marked *unconfirmed* because the payment is still suspected. That is deliberate and worth one sentence: the board does not overclaim.

**Backup lines if pronouns fail:** "Calder Freight paid Larkspur Holdings two hundred forty thousand…" and "And Marcus Hale is Calder Freight's CFO."

## New: evidence in, background out (30 seconds — use after the loop)

1. **Screenshot.** Press ⌘⇧4 over something new (e.g. the registry's directors table), then say **"analyse my last screenshot"**. The photo lands on the board as a pinned print; the Findings panel lists what it read, each with the quote. Say **"add those"**.
   *Backup:* drag the image onto the board, or paste it with ⌘V.
2. **Background.** Click Dana Ruiz's card → **Find background** (or say **"run a background on Dana Ruiz"**). Findings shows every document that mentions her, with suggested links — "Dana Ruiz emailed Marcus Hale", the payments she approved. **Add all.**
3. Line for judges: *"Nothing here is scraped or guessed — every suggestion carries the exact line it came from, and nothing reaches the board until the analyst says yes."*

Set `ANTHROPIC_API_KEY` in `.env` before the demo for Claude vision; without it the offline OCR still works (the panel says which ran).

## Extended (2 minutes)

1. **Mail.** Point at Dana's email: **"She emailed Hale about expediting the invoice."** → a `communicated_with` string from Dana Ruiz to Marcus Hale, quoted from a fourth app.
2. **"How is Dana Ruiz connected to Larkspur?"** → the path glows amber hop by hop; the trace widget appears in the notch.
3. **"Confirm that payment"** (or flip Confidence in the drawer) → the string goes solid and the alert loses *unconfirmed*.
4. **"Undo that."** → the string is cut and falls; the alert re-evaluates.
5. **"Write up the case."** → background task, then *Case brief ready*. Open `/brief/calder`.
6. Only with a test Slack workspace connected: **"Send that to Priya on Slack"** — VoiceOS's own Slack integration picks up `shareable_summary`, with its own confirmation.

## Closing (15–20 s)

"Every investigator has a cork board in their head, and the evidence is spread across PDFs, spreadsheets and inboxes that will never integrate. With RedString you point at anything on your screen and say what it means, and the string appears, with its source attached. No uploads, no data entry. And when the money comes back around, the board tells you."

## If the live path fails

Say it: "VoiceOS isn't cooperating, so here is a replay of the same three captures through the same backend." Then press `⇧⌥R`. The board labels it **REPLAY · NOT LIVE**. Do not present it as live.
