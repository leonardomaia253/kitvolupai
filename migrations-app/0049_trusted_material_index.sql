-- Binary content supplied by the browser was never independently verified.
-- Preserve the original files and rebuild their derived search entries by name.
UPDATE shared_material SET search_text=lower(filename)
 WHERE content_type IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document');
