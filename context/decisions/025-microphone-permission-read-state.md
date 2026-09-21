# 025 — Distinguish an unread microphone permission from denial

GOO-543 already catches permission request failures and keeps the journal mounted. GOO-531
still needs the initial permission read to be unknown rather than denied, and read failures
to explain themselves without requiring a first tap.

Use `null` for the initial grant, retaining the existing boolean checks that disable capture.
The shared microphone access component renders no denial prompt until the read settles.
A rejected read clears any prior grant, exposes a failure message and leaves the existing
Continue/Settings action available. Successful refresh clears the read error. Reuse the
existing component integration tests to drive the real hook and mocked native edge.
No timer, dependency, permission API change or native configuration is needed.
