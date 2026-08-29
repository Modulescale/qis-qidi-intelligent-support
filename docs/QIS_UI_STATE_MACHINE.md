# QIS UI State Machine

`idle` shows the minimal assistant. `conversation` collects context and may render a generic clarification question such as printer model. `diagnostic` activates the panel only after device context and symptom classification allow a subsystem question. `repair` adds the step viewer. `resolution` records solved/not-solved. `escalation` produces a portable summary. The response contract owns transitions; text is never parsed to infer mode. Mobile uses chat as the default surface and diagnosis as a bottom sheet.

Classification is an orthogonal substate: `pending`, `classified`, or `needs_clarification`. AI-planned targeted clarification is preferred. A generic clarification is a last-resort provider result, not a fixed four-choice production route.

Each transition also advances a diagnostic snapshot cursor. Back/Forward restore complete snapshots without mutating conversation history. New input from an older cursor forks a branch. Refresh destructively clears the current session and returns to idle; Home preserves it; New Diagnosis creates a fresh session.
