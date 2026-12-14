# Mid-word wrapping regression

Owner: qa-engineer (Piper). Status: fixed in commit c285043; check is permanent.

## The bug
Report tool cards showed names broken mid-word, for example "Loo pN et".

Cause: `.grid>li{display:flex}` combined with `.card{overflow-wrap:anywhere}`.
The flex children shrank to almost nothing, and `overflow-wrap:anywhere`
then allowed the text to break at any character.

## Where it showed up
The `#tools` section of the report.

## The fix
Cards in `#tools` now stack vertically (commit c285043).

## Check to run on every report screen
No headings or tool names broken mid-word at **360 px** and **1280 px**.

Run it on:
- the live report (mocked crew response),
- the offline sample report,
- any new report screen or card layout.

## How to reproduce by hand
1. Open the sample report.
2. Set the viewport to 360 px wide (then 1280 px).
3. Look at the `#tools` cards. Every tool name must read as whole words.

## Automation sketch (Playwright)
- Two viewport widths: 360 and 1280.
- Wait for the report to render (web-first assertion, no sleeps).
- For each heading and tool-name element, check that no word is split
  across lines. One way: wrap each word in a Range and compare the
  `getClientRects()` count, which must be 1 per word.
- Fail with the element text and the viewport width in the message.

## Review hint
Be suspicious of any change that combines `display:flex` on list items
with `overflow-wrap:anywhere` or `word-break:break-all`.
