-- Step 1.8: lyrics.
--
-- A song version already holds its lyrics: `lyrics` (a list of lines, each
-- { "t": seconds or null, "text": words }) and `lyrics_plain` (the words
-- alone). Only the admin may change them, and a friend reads them only for a
-- version they may play; both rules exist since the first migration.
--
-- This adds limits, so that a slip of the hand (a whole book pasted in)
-- cannot make every friend's phone download megabytes of text with a song.

alter table public.song_versions
  add constraint song_versions_lyrics_not_huge check (
    (lyrics is null or (jsonb_array_length(lyrics) <= 600 and pg_column_size(lyrics) <= 262144))
    and (lyrics_plain is null or char_length(lyrics_plain) <= 200000)
  );
