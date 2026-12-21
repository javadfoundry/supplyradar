#!/bin/sh
# Runs once on first init of the data volume (docker-entrypoint-initdb.d), as the bootstrap superuser.
# Creates the three application roles and the database owned by wf_owner. (DATABASE.md §7, ARCHITECTURE §4)
set -eu
: "${WF_OWNER_PASSWORD:?}" "${WF_APP_PASSWORD:?}" "${WF_SYSTEM_PASSWORD:?}" "${WF_DB_NAME:?}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$WF_OWNER_PASSWORD" -v app_pw="$WF_APP_PASSWORD" -v sys_pw="$WF_SYSTEM_PASSWORD" \
  -v dbname="$WF_DB_NAME" <<'SQL'
CREATE ROLE wf_owner LOGIN PASSWORD :'owner_pw' NOSUPERUSER NOBYPASSRLS CREATEDB;
CREATE ROLE wf_app    LOGIN PASSWORD :'app_pw'   NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE wf_system LOGIN PASSWORD :'sys_pw'   NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE DATABASE :"dbname" OWNER wf_owner;
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO wf_app, wf_system;
SQL
