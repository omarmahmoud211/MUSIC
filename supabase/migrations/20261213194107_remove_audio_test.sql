-- Step 0.3 clean-up: the phone tests are recorded, so the audio test page is gone.
-- This removes the rule that let anyone read the two test tracks.
-- The two files themselves are deleted from Storage with the Supabase CLI.

drop policy if exists "audio test: read the two test tracks" on storage.objects;
