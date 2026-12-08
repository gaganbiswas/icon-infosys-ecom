#!/bin/sh
# Runs once, on first start of an empty Postgres volume (docker-entrypoint-initdb.d).
# CLAUDE.md §6: the app never connects as a superuser.
#   icon_migrator  owns the schema; runs `prisma migrate` (DDL). CREATEDB is for Prisma's dev shadow DB.
#   icon_app       DML only (SELECT/INSERT/UPDATE/DELETE), with server-side timeouts (§15.1).
set -eu

: "${DB_MIGRATOR_PASSWORD:?DB_MIGRATOR_PASSWORD must be set}"
: "${DB_APP_PASSWORD:?DB_APP_PASSWORD must be set}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v migrator_pw="$DB_MIGRATOR_PASSWORD" -v app_pw="$DB_APP_PASSWORD" <<'SQL'
CREATE ROLE icon_migrator LOGIN PASSWORD :'migrator_pw' CREATEDB;
CREATE ROLE icon_app LOGIN PASSWORD :'app_pw';
ALTER ROLE icon_app SET statement_timeout = '5s';
ALTER ROLE icon_app SET lock_timeout = '3s';
ALTER ROLE icon_app SET idle_in_transaction_session_timeout = '30s';
SQL

for db in icon_infosys icon_infosys_test; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres -v db="$db" <<'SQL'
CREATE DATABASE :"db" OWNER icon_migrator;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO icon_app;
SQL
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" <<'SQL'
ALTER SCHEMA public OWNER TO icon_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO icon_app;
-- Tables, sequences and functions the migrator creates later are usable (not alterable) by the app.
ALTER DEFAULT PRIVILEGES FOR ROLE icon_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO icon_app;
ALTER DEFAULT PRIVILEGES FOR ROLE icon_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO icon_app;
ALTER DEFAULT PRIVILEGES FOR ROLE icon_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO icon_app;
SQL
done
