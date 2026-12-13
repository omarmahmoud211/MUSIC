// Check for step 1.5: the tracks of a release, through the real server with
// the public key, the same way the app does it. It uploads a real (tiny) MP3
// in pieces, and proves that only the admin can add, reorder, change and
// remove tracks, that a friend can read a song only once its release has
// dropped, and that nothing is left behind when a track or a release is
// deleted.
//
// It uses throwaway accounts and one throwaway release, and deletes them.
//
// Run it with:   npm run tracks:check

import { randomUUID } from 'node:crypto'
import { analyzeAudio, BAND_COUNT, encodeAnalysis, FRAMES_PER_SECOND, parseAnalysis } from '../../src/lib/analysis.ts'
import { inspectMp3 } from '../../src/lib/mp3.ts'
import { key, logIn, makeAccount, removeCheckReleases, reporter, url } from './lib/api.mjs'
import { fingerprint, longSong, PIECE_BYTES, testSong, uploadInPieces } from './lib/songs.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const { check, finish } = reporter()
const title = `${CHECK_LABEL}: tracks flow`
const show = (value) => JSON.stringify(value)
const YEAR = 'max-age=31536000'
// The app reads a tracklist with this one request.
const TRACKS = 'position, song:songs!inner(id, title, features, version:song_versions!songs_current_version_fkey(id, duration_ms))'

const place = () => {
  const songId = randomUUID()
  const versionId = randomUUID()
  const folder = `songs/${songId}/${versionId}`
  return { songId, versionId, folder, audio: `${folder}/audio.mp3`, analysis: `${folder}/analysis.json` }
}

const mine = { usernames: [] }
let adminClient

