-- Step 0.3: read access for the audio test page.
-- Login is not built yet, so the page reads two test tracks without an account.
-- The rule names the two files exactly, so it can never reveal another file.
-- This policy and the two files are removed once the phone tests are recorded.

create policy "audio test: read the two test tracks"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'media'
  and name in ('nettest/audio/track1.mp3', 'nettest/audio/track2.mp3')
);
