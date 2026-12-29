CREATE TABLE auth_latency (
 day TEXT NOT NULL, route TEXT NOT NULL, status INTEGER NOT NULL,
 bucket INTEGER NOT NULL, samples INTEGER NOT NULL,
 PRIMARY KEY(day,route,status,bucket)
) WITHOUT ROWID;
