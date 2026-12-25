-- Vai trò runtime cho API/worker/CMS trên VPS (CLAUDE.md §5.10: NOBYPASSRLS, không superuser) – cùng nội dung với
-- infra/terraform/modules/postgres/bootstrap-db-roles.sql.tftpl, tham số lấy từ biến môi trường thay vì templatefile:
--   APP_DB_ROLE (mặc định allingo_app), APP_DB_PASSWORD, POSTGRES_DB (env/postgres.env).
-- Chạy bằng vai trò admin SAU migration (cần schema đã tồn tại để cấp quyền); idempotent – deploy.sh chạy lại mỗi lần triển khai
-- (bảng/schema mới) và sau khi xoay mật khẩu:
--   scripts/dc.sh run --rm dbtools psql -v ON_ERROR_STOP=1 -f /opt/allingo/sql/bootstrap-db-roles.sql
\set ON_ERROR_STOP on
\getenv app_role APP_DB_ROLE
\getenv app_password APP_DB_PASSWORD
\getenv database POSTGRES_DB
\if :{?app_role}
\else
  \set app_role allingo_app
\endif
\if :{?app_password}
\else
  \warn 'Thiếu APP_DB_PASSWORD (env/postgres.env)'
  SELECT 'thiếu APP_DB_PASSWORD'::int;
\endif
\if :{?database}
\else
  \set database allingo
\endif

SELECT format('CREATE ROLE %I LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE', :'app_role')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role') \gexec
-- Mật khẩu không vào log: log_statement = none, log_min_error_statement = panic (postgresql.conf)
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOBYPASSRLS NOSUPERUSER', :'app_role', :'app_password') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'database', :'app_role') \gexec

-- Schema `cms` không nằm trong migration 0001 (Payload quản lý bảng – ADR-0019): tạo sẵn bằng admin để vai trò app
-- (không có CREATE trên database) vẫn tạo được bảng Payload (`payload migrate` chạy bằng vai trò app)
CREATE SCHEMA IF NOT EXISTS cms;

SELECT set_config('allingo.app_role', :'app_role', false);
DO $$
DECLARE
  s text;
  r text := current_setting('allingo.app_role');
BEGIN
  FOREACH s IN ARRAY ARRAY['iam', 'catalog', 'learn', 'ai', 'billing', 'ops', 'cms']
  LOOP
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = s) THEN
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', s, r);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', s, r);
      EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I', s, r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', s, r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO %I', s, r);
    END IF;
  END LOOP;
  -- Payload cần tạo bảng khi `payload migrate`
  EXECUTE format('GRANT CREATE ON SCHEMA cms TO %I', r);
  -- ops:check đọc số migration đã chạy (chỉ đọc)
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN
    EXECUTE format('GRANT USAGE ON SCHEMA drizzle TO %I', r);
    EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA drizzle TO %I', r);
  END IF;
END
$$;

SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = :'app_role';
