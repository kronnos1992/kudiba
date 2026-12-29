\set ON_ERROR_STOP on

SELECT format(
    'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
    :'app_role',
    :'app_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role')
\gexec

ALTER ROLE :"app_role"
    LOGIN PASSWORD :'app_password'
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

SELECT set_config('kudiba.owner_role', :'owner_role', false);
SELECT set_config('kudiba.app_role', :'app_role', false);

DO $$
DECLARE
    owner_role text := current_setting('kudiba.owner_role');
    owner_oid oid := (SELECT oid FROM pg_roles WHERE rolname = owner_role);
    app_role text := current_setting('kudiba.app_role');
    app_role_oid oid := (SELECT oid FROM pg_roles WHERE rolname = app_role);
    schema_record record;
    object_record record;
BEGIN
    FOR schema_record IN
        SELECT nspname, nspowner
        FROM pg_namespace
        WHERE nspowner IN (owner_oid, app_role_oid)
          AND nspname LIKE 'kudiba\_%' ESCAPE '\'
    LOOP
        IF schema_record.nspowner = app_role_oid THEN
            EXECUTE format('ALTER SCHEMA %I OWNER TO %I', schema_record.nspname, owner_role);
        END IF;

        FOR object_record IN
            SELECT c.relname, c.relkind
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = schema_record.nspname
              AND c.relowner = app_role_oid
              AND c.relkind IN ('r', 'p', 'f', 'v', 'm', 'S')
        LOOP
            CASE object_record.relkind
                WHEN 'v' THEN
                    EXECUTE format(
                        'ALTER VIEW %I.%I OWNER TO %I',
                        schema_record.nspname, object_record.relname, owner_role
                    );
                WHEN 'm' THEN
                    EXECUTE format(
                        'ALTER MATERIALIZED VIEW %I.%I OWNER TO %I',
                        schema_record.nspname, object_record.relname, owner_role
                    );
                WHEN 'S' THEN
                    EXECUTE format(
                        'ALTER SEQUENCE %I.%I OWNER TO %I',
                        schema_record.nspname, object_record.relname, owner_role
                    );
                ELSE
                    EXECUTE format(
                        'ALTER TABLE %I.%I OWNER TO %I',
                        schema_record.nspname, object_record.relname, owner_role
                    );
            END CASE;
        END LOOP;

        EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', schema_record.nspname, app_role);
        EXECUTE format(
            'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I',
            schema_record.nspname, app_role
        );
        EXECUTE format(
            'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I',
            schema_record.nspname, app_role
        );
        EXECUTE format(
            'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO %I',
            schema_record.nspname, app_role
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I',
            owner_role, schema_record.nspname, app_role
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO %I',
            owner_role, schema_record.nspname, app_role
        );
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT EXECUTE ON FUNCTIONS TO %I',
            owner_role, schema_record.nspname, app_role
        );
    END LOOP;
END $$;

SELECT format('REVOKE CREATE ON DATABASE %I FROM %I', current_database(), :'app_role')
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'app_role')
\gexec
