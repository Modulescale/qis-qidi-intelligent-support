INSERT INTO printers (brand, model) VALUES ('QIDI', 'Q2') ON CONFLICT DO NOTHING;
INSERT INTO symptom_categories (id, label) VALUES ('extrusion', 'Extrusion'), ('other', 'Other') ON CONFLICT DO NOTHING;
INSERT INTO symptoms (id, category_id, label, ontology_version) VALUES ('extruder_clicking', 'extrusion', 'Extruder clicking', '1.0.0'), ('no_extrusion', 'extrusion', 'No extrusion', '1.0.0'), ('unclassified', 'other', 'Unclassified', '1.0.0') ON CONFLICT DO NOTHING;
INSERT INTO causes (id, label, system) VALUES ('extrusion_path_obstruction', 'Extrusion path obstruction', 'extrusion'), ('extruder_gear_issue', 'Extruder gear issue', 'extrusion') ON CONFLICT DO NOTHING;
INSERT INTO symptom_cause_map (symptom_id, cause_id, weight) VALUES ('extruder_clicking', 'extrusion_path_obstruction', 0.8), ('no_extrusion', 'extrusion_path_obstruction', 0.75), ('no_extrusion', 'extruder_gear_issue', 0.55) ON CONFLICT DO NOTHING;
