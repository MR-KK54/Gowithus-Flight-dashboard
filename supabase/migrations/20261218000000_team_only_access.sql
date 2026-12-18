DO $$
DECLARE
    table_name text;
    existing_policy_count integer;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'passport_records',
        'travel_events',
        'visa_records'
    ]
    LOOP
        IF to_regclass(format('public.%I', table_name)) IS NULL THEN
            RAISE EXCEPTION 'Required table public.% does not exist; migration stopped without changes.', table_name;
        END IF;

        SELECT count(*)
        INTO existing_policy_count
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = table_name;

        IF existing_policy_count > 0 THEN
            RAISE EXCEPTION 'Existing RLS policies found on public.%; review them before applying team access.', table_name;
        END IF;
    END LOOP;
END
$$;

ALTER TABLE public.passport_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.travel_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY team_authenticated_access
    ON public.passport_records
    FOR ALL
    TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    )
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    );

CREATE POLICY team_authenticated_access
    ON public.travel_events
    FOR ALL
    TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    )
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    );

CREATE POLICY team_authenticated_access
    ON public.visa_records
    FOR ALL
    TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    )
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    );
