# GoodParts 1.0.4 screenshots: the curiosity loop (goodparts-xlw)

Six iPhone frames that lead with the curiosity loop. You speak, GoodParts asks something back,
and you meet the parts that showed up. Nick approved the concept, the order and all six headlines
on 2026-11-01. These are the finals, ready for the screenshot-provenance gate in
`../../release-checklist.md`. Nothing here has been uploaded to App Store Connect.

## Frames

| # | File | Headline | Caption | App screen |
| --- | --- | --- | --- | --- |
| 1 | `01-journal.png` | Speak. It asks back. | Talk for a minute or half an hour. GoodParts answers with a question worth taking further. | Journal home: two questions from the journal, today's question, Speak freely |
| 2 | `02-recording.png` | Let any part speak. | Just your voice, no typing. Stop whenever you like. | Recording sheet answering the Inner Critic question ("ANSWERING") |
| 3 | `03-entry.png` | See the parts that showed up. | Your voice becomes text. A short reflection names the parts it heard and ends with one question. | Entry detail: The feel, Reflection, Parts that showed up, People & places |
| 4 | `04-parts.png` | Meet the parts of you. | There are no bad parts. Each one gathers its own entries and words. | Parts tab, "6 parts." |
| 5 | `05-part.png` | Get to know them over time. | Come back and see how a part has been, and where it showed up in your own words. | Part detail: How this part has been (Earlier Jul–Sep, Lately Oct), Where it showed up |
| 6 | `06-insights.png` | Quiet observations. | After a week or so of entries, patterns and themes start to surface. | Insights tab: tender, pattern and growth insights |

## Folders

- `6.9/`: finals at 1320 × 2868, for the 6.9-inch bucket.
- `6.5/`: finals at 1242 × 2688, for the 6.5-inch bucket.
- `captures/6.9/` and `captures/6.5/`: the unedited simulator captures each final is built from.

## How each final is built

- Each final is one direct capture with one headline band above it, as the provenance rule
  allows. The band is a plain background (`#f4f1ec`) with the headline in DM Serif Display (ochre
  period) and the caption in DM Sans. These are the app's own fonts from `assets/fonts/`.
- The capture is scaled down evenly to about 73.5% of the canvas height and centred. Nothing
  inside it is cropped, retouched or redrawn, and the iOS status bar is the simulator's own.
- There is a 2 px outline and a soft shadow around the capture, outside its pixels. There is no
  device frame.

## Capture provenance

| Field | Value |
| --- | --- |
| App build | GoodParts 1.0.4, `origin/main` at `f810a90b8`, Release configuration, built for the simulator with `expo run:ios` |
| 6.9-inch | iPhone 17 Pro Max simulator, iOS 26.2 |
| 6.5-inch | iPhone 11 Pro Max simulator, iOS 26.5 |
| Capture date | 2026-11-01, light appearance, status bar set with `simctl status_bar` (9:41, full signal, full battery) |
| Data | One synthetic account per simulator, on a **local** Supabase stack and a local worker. No production data, no production services, and not Nick's account. |

The synthetic account has the following, all invented:

- 16 entries from 20 Jul to 31 Oct 2026.
- Six parts: Inner Critic, The People-Pleaser, Night Scroller, Little One, The Planner and The
  Withdrawer.
- Three people: Sam, Maya and Jordan.
- Three insights and two open questions.

The names were checked against `scripts/name-denylist.json`. The rows were written sealed, as
the worker writes them, so the app read everything through the vault exactly as it does in
production. Any text the app shows is the app's own copy or this synthetic data.

The capture build had no RevenueCat, Sentry or PostHog keys. Sentry source-map upload was turned
off for the build.

## Known limits

- **Frame 2 shows "OPENING MIC", not a running recording.** The simulator had no microphone
  input on this Mac: CoreAudio reported a 0-channel input. Nick chose to ship the real
  opening-mic state rather than fake a recording (2026-11-01). Retake frame 2 on a device or
  simulator with mic access if a mid-recording frame is wanted.
- The top bar shows "Pro" (open GoodParts Pro), as it does for every user without a
  subscription.
- On 6.5-inch the Insights tab lists the growth insight first. On 6.9-inch the tender insight
  is first. Both orders are the app's own.

## Retaking

Retake from a fresh synthetic account rather than editing any image. Then:

1. Rebuild the finals from the new captures with the same band.
2. Rerun the gate in `../../release-checklist.md`.
3. Record the new evidence on the release issue.
