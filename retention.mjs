// Retention is based on production metered workspace activity. A cohort's
// next month is reported only after that month has closed.
export async function retentionSummary(db, now = new Date()) {
  const currentMonth=now.toISOString().slice(0,7);
  const {results=[]}=await db.prepare(`WITH cohorts AS (
    SELECT organization_id,MIN(month_utc) AS cohort_month FROM workspace_activity_month GROUP BY organization_id
  )
  SELECT c.cohort_month AS month,COUNT(*) AS organizations,
    SUM(CASE WHEN a.organization_id IS NOT NULL THEN 1 ELSE 0 END) AS retained,
    strftime('%Y-%m',date(c.cohort_month||'-01','+2 months'))<=? AS complete
  FROM cohorts c LEFT JOIN workspace_activity_month a ON a.organization_id=c.organization_id
    AND a.month_utc=strftime('%Y-%m',date(c.cohort_month||'-01','+1 month'))
  GROUP BY c.cohort_month ORDER BY c.cohort_month DESC LIMIT 6`).bind(currentMonth).all();
  return results.map(row=>({month:row.month,organizations:row.organizations,
    retained:row.complete?row.retained:null}));
}
