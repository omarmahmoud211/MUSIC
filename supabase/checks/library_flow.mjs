// Check for step 1.6: publishing a release and what friends then get, through
// the real server with the public key, the same way the app does it. It
// proves that only the admin can publish a release or take it back, that a
// release cannot go out without a title, a cover and a track, that a friend's
// Home and release page get exactly what is out (newest first, with tracks,
// credits and colors), and that the admin's own Home leaves drafts out.
//
// The throwaway releases go out to the throwaway friend only, so no real
// friend ever sees them. Everything is deleted at the end.
//
// Run it with:   npm run library:check

import { randomUUID } from 'node:crypto'
import { buildTheme, contrast, picksOf, READABLE } from '../../src/lib/theme.ts'
import { logIn, makeAccount, newClient, removeCheckReleases, reporter } from './lib/api.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const { check, finish } = reporter()
const show = (value) => JSON.stringify(value)
const titleOf = (name) => `${CHECK_LABEL}: ${name}`

// The requests of src/lib/library.ts and src/lib/trackRead.ts, word for word.
const RELEASE_FIELDS = 'id, title, type, status, release_at, cover_path, palette, theme, release_tracks(count)'
const TRACKS = 'position, song:songs!inner(id, title, features, version:song_versions!songs_current_version_fkey(id, duration_ms))'

