# QIS UI State Machine

`idle` shows the minimal assistant. `conversation` collects context. `diagnostic` activates the panel and guided questions. `repair` adds the step viewer. `resolution` records solved/not-solved. `escalation` produces a portable summary. The server contract owns transitions; text is never parsed to infer mode. Mobile uses chat as the default surface and diagnosis as a bottom sheet.
