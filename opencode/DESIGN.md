# OpenCode indicator direction

Direction: the user's request to match OpenCode's colors and style. This adapter is part of a
desktop coding workflow, so the panel uses the dark OpenCode terminal palette rather than changing
the user's system theme.

Design read: a desktop control indicator for OpenCode users, with compact terminal typography and
a neutral panel. ENERGY 1 / RHYTHM 1 / MOTION 2.

| Decision | Purpose |
|---|---|
| Primary accent `#fab283` | Match the warm peach primary color in OpenCode's default dark theme |
| Panel `#141414`, text `#eeeeee` | Use OpenCode's neutral panel and text colors with a solid background for reliable contrast |
| Secondary text `#aaaaaa` | Keep the action and ESC explanation readable above the normal text contrast minimum |
| Countdown `#f5a742` | Match OpenCode's warning color while displaying the remaining seconds explicitly |
| Cascadia Mono or Consolas | Connect the native status panel with the terminal while retaining installed Windows fonts |
| Six design unit panel corners | Use OpenCode's rectilinear language and distinguish the panel from the ESC keycap |
| A steady square status mark | Show real active control and echo OpenCode's block based identity |
| A steady edge and pointer ring | Identify the controlled desktop and real cursor without perpetual breathing |
| Countdown progress and click ripples | Explain the wait and show where an actual interaction occurred |
| Compact narrow labels | Preserve program identity, remaining seconds and ESC when space is limited |
| A single floating panel with a small shadow | Separate the control announcement from the app underneath |

Source: [OpenCode's theme at v1.18.25](https://github.com/anomalyco/opencode/blob/v1.18.25/packages/tui/src/theme/assets/opencode.json).
There are no new logos, avatars, navigation elements or fictional product statistics.

## Control preview

The temporary guide uses ENERGY 1 / RHYTHM 1 / MOTION 1. Its job is to identify one visible
control while the user retains the pointer and keyboard. A dark keyline keeps the peach rectangle
visible on light surfaces. The caption uses the same terminal face and color as the panel. It
names the control role and, when available, the row number. The gap around the control leaves
its content visible. The guide has no animation or clickable surface.

## Delivery verification

### Control preview

- Hard gate PASS. The Windows fixture sampled the visible outline and checked focus during
  preview. The pointer and foreground window matched before and after the guide.
- Purpose gate PASS. The dark keyline and peach outline separate the preview from the control.
  The caption identifies the numbered tree row without copying potentially sensitive field text.
- Liveliness PASS. A single static rectangle frames the observed target. The gap keeps its
  label legible. The accent and terminal type match the existing indicator.
- Craftsmanship PASS. The inspected fixture crop showed the complete row number and role.
  A covered target was refused. The preview has no buttons, takes no keyboard focus and
  closes on its own. The caption uses the same peach on dark contrast as the panel.

### Control indicator

- Hard gate: PASS. No invented claims or dead controls. The overlay has one keyboard action, physical
  ESC, whose hook remains in the shared backend. Physical key testing is a separate human check.
- Purpose gate: PASS. Color, type, shadow, edge, ring and motion purposes are recorded above.
- Liveliness: PASS. The panel is the focal point; its square mark, peach accent and terminal text
  identify OpenCode. Motion is limited to the countdown and actual input feedback.
- Craftsmanship: PASS. Rendered and inspected at 100%, 150% and 200%, including a 360 design unit
  width and a long action. Countdown seconds and ESC remain visible. This is a Windows desktop
  overlay, so browser/mobile layout checks do not apply.
- Contrast: PASS. Text against `#141414`: `#eeeeee` 15.88:1, `#aaaaaa` 7.93:1, `#f5a742` 9.20:1,
  `#fab283` 10.32:1, computed with the WCAG relative luminance formula. Countdown, active and action
  states are rendered from the actual C# implementation in `docs/opencode-indicator.png`.
- Interaction evidence: starting control shows a countdown and permits input afterward; typing and
  a named button click reach the isolated fixture; programmatic stop removes the indicator;
  interruption blocks input; the replacement cursor is restored on stop or repaired after a kill.
  The status panel and ESC label are not clickable buttons and do not take keyboard focus.

### Background indicator and setup

- The browser toolbar action uses native keyboard and pointer interaction. Its badge reads
  WAIT until the user switches tabs, ON when the share is available, RUN during control and
  ! for setup errors. The accessible action title describes the next step. The Windows panel
  distinguishes a shared tab from a temporary browser. Neither mode moves the real pointer.

- Isolated browser sessions use the existing countdown, status panel and ESC label. The
  process label becomes Edge (isolated) or Chrome (isolated). The session has no desktop
  pointer marker. Only window and browser actions share this indicator.

- Legibility PASS. Rendered the C# panel at 100%, 150% and 200%. The regular width shows
  Background, the process name and PID. At 360 design units the short title keeps the
  countdown and ESC visible. The preview in `docs/background-indicator.png` uses sample data.
- Interaction PASS. The two-window fixture recorded no focus loss during background actions.
  The foreground editor kept receiving updates. Returning to the target closed the indicator.
  No cursor ring or replacement pointer appeared in the background rendering path.
- Documentation PASS. The README introduces both installer modes, links the setup guide,
  gives a read-only first check and distinguishes a delivered action from a verified field
  in the linked background reference. The Russian guide covers the same workflow.

## Parallel browser indicator

One 48-unit bar holds up to six browser labels, independent countdowns and a shared
Escape hint. On narrow displays the caption and engine names drop out before the letters,
remaining seconds and Escape hint. Each agent has a letter and color. The bar is
click-through and renders a new state only when its contents change.

An active verb describes work in progress. For 1.8 seconds after delivery the dimmed
caption identifies the last action. This receipt never certifies a page change. Amber
seconds with a progress line identify a countdown. An amber error label persists until a
successful request or stop. On narrow displays short labels preserve space for Escape.
The accessible name keeps the full agent, browser and action even when the bar abbreviates them.

At most two local previews sit above the lower screen corners. The most recent action in
each corner replaces the previous image. The pointer tip and a short pulse identify a
click. A border alone identifies field edits. Preview content comes from the isolated
browser before the action. The pointer ring still follows the physical cursor in desktop
mode. A desktop ripple retains its starting point while the pointer moves.

Checked the C# render at 100%, 150% and 200%, including 360 design units with six
agents. Use `test/render-indicator.ps1 -Agents 6 -Output bar.png` for the shared bar
and `test/render-previews.ps1 -Output previews.png` for the synthetic page samples.