const file = (words, type) => new Blob([words], { type })
const palette = ['#c1121f', '#0b7a75', '#f1e9da', '#19323c', '#f4a261']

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

  const rpc = async (client, name, releaseId) => {
    const answer = await client.rpc(name, { p_release_id: releaseId })
    return { data: answer.data, code: answer.error?.code, message: answer.error?.message }
  }
  // Home, as the app asks for it. The admin's own Home adds two conditions.
  const library = async (client, asAdmin = false) => {
    let query = client.from('releases').select(RELEASE_FIELDS)
    if (asAdmin) query = query.neq('status', 'draft').lte('release_at', new Date().toISOString())
    const answer = await query.order('release_at', { ascending: false }).order('created_at', { ascending: false })
    if (answer.error) return `error: ${answer.error.message}`
    return answer.data.filter((row) => row.title.startsWith(`${CHECK_LABEL}:`))
  }
  const names = (rows) => (Array.isArray(rows) ? rows.map((row) => row.title.slice(CHECK_LABEL.length + 2)).join(' | ') : String(rows))
  const tracksOf = async (client, releaseId, onlyOut = false) => {
    let query = client.from('release_tracks').select(TRACKS).eq('release_id', releaseId)
    if (onlyOut) query = query.eq('is_hidden', false).or(`available_at.is.null,available_at.lte."${new Date().toISOString()}"`)
    const answer = await query.order('position')
    return answer.error ? `error: ${answer.error.message}` : answer.data.map((row) => row.song.title).join(' | ')
  }
  const creditsOf = async (client, releaseId, songIds) => {
    const owners = [`release_id.eq.${releaseId}`, ...(songIds.length > 0 ? [`song_id.in.(${songIds.join(',')})`] : [])]
    const answer = await client.from('credits').select('*').or(owners.join(',')).order('position').order('id')
    // The app sorts them by owner itself, so here they are put in the order of their words.
    return answer.error ? `error: ${answer.error.message}` : answer.data.map((credit) => `${credit.role}: ${credit.name}`).sort().join(' | ')
  }
  const start = async (name) => {
    const made = await a.from('releases').insert({ title: titleOf(name), type: 'ep' }).select().single()
    if (made.error) throw new Error(`Could not start a release: ${made.error.message}`)
    // Only the throwaway friend is in its audience.
    const audience = await a.from('releases').update({ audience_mode: 'selected' }).eq('id', made.data.id).select().single()
    const chosen = await a.from('release_audience').insert({ release_id: made.data.id, user_id: friendLogin.id })
    if (audience.error || chosen.error) throw new Error(`Could not set the audience: ${(audience.error ?? chosen.error).message}`)
    return made.data.id
  }
  const addCover = async (releaseId) => {
    const options = { contentType: 'image/jpeg', cacheControl: '3600', upsert: true }
    const cover = `releases/${releaseId}/cover.jpg`
    const blur = `releases/${releaseId}/cover_blur.jpg`
    const up = await Promise.all([bucket.upload(blur, file('blur', 'image/jpeg'), options), bucket.upload(cover, file('cover', 'image/jpeg'), options)])
    const saved = await a.from('releases').update({ cover_path: cover, cover_blur_path: blur, palette }).eq('id', releaseId).select().single()
    const failed = up.find((answer) => answer.error)?.error ?? saved.error
    if (failed) throw new Error(`Could not add a cover: ${failed.message}`)
    return cover
  }
  const addTrack = async (releaseId, songTitle) => {
    const songId = randomUUID()
    const versionId = randomUUID()
    const folder = `songs/${songId}/${versionId}`
    const options = { cacheControl: '31536000' }
    const up = await Promise.all([
      bucket.upload(`${folder}/audio.mp3`, file('not really sound', 'audio/mpeg'), { ...options, contentType: 'audio/mpeg' }),
      bucket.upload(`${folder}/analysis.json`, file('{}', 'application/json'), { ...options, contentType: 'application/json' }),
    ])
    const added = await a.rpc('add_track', { p_release_id: releaseId, p_song_id: songId, p_version_id: versionId, p_title: songTitle, p_duration_ms: 187000 })
    const failed = up.find((answer) => answer.error)?.error ?? added.error
    if (failed) throw new Error(`Could not add a track: ${failed.message}`)
    return songId
  }

  // --- Who may publish, and what a release needs ---------------------------------
  const first = await start('first')
  let answers = await Promise.all([rpc(newClient(), 'publish_release', first), rpc(o, 'publish_release', first), rpc(f, 'publish_release', first)])
  check('nobody but the admin can publish a release: not a visitor, not a friend', answers.every((answer) => answer.code === '42501'), show(answers))

  let answer = await rpc(a, 'publish_release', first)
  check('the admin cannot publish a release without a cover', answer.code === 'P0001' && /cover/.test(answer.message ?? ''), show(answer))
  const firstCover = await addCover(first)
  answer = await rpc(a, 'publish_release', first)
  check('nor without a track', answer.code === 'P0001' && /track/.test(answer.message ?? ''), show(answer))
  const songOne = await addTrack(first, 'Opening')
  const songTwo = await addTrack(first, 'Closing')
  const untitled = await a.from('releases').update({ title: '   ' }).eq('id', first).select().single()
  answer = await rpc(a, 'publish_release', first)
  check('nor without a title', !untitled.error && answer.code === 'P0001' && /title/.test(answer.message ?? ''), show(answer))
  await a.from('releases').update({ title: titleOf('first') }).eq('id', first)

  const credits = await a.from('credits').insert([
    { release_id: first, role: 'Producer', name: 'Check Producer', position: 1 },
    { song_id: songTwo, role: 'Writer', name: 'Check Writer', position: 1 },
  ])
  const look = await a.from('releases').update({ theme: { accent: '#ffd166' } }).eq('id', first).select().single()
  check('the admin can add credits and save a color pick', !credits.error && !look.error && show(look.data?.theme) === show({ accent: '#ffd166' }), show(credits.error ?? look.error ?? look.data))
  const notColors = await a.from('releases').update({ theme: 'red' }).eq('id', first).select()
  check('picks that are not a list of named colors are refused', notColors.error?.code === '23514', show(notColors.error ?? notColors.data))

  let home = await library(f)
  check('before it is published, the friend it is meant for has nothing on Home', names(home) === '', names(home))
  check('nor any of its tracks or credits', (await tracksOf(f, first)) === '' && (await creditsOf(f, first, [songOne, songTwo])) === '')

  // --- Publishing -----------------------------------------------------------------
  const before = Date.now()
  answer = await rpc(a, 'publish_release', first)
  const droppedAt = new Date(answer.data ?? 0).getTime()
  check('with a title, a cover and a track, the admin publishes it, and it drops at that moment', !answer.code && Math.abs(droppedAt - before) < 60_000, show(answer))

  home = await library(f)
  const row = Array.isArray(home) ? home[0] : null
  check(
    'the friend now has it on Home, with its type, its number of tracks, its cover and its colors',
    names(home) === 'first' && row.type === 'ep' && row.release_tracks[0]?.count === 2 && row.cover_path === firstCover && show(row.palette) === show(palette) && row.status === 'live',
    show(home),
  )
  const theme = row ? buildTheme(row.palette, picksOf(row.theme)) : null
  check(
    'the page built from those colors uses the picked accent and can be read',
    theme?.accent === '#ffd166' && [theme.text, theme.muted, theme.accent].every((color) => contrast(color, theme.background) >= READABLE),
    show(theme),
  )
  check('and its tracks in order', (await tracksOf(f, first)) === 'Opening | Closing', await tracksOf(f, first))
  check(
    'and the credits of the release and of its songs, in one request',
    (await creditsOf(f, first, [songOne, songTwo])) === 'Producer: Check Producer | Writer: Check Writer',
    await creditsOf(f, first, [songOne, songTwo]),
  )
  const link = await f.storage.from('media').createSignedUrl(firstCover, 120)
  const got = link.data ? await fetch(link.data.signedUrl) : null
  check('and the cover itself', got?.status === 200 && (await got.text()) === 'cover', show(link.error ?? got?.status))
  check('a friend who is not in its audience still has nothing', names(await library(o)) === '' && (await tracksOf(o, first)) === '', names(await library(o)))

  const friendLook = await f.from('releases').update({ theme: { accent: '#000000' } }).eq('id', first).select()
  const friendCredit = await f.from('credits').insert({ release_id: first, role: 'Fan', name: 'A friend', position: 9 })
  check('a friend cannot change its colors or its credits', (friendLook.data ?? []).length === 0 && Boolean(friendCredit.error), show([friendLook.data, friendCredit.error?.code]))

  // --- A second release, and the admin's own Home ---------------------------------
  const second = await start('second')
  await addCover(second)
  await addTrack(second, 'Only one')
  await start('still a draft')
  check('the admin reads every release, drafts too', names(await library(a)).split(' | ').sort().join(' | ') === 'first | second | still a draft', names(await library(a)))
  check("the admin's Home shows only what is out", names(await library(a, true)) === 'first', names(await library(a, true)))
  answer = await rpc(a, 'publish_release', second)
  check('the second release is published', !answer.code, show(answer))
  check('Home lists the newest release first', names(await library(f)) === 'second | first' && names(await library(a, true)) === 'second | first', names(await library(f)))

  // --- Hidden and later tracks on the admin's own release page --------------------
  const hide = await a.from('release_tracks').update({ is_hidden: true }).eq('release_id', first).eq('song_id', songTwo).select()
  check(
    'a hidden track stays off the release page: for the friend, and for the admin looking as a friend',
    (hide.data ?? []).length === 1 && (await tracksOf(f, first)) === 'Opening' && (await tracksOf(a, first, true)) === 'Opening' && (await tracksOf(a, first)) === 'Opening | Closing',
    show([await tracksOf(f, first), await tracksOf(a, first, true), await tracksOf(a, first)]),
  )
  const later = new Date(Date.now() + 3_600_000).toISOString()
  await a.from('release_tracks').update({ is_hidden: false, available_at: later }).eq('release_id', first).eq('song_id', songTwo)
  check('so does a track that comes later', (await tracksOf(f, first)) === 'Opening' && (await tracksOf(a, first, true)) === 'Opening', show([await tracksOf(f, first), await tracksOf(a, first, true)]))
  const earlier = new Date(Date.now() - 3_600_000).toISOString()
  await a.from('release_tracks').update({ available_at: earlier }).eq('release_id', first).eq('song_id', songTwo)
  check('and it joins once its time has come', (await tracksOf(f, first)) === 'Opening | Closing' && (await tracksOf(a, first, true)) === 'Opening | Closing', show([await tracksOf(f, first), await tracksOf(a, first, true)]))

  // --- Taking a release back ------------------------------------------------------
  answers = await Promise.all([rpc(newClient(), 'unpublish_release', first), rpc(o, 'unpublish_release', first), rpc(f, 'unpublish_release', first)])
  check('nobody but the admin can take a release back', answers.every((each) => each.code === '42501') && names(await library(f)) === 'second | first', show(answers))
  answer = await rpc(a, 'unpublish_release', first)
  check('the admin takes the first release back', answer.data === true, show(answer))
  check('the friend loses it at once: Home, tracks and credits', names(await library(f)) === 'second' && (await tracksOf(f, first)) === '' && (await creditsOf(f, first, [songOne, songTwo])) === '', names(await library(f)))
  check("and it leaves the admin's Home", names(await library(a, true)) === 'second', names(await library(a, true)))
  const kept = await a.from('releases').select('status, release_at').eq('id', first).single()
  check('it is a draft again and keeps its first drop time', kept.data?.status === 'draft' && new Date(kept.data.release_at).getTime() === droppedAt, show(kept.data))

  // Published again a moment later, it is not suddenly the newest.
  answer = await rpc(a, 'publish_release', first)
  check('published again, it keeps that time, so it does not jump ahead of newer releases', new Date(answer.data ?? 0).getTime() === droppedAt && names(await library(f)) === 'second | first', show([answer, names(await library(f))]))

  const emptied = await a.from('releases').update({ title: '' }).eq('id', first).select()
  check('a release that is out cannot lose its title', emptied.error?.code === '23514', show(emptied.error ?? emptied.data))
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = adminClient ? await removeCheckReleases(adminClient) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway releases, songs and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway releases, songs and files are deleted', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
}

finish()
