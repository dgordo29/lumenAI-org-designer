# Launching, onboarding and empty states (HIG)
Source: https://developer.apple.com/design/human-interface-guidelines/launching
Source: https://developer.apple.com/design/human-interface-guidelines/onboarding
Source: https://developer.apple.com/design/human-interface-guidelines/writing
Source: https://developer.apple.com/design/human-interface-guidelines/tab-bars
Retrieved: 2026-12-11

## Launching
- Launching starts when the app opens and ends when the first screen is ready. Onboarding, if any, comes
  **after** launch.
- **Launch instantly**; people may not wait more than a couple of seconds.
- Launch screen (iOS, iPadOS, tvOS): **nearly identical to the first screen**, no text (it can't be
  localized), **no advertising or branding** unless it's part of the first screen, matching orientation
  and appearance mode. It is not a splash screen.
- A splash screen, if needed, goes at the start of onboarding (or right after launch).
- **Restore the previous state** on restart: scroll position, open views.

## Onboarding
- Ideally people learn by using the app; if onboarding is needed make it **fast, fun and optional**.
- **Teach through interactivity**; people retain what they do.
- Prefer **context-specific tips** near the relevant UI over one long flow.
- A required flow must be brief and not demand memorization; an optional tutorial must be skippable,
  not shown again, and findable later.
- Focus on your app, not on how to use the device.
- Don't let large downloads block the start; don't show licensing in onboarding.
- **Postpone nonessential setup**; use sensible defaults.
- Ask for permissions in context (or in onboarding with a clear reason).
- **Let people experience the app before asking for ratings or purchases.**

## Empty states (HIG Writing; Tab bars)
- Give **clear next steps** on blank screens, with a button or link where possible.
- Empty states are temporary: don't put crucial information there.
- Tab bars: if a section is empty, **explain why** rather than hiding or disabling the tab.

## What this means for LumenAI
- **First screen = the public sample report** (D-15), loaded from static JSON with no API call, so the app
  is useful instantly and "experience before asking" is satisfied. Banner: "Sample report for a
  hypothetical company."
- No multi-screen onboarding. One dismissible tip on the sample report ("Tap a role to see its
  Assumptions") and one on the intake field. The tip doesn't return once dismissed.
- Sign-in is postponed until the person chooses a live run (the only thing that needs it, D-07/D-11).
- PWA launch: the manifest background color matches the first screen's page color in each appearance,
  and no logo splash (HIG: launch screen isn't branding). The pwa-mobile-engineer owns the manifest.
- Restore state: reopening the app returns to the last screen; an in-progress run reopens on its progress
  view.
- Empty states (copy in `examples/01-main-flow-spec.md`):
  - Reports, signed out: "Sign in to keep your reports here." [Sign In]
  - Reports, signed in, none yet: "Your reports will appear here after your first live run." [Start a Run]
  - Run, signed out: intake form is visible; the Run button explains sign-in is needed for live runs and
    offers [See the Sample] as the no-account path.