try {
  try {
    removeCheckData()
  } catch {
    // Leftovers are cleared again at the end, after the files are gone.
  }
  const admin = await makeAccount({ admin: true })
  const friend = await makeAccount()
  const outsider = await makeAccount()
  mine.usernames.push(admin.username, friend.username, outsider.username)
  const a = (await logIn(admin.username, admin.password)).client
  const friendLogin = await logIn(friend.username, friend.password)
  const f = friendLogin.client
  const o = (await logIn(outsider.username, outsider.password)).client
  adminClient = a
  await removeCheckReleases(a)
  const bucket = a.storage.from('media')
  const friendBucket = f.storage.from('media')
  const token = async (client) => (await client.auth.getSession()).data.session.access_token
  const rpc = async (client, name, args) => {
    const answer = await client.rpc(name, args)
    return { data: answer.data, status: answer.status, code: answer.error?.code, message: answer.error?.message }
  }
  // The files of a song as the storage lists them: name, size, type, how long browsers may keep it.
  const filesOf = async (spot) =>
    ((await bucket.list(spot.folder)).data ?? []).map((entry) => [entry.name, entry.metadata?.size, entry.metadata?.mimetype, entry.metadata?.cacheControl])
  let linkCount = 0
  const linkFor = async (client, path) => (await client.storage.from('media').createSignedUrl(path, 300 + ++linkCount)).data?.signedUrl ?? null
  const tracksOf = async (client, releaseId) => {
    const answer = await client.from('release_tracks').select(TRACKS).eq('release_id', releaseId).order('position')
    return answer.error ? `error: ${answer.error.message}` : answer.data
  }
  const order = (tracks) => (Array.isArray(tracks) ? tracks.map((track) => `${track.position}:${track.song.title}`).join(' ') : String(tracks))
  // Stand-ins for songs where only the server's rules matter: it does not look inside a file.
  const fakeFiles = async (spot) => {
    const audio = await bucket.upload(spot.audio, new Blob(['not really sound'], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg', cacheControl: '31536000' })
    const analysis = await bucket.upload(spot.analysis, new Blob(['{}'], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' })
    if (audio.error || analysis.error) throw new Error(`Could not upload stand-in files: ${(audio.error ?? analysis.error).message}`)
  }
  const args = (releaseId, spot, songTitle, durationMs = 3030) => ({
    p_release_id: releaseId,
    p_song_id: spot.songId,
    p_version_id: spot.versionId,
    p_title: songTitle,
    p_duration_ms: durationMs,
  })

  const song = testSong()
  const made = await a.from('releases').insert({ title }).select().single()
  if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
  const id = made.data.id

  // --- Uploading a song ---------------------------------------------------------
  const one = place()
  const stranger = await uploadInPieces(url, key, place().audio, song)
  check('someone who is not logged in cannot upload a song', stranger.ok === false, show(stranger))
  const byFriend = await uploadInPieces(url, await token(f), one.audio, song)
  check('a friend cannot upload a song', byFriend.ok === false && byFriend.status === 403, show(byFriend))

  const uploaded = await uploadInPieces(url, await token(a), one.audio, song)
  check('the admin can upload a song in pieces', uploaded.ok === true && uploaded.progress.at(-1) === 1, show(uploaded))
  // What the app saves next to the song: built from the same sound as the test song.
  const sound = Float32Array.from({ length: 44100 * 3 }, (_, n) => {
    const t = n / 44100
    return t < 1 ? 0.5 * Math.sin(2 * Math.PI * 110 * t) : t < 2 ? 0 : 0.25 * Math.sin(2 * Math.PI * 3520 * t)
  })
  const analysisText = encodeAnalysis(await analyzeAudio([sound, sound], 44100))
  const analysisUp = await bucket.upload(one.analysis, new Blob([analysisText], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' })
  check('and its analysis file', !analysisUp.error, show(analysisUp.error))

  let files = await filesOf(one)
  check(
    'both are stored whole, as an MP3 and a JSON file that browsers may keep for a year',
    show(files) === show([['analysis.json', analysisText.length, 'application/json', YEAR], ['audio.mp3', song.length, 'audio/mpeg', YEAR]]),
    show(files),
  )
  const again = await uploadInPieces(url, await token(a), one.audio, new Uint8Array(1000))
  files = await filesOf(one)
  check('a song that is already there cannot be overwritten', again.ok === false && files.find((entry) => entry[0] === 'audio.mp3')?.[1] === song.length, show([again, files]))

  // --- Making it a track --------------------------------------------------------
  let answer = await rpc(f, 'add_track', args(id, one, 'By a friend'))
  check('a friend cannot make it a track', answer.status === 403 && answer.code === '42501', show(answer))
  const nowhere = place()
  answer = await rpc(a, 'add_track', args(id, nowhere, 'No file'))
  check('a track needs its song to be uploaded first', answer.status === 400 && /audio file/.test(answer.message ?? ''), show(answer))
  await bucket.upload(nowhere.audio, new Blob(['sound'], { type: 'audio/mpeg' }), { contentType: 'audio/mpeg' })
  answer = await rpc(a, 'add_track', args(id, nowhere, 'No analysis'))
  check('and its analysis file', answer.status === 400 && /analysis file/.test(answer.message ?? ''), show(answer))
  answer = await rpc(a, 'add_track', args(randomUUID(), one, 'No release'))
  check('and a release that exists', answer.status === 400 && /does not exist/.test(answer.message ?? ''), show(answer))
  answer = await rpc(a, 'add_track', args(id, one, 'No length', 0))
  check('and a length', answer.status === 400 && answer.code === '23514', show(answer))
  let tracks = await tracksOf(a, id)
  check('none of those tries left anything behind', Array.isArray(tracks) && tracks.length === 0 && ((await a.from('songs').select('id').in('id', [one.songId, nowhere.songId])).data ?? []).length === 0, show(tracks))

  answer = await rpc(a, 'add_track', args(id, one, 'First'))
  check('the admin can make the uploaded song track 1', answer.status === 200 && answer.data === 1, show(answer))
  const version = await a.from('song_versions').select('song_id, audio_path, analysis_path, duration_ms').eq('id', one.versionId).single()
  check(
    'the song knows its files and its length',
    version.data?.song_id === one.songId && version.data.audio_path === one.audio && version.data.analysis_path === one.analysis && version.data.duration_ms === 3030,
    show(version.error ?? version.data),
  )
  answer = await rpc(a, 'add_track', args(id, one, 'First again'))
  check('the same song cannot be added twice', answer.status === 409 && answer.code === '23505', show(answer))

  const two = place()
  const three = place()
  await fakeFiles(two)
  await fakeFiles(three)
  const second = await rpc(a, 'add_track', args(id, two, 'Second'))
  const third = await rpc(a, 'add_track', args(id, three, 'Third'))
  tracks = await tracksOf(a, id)
  check('new tracks go to the end', second.data === 2 && third.data === 3 && order(tracks) === '1:First 2:Second 3:Third', order(tracks))
  check(
    'one request brings each track with its song and length',
    Array.isArray(tracks) && tracks[0].song.id === one.songId && tracks[0].song.version?.id === one.versionId && tracks[0].song.version.duration_ms === 3030 && show(tracks[0].song.features) === '[]',
    show(tracks),
  )

  // --- Titles, featured artists, credits -------------------------------------------
  const renamed = await a.from('songs').update({ title: 'First (new name)', features: ['Guest One', 'ضيف'] }).eq('id', one.songId).select('title, features').single()
  check('the admin can change a title and the featured artists', renamed.data?.title === 'First (new name)' && show(renamed.data.features) === show(['Guest One', 'ضيف']), show(renamed.error ?? renamed.data))
  const credits = await a
    .from('credits')
    .insert([
      { song_id: one.songId, role: 'Producer', name: 'Someone', position: 1 },
      { song_id: one.songId, role: 'Mixing', name: 'Someone Else', position: 2 },
      { release_id: id, role: 'Cover art', name: 'A Painter', position: 1 },
    ])
    .select()
  check('and add credits to a song and to the release', !credits.error && credits.data.length === 3, show(credits.error ?? credits.data))
  const both = await a.from('credits').insert({ song_id: one.songId, release_id: id, role: 'Both', name: 'Nobody' }).select()
  check('a credit belongs to a song or to a release, never both', both.error?.code === '23514', show(both.error ?? both.data))
  const fixed = await a.from('credits').update({ name: 'Someone New' }).eq('id', credits.data[0].id).select().single()
  check('a credit can be corrected', fixed.data?.name === 'Someone New', show(fixed.error ?? fixed.data))

  // --- The order ---------------------------------------------------------------------
  answer = await rpc(a, 'reorder_tracks', { p_release_id: id, p_song_ids: [three.songId, one.songId, two.songId] })
  tracks = await tracksOf(a, id)
  check('the admin can put the tracks in a new order', answer.status === 204 && order(tracks) === '1:Third 2:First (new name) 3:Second', show([answer, order(tracks)]))
  const badOrders = {
    'one left out': [three.songId, one.songId],
    'one twice': [three.songId, one.songId, one.songId],
    'a song from elsewhere': [three.songId, one.songId, randomUUID()],
    'nothing at all': [],
  }
  const refusals = []
  for (const songIds of Object.values(badOrders)) refusals.push((await rpc(a, 'reorder_tracks', { p_release_id: id, p_song_ids: songIds })).status)
  tracks = await tracksOf(a, id)
  check(
    'an order that does not list every track exactly once is refused and changes nothing',
    refusals.every((status) => status === 400) && order(tracks) === '1:Third 2:First (new name) 3:Second',
    show([Object.keys(badOrders), refusals, order(tracks)]),
  )

  // --- What a friend gets ------------------------------------------------------------
  const friendSees = async (client = f) => {
    const theirBucket = client.storage.from('media')
    const rows = await tracksOf(client, id)
    const songs = await client.from('songs').select('id').in('id', [one.songId, two.songId, three.songId])
    const versions = await client.from('song_versions').select('id').in('id', [one.versionId, two.versionId, three.versionId])
    const shown = await client.from('credits').select('id').or(`release_id.eq.${id},song_id.eq.${one.songId}`)
    const links = await theirBucket.createSignedUrls([one.audio, one.analysis], 60)
    return {
      tracks: Array.isArray(rows) ? rows.length : rows,
      songs: songs.data?.length,
      versions: versions.data?.length,
      credits: shown.data?.length,
      links: (links.data ?? []).filter((entry) => entry.signedUrl).length,
      download: !(await theirBucket.download(one.audio)).error,
      list: ((await theirBucket.list(one.folder)).data ?? []).length,
    }
  }
  const NOTHING = show({ tracks: 0, songs: 0, versions: 0, credits: 0, links: 0, download: false, list: 0 })
  let seen = await friendSees()
  check('of a draft, a friend gets no track, song, credit or file', show(seen) === NOTHING, show(seen))

  const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString()
  let moved = await a.from('releases').update({ status: 'scheduled', release_at: tomorrow }).eq('id', id).select('status').single()
  seen = await friendSees()
  check('before the drop, still nothing: the song cannot be read early', moved.data?.status === 'scheduled' && show(seen) === NOTHING, show(moved.error ?? seen))
  check('while the admin can already listen', (await fetch(await linkFor(a, one.audio))).status === 200)

  const minuteAgo = new Date(Date.now() - 60_000).toISOString()
  moved = await a.from('releases').update({ status: 'live', release_at: minuteAgo }).eq('id', id).select('status').single()
  seen = await friendSees()
  check(
    'after the drop a friend gets the tracks, the songs, the credits and the files',
    moved.data?.status === 'live' && show({ ...seen, list: 0 }) === show({ tracks: 3, songs: 3, versions: 3, credits: 3, links: 2, download: true, list: 0 }),
    show(moved.error ?? seen),
  )
  const friendTracks = await tracksOf(f, id)
  check(
    'in the order the admin set, with titles, featured artists and lengths',
    order(friendTracks) === '1:Third 2:First (new name) 3:Second' && show(friendTracks[1].song.features) === show(['Guest One', 'ضيف']) && friendTracks[1].song.version?.duration_ms === 3030,
    show(friendTracks),
  )
  const friendCredits = await f.from('credits').select('role, name').eq('song_id', one.songId).order('position')
  check('and the credits in order', show(friendCredits.data) === show([{ role: 'Producer', name: 'Someone New' }, { role: 'Mixing', name: 'Someone Else' }]), show(friendCredits.error ?? friendCredits.data))

  const audioLink = await linkFor(f, one.audio)
  const whole = await fetch(audioLink)
  const wholeBytes = new Uint8Array(await whole.arrayBuffer())
  check(
    "the friend's link plays the very file that was uploaded",
    whole.status === 200 && whole.headers.get('content-type') === 'audio/mpeg' && fingerprint(wholeBytes) === fingerprint(song) && inspectMp3(wholeBytes)?.bitrate === 320,
    show([whole.status, whole.headers.get('content-type'), wholeBytes.length]),
  )
  const slice = await fetch(audioLink, { headers: { range: 'bytes=1000-1999' } })
  const sliceBytes = new Uint8Array(await slice.arrayBuffer())
  check(
    'and can be asked for any part of it, which is what jumping within a song needs',
    slice.status === 206 && slice.headers.get('content-range') === `bytes 1000-1999/${song.length}` && fingerprint(sliceBytes) === fingerprint(song.subarray(1000, 2000)),
    show([slice.status, slice.headers.get('content-range'), sliceBytes.length]),
  )
  const read = parseAnalysis(await (await fetch(await linkFor(f, one.analysis))).text())
  check(
    'the analysis file reads back as 800 peaks and 16 bands, 20 times a second',
    read !== null && read.duration === 3 && read.peaks.length === 800 && read.levels.length === 3 * FRAMES_PER_SECOND * BAND_COUNT,
    show(read && [read.duration, read.peaks.length, read.levels.length]),
  )

  // --- A release for some friends only ---------------------------------------------------
  // The server keeps a copy of a file it has just handed out. That copy must
  // never reach someone else.
  const chosen = await a.from('releases').update({ audience_mode: 'selected' }).eq('id', id).select('audience_mode').single()
  const invited = await a.from('release_audience').insert({ release_id: id, user_id: friendLogin.id }).select()
  seen = await friendSees()
  const outside = await friendSees(o)
  check(
    'when a release is for chosen friends, a chosen friend gets it',
    chosen.data?.audience_mode === 'selected' && !invited.error && seen.tracks === 3 && seen.links === 2 && seen.download === true,
    show(chosen.error ?? invited.error ?? seen),
  )
  check('and a friend who was not chosen gets nothing, not even the file the other one just played', show(outside) === NOTHING, show(outside))
  await a.from('releases').update({ audience_mode: 'everyone' }).eq('id', id)

  // --- What a friend cannot do ---------------------------------------------------------
  const tries = {
    rename: ((await f.from('songs').update({ title: 'Changed by a friend' }).eq('id', one.songId).select()).data ?? []).length,
    'move a track': ((await f.from('release_tracks').update({ position: 9 }).eq('release_id', id).eq('song_id', one.songId).select()).data ?? []).length,
    'drop a track': ((await f.from('release_tracks').delete().eq('release_id', id).select()).data ?? []).length,
    'delete a song': ((await f.from('songs').delete().eq('id', one.songId).select()).data ?? []).length,
    'change a credit': ((await f.from('credits').update({ name: 'A Friend' }).eq('release_id', id).select()).data ?? []).length,
    'delete a credit': ((await f.from('credits').delete().eq('release_id', id).select()).data ?? []).length,
    'delete files': ((await friendBucket.remove([one.audio, one.analysis])).data ?? []).length,
  }
  const addCredit = await f.from('credits').insert({ song_id: one.songId, role: 'Fan', name: 'A Friend' }).select()
  const calls = [
    await rpc(f, 'reorder_tracks', { p_release_id: id, p_song_ids: [one.songId, two.songId, three.songId] }),
    await rpc(f, 'remove_track', { p_release_id: id, p_song_id: one.songId }),
    await rpc(f, 'delete_release', { p_release_id: id }),
  ]
  tracks = await tracksOf(a, id)
  const stillThere = await a.from('credits').select('name').eq('release_id', id).single()
  files = await filesOf(one)
  check(
    'a friend cannot change, reorder or remove anything, even of a live release',
    Object.values(tries).every((count) => count === 0) && Boolean(addCredit.error) && calls.every((call) => call.status === 403) &&
      order(tracks) === '1:Third 2:First (new name) 3:Second' && stillThere.data?.name === 'A Painter' && files.length === 2,
    show([tries, addCredit.error?.code, calls.map((call) => call.status), order(tracks), stillThere.data, files.length]),
  )

  await a.from('releases').update({ status: 'draft' }).eq('id', id)
  seen = await friendSees()
  check('back to a draft, the friend loses the tracks, songs and credits at once, and gets no new link', show({ ...seen, download: false }) === NOTHING, show(seen))
  // A login is renewed every hour. From then on the server asks the rules again.
  const renewed = await friendSees((await logIn(friend.username, friend.password)).client)
  check('and with a renewed login, no file either', show(renewed) === NOTHING, show(renewed))
  const lingering = await fetch(audioLink)
  await lingering.arrayBuffer()
  console.log(`note until then, the copy the server kept for that friend still answers: direct download ${seen.download ? 'yes' : 'no'}, the link made earlier ${lingering.status === 200 ? 'yes' : 'no'}`)

  // --- Removing a track -----------------------------------------------------------------
  // The app deletes the files of the song first, then takes the track off.
  let removed = await bucket.remove([one.audio, one.analysis])
  answer = await rpc(a, 'remove_track', { p_release_id: id, p_song_id: one.songId })
  check('the admin can remove a track, and its song goes with it', removed.data?.length === 2 && answer.status === 200 && answer.data === true, show([removed.error ?? removed.data?.length, answer]))
  tracks = await tracksOf(a, id)
  const leftovers = {
    songs: (await a.from('songs').select('id').eq('id', one.songId)).data?.length,
    versions: (await a.from('song_versions').select('id').eq('song_id', one.songId)).data?.length,
    credits: (await a.from('credits').select('id').eq('song_id', one.songId)).data?.length,
    files: (await filesOf(one)).length,
  }
  check('nothing of the song is left: no mix, no credit, no file', show(leftovers) === show({ songs: 0, versions: 0, credits: 0, files: 0 }), show(leftovers))
  check('and the other tracks close the gap', order(tracks) === '1:Third 2:Second', order(tracks))
  answer = await rpc(a, 'remove_track', { p_release_id: id, p_song_id: one.songId })
  check('removing it a second time changes nothing', answer.status === 200 && answer.data === false && order(await tracksOf(a, id)) === '1:Third 2:Second', show(answer))

  // --- A song too big for one piece -------------------------------------------------------
  const big = longSong(53)
  const four = place()
  const started = Date.now()
  const bigUp = await uploadInPieces(url, await token(a), four.audio, big)
  const took = ((Date.now() - started) / 1000).toFixed(1)
  const rising = bigUp.ok && bigUp.progress.every((value, i) => i === 0 || value >= bigUp.progress[i - 1])
  check(
    `a ${(big.length / 1024 / 1024).toFixed(1)} MB song goes up in two pieces (${took} s here)`,
    big.length > PIECE_BYTES && bigUp.ok === true && show(bigUp.requests) === show(['POST 201', 'PATCH 204']) && rising && bigUp.progress.at(-1) === 1,
    show({ ...bigUp, progress: bigUp.progress?.length }),
  )
  const bigBack = new Uint8Array(await (await fetch(await linkFor(a, four.audio))).arrayBuffer())
  check('and arrives whole', bigBack.length === big.length && fingerprint(bigBack) === fingerprint(big), `${bigBack.length} of ${big.length} bytes`)
  await bucket.upload(four.analysis, new Blob([analysisText], { type: 'application/json' }), { contentType: 'application/json', cacheControl: '31536000' })
  answer = await rpc(a, 'add_track', args(id, four, 'Fourth', 160_600))
  check('it becomes the last track', answer.data === 3 && order(await tracksOf(a, id)) === '1:Third 2:Second 3:Fourth', show(answer))

  // --- Deleting the release -----------------------------------------------------------------
  // Again the files go first: those of every song, and the release's own.
  const doomed = [two, three, four].flatMap((spot) => [spot.audio, spot.analysis])
  removed = await bucket.remove(doomed)
  answer = await rpc(a, 'delete_release', { p_release_id: id })
  check('the admin can delete the release with everything on it', removed.data?.length === doomed.length && answer.status === 200 && answer.data === true, show([removed.error ?? removed.data?.length, answer]))
  const after = {
    release: (await a.from('releases').select('id').eq('id', id)).data?.length,
    tracks: (await a.from('release_tracks').select('song_id').eq('release_id', id)).data?.length,
    songs: (await a.from('songs').select('id').in('id', [two.songId, three.songId, four.songId])).data?.length,
    versions: (await a.from('song_versions').select('id').in('song_id', [two.songId, three.songId, four.songId])).data?.length,
    credits: (await a.from('credits').select('id').eq('release_id', id)).data?.length,
    files: (await Promise.all([two, three, four].map(filesOf))).flat().length,
  }
  check('no track, song, mix, credit or file of it is left', show(after) === show({ release: 0, tracks: 0, songs: 0, versions: 0, credits: 0, files: 0 }), show(after))
  answer = await rpc(a, 'delete_release', { p_release_id: id })
  check('deleting it a second time changes nothing', answer.status === 200 && answer.data === false, show(answer))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = adminClient ? await removeCheckReleases(adminClient) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway release, songs and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway release, songs and files are deleted', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
}

finish()
