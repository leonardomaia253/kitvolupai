// Canonical UTC timestamps sort consistently in D1. Bound future clock skew
// so a client cannot prevent other members from updating a record indefinitely.
export function validWorkspaceTimestamp(value, now = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value && time <= now + 300000;
}

export function validPricingPolicy(id, record) {
  return id === "default" && record?.id === id &&
    Number.isFinite(record.limit) && record.limit >= 0 && record.limit <= 100 &&
    (record.floor === null || (Number.isFinite(record.floor) && record.floor >= 0 && record.floor <= 99.9));
}

export function validLeadPolicy(id, record) {
  if (id !== "default" || record?.id !== id) return false;
  const weights = [record.fit, record.urgency, record.decision, record.budget];
  return weights.every(value => Number.isInteger(value) && value >= 0 && value <= 100) &&
    weights.reduce((sum, value) => sum + value, 0) === 100;
}

// A deletion wins an equal-time conflict. Equal-time edits use the serialized
// payload as a stable tie breaker, independent of request arrival order.
export const upsertWorkspaceChange = `INSERT INTO commercial_record (organization_id, collection, record_id, user_id, payload, updated_at, deleted)
  SELECT ?, ?, json_extract(item.value, '$.id'), ?, json_extract(item.value, '$.record'), json_extract(item.value, '$.updatedAt'), 0 FROM json_each(?) AS item WHERE 1
  ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET user_id=excluded.user_id, payload=excluded.payload, updated_at=excluded.updated_at, deleted=0
  WHERE excluded.updated_at > commercial_record.updated_at OR (excluded.updated_at = commercial_record.updated_at AND commercial_record.deleted=0 AND excluded.payload > commercial_record.payload)`;

export const upsertWorkspaceDeletion = `INSERT INTO commercial_record (organization_id, collection, record_id, user_id, payload, updated_at, deleted)
  SELECT ?, ?, json_extract(item.value, '$.id'), ?, '{}', json_extract(item.value, '$.updatedAt'), 1 FROM json_each(?) AS item WHERE 1
  ON CONFLICT(organization_id, collection, record_id) DO UPDATE SET user_id=excluded.user_id, payload='{}', updated_at=excluded.updated_at, deleted=1
  WHERE excluded.updated_at >= commercial_record.updated_at`;
