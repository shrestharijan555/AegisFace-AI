s@gar-- ==============================================================================
-- AegisFace AI — Private Supabase Storage Bucket & Policies for Avatars
-- Executed SEPARATELY via Supabase Dashboard -> SQL Editor (requires storage.objects
-- ownership; intentionally decoupled from Drizzle public-schema migrations).
-- Non-destructive and idempotent.
-- ==============================================================================

INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES (
  'avatars',
  'avatars',
  false,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT ("id") DO UPDATE SET
  "public" = EXCLUDED."public",
  "file_size_limit" = EXCLUDED."file_size_limit",
  "allowed_mime_types" = EXCLUDED."allowed_mime_types";--> statement-breakpoint

-- Upload: active authenticated users may upload ONLY into their own auth.uid() folder
DROP POLICY IF EXISTS "avatars_self_insert" ON "storage"."objects";--> statement-breakpoint
CREATE POLICY "avatars_self_insert" ON "storage"."objects"
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.current_app_user_id() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );--> statement-breakpoint

-- Update: own auth.uid() folder only
DROP POLICY IF EXISTS "avatars_self_update" ON "storage"."objects";--> statement-breakpoint
CREATE POLICY "avatars_self_update" ON "storage"."objects"
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_app_user_id() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.current_app_user_id() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );--> statement-breakpoint

-- Delete: own auth.uid() folder only
DROP POLICY IF EXISTS "avatars_self_delete" ON "storage"."objects";--> statement-breakpoint
CREATE POLICY "avatars_self_delete" ON "storage"."objects"
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_app_user_id() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );--> statement-breakpoint

-- Read: own folder or administrator only.
-- Teacher read access to assigned students' avatars is served exclusively via
-- the protected server route /api/avatar/[userId] after section-scope verification.
DROP POLICY IF EXISTS "avatars_self_or_admin_select" ON "storage"."objects";--> statement-breakpoint
CREATE POLICY "avatars_self_or_admin_select" ON "storage"."objects"
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (
        public.current_app_user_id() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
      OR public.current_app_role() = 'admin'
    )
  );
