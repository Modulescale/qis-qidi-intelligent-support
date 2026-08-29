# QIS Diagnostic Engine

Input becomes retained user text, device context, normalized ontology symptom keys, and an explicit classification. Candidate generation and question routing consume that classification rather than relying on the conversation step alone. VFA maps to `xy_motion` with `print_quality` as its secondary category; extrusion questions are reserved for `extrusion` classifications.

Runtime validation degrades any mismatched subsystem question to a generic clarification. It also removes candidates without normalized symptoms and removes official procedures without verified sources. High-information answers update evidence-for/evidence-against and match level. Numeric scores are internal evidence matches, not probabilities.
