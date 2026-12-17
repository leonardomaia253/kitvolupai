CREATE TABLE IF NOT EXISTS shared_material_chunk (
  material_id TEXT NOT NULL REFERENCES shared_material(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  content BLOB NOT NULL,
  PRIMARY KEY (material_id, position)
);
