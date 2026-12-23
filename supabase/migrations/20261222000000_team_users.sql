-- Team users directory & per-user module access permissions
CREATE TABLE IF NOT EXISTS public.team_users (
    email text PRIMARY KEY,
    given_name text NOT NULL DEFAULT '',
    surname text NOT NULL DEFAULT '',
    full_name text NOT NULL DEFAULT '',
    contact_no text NOT NULL DEFAULT '',
    role text NOT NULL DEFAULT 'staff' CHECK (role IN ('staff', 'super_admin')),
    modules jsonb NOT NULL DEFAULT '["dashboard","customers","travel","boarding_pass","tour_calendar","hotel","visa","flight_report"]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.team_users ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'team_users'
          AND policyname = 'team_authenticated_access'
    ) THEN
        CREATE POLICY team_authenticated_access
            ON public.team_users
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
    END IF;
END
$$;
