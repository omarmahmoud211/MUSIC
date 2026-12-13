// Check for step 1.4: releases and their cover files, through the real server
// with the public key, the same way the app does it. It proves that only the
// admin can make, change and delete releases and files, and that a friend gets
// nothing of a draft, only the blurred cover before the drop, and the cover
// after it.
//
// It uses throwaway accounts and one throwaway release, and deletes them.
//
// Run it with:   npm run releases:check

import { logIn, makeAccount, newClient, removeCheckReleases, reporter } from './lib/api.mjs'
import { CHECK_LABEL, removeCheckData } from './lib/sql.mjs'

const { check, finish } = reporter()
const title = `${CHECK_LABEL}: releases flow`
// The server does not look inside a file, so plain words stand in for pictures.
const file = (words) => new Blob([words], { type: 'image/jpeg' })
const options = { contentType: 'image/jpeg', cacheControl: '3600', upsert: true }
const show = (value) => JSON.stringify(value)
const read = async (link) => {
  const answer = await fetch(link)
  return { status: answer.status, type: answer.headers.get('content-type'), words: await answer.text() }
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
  mine.usernames.push(admin.username, friend.username)
  const a = (await logIn(admin.username, admin.password)).client
  const f = (await logIn(friend.username, friend.password)).client
  adminClient = a
  await removeCheckReleases(a)
  const bucket = a.storage.from('media')
  const friendBucket = f.storage.from('media')

  // --- The admin makes a draft ------------------------------------------------
  const made = await a.from('releases').insert({}).select().single()
  check(
    'the admin can start a release: an untitled draft single with no cover',
    !made.error && made.data.status === 'draft' && made.data.type === 'single' && made.data.title === '' && made.data.cover_path === null && made.data.palette === null,
    show(made.error ?? made.data),
  )
  const id = made.data.id
  const coverPath = `releases/${id}/cover.jpg`
  const blurPath = `releases/${id}/cover_blur.jpg`
  const folder = `releases/${id}`

  let saved = await a.from('releases').update({ title, type: 'ep' }).eq('id', id).select().single()
  check('and save its title and type', !saved.error && saved.data.title === title && saved.data.type === 'ep', show(saved.error ?? saved.data))

  let bad = await a.from('releases').update({ type: 'mixtape' }).eq('id', id).select()
  check('a type that does not exist is refused', Boolean(bad.error), show(bad.data))
  bad = await a.from('releases').update({ cover_path: 'releases/00000000-0000-4000-8000-000000000000/cover.jpg' }).eq('id', id).select()
  check("a cover kept in another release's folder is refused", bad.error?.code === '23514', show(bad.error ?? bad.data))

  const untitled = await a.from('releases').insert({}).select().single()
  bad = await a.from('releases').update({ status: 'live', release_at: new Date().toISOString() }).eq('id', untitled.data.id).select()
  check(
    'a release without a title cannot be published, and the app can tell why',
    bad.error?.code === '23514' && bad.error.message.includes('releases_published_complete'),
    show(bad.error ?? bad.data),
  )
  await a.from('releases').delete().eq('id', untitled.data.id)

  // --- Cover files --------------------------------------------------------------
  const first = await Promise.all([bucket.upload(blurPath, file('blur one'), options), bucket.upload(coverPath, file('cover one'), options)])
  check('the admin can upload a cover and its blurred copy', first.every((answer) => !answer.error), show(first.map((answer) => answer.error?.message)))

  const palette = ['#14213d', '#fca311', '#e5e5e5', '#d62828', '#3b4b6a']
  saved = await a.from('releases').update({ cover_path: coverPath, cover_blur_path: blurPath, palette }).eq('id', id).select().single()
  check(
    'and save where they are, with the five colors',
    !saved.error && saved.data.cover_path === coverPath && saved.data.cover_blur_path === blurPath && show(saved.data.palette) === show(palette),
    show(saved.error ?? saved.data),
  )

  let listed = await bucket.list(folder)
  check(
    'both files are stored as JPEG pictures that browsers may keep for an hour',
    !listed.error && listed.data.length === 2 && listed.data.every((entry) => entry.metadata?.mimetype === 'image/jpeg' && entry.metadata?.cacheControl === 'max-age=3600'),
    show(listed.error ?? listed.data.map((entry) => [entry.name, entry.metadata?.mimetype, entry.metadata?.cacheControl])),
  )

  const oldLink = await bucket.createSignedUrl(coverPath, 600)
  let got = oldLink.data ? await read(oldLink.data.signedUrl) : null
  check('a signed link gives the admin the cover', got?.status === 200 && got.words === 'cover one' && got.type === 'image/jpeg', show(oldLink.error ?? got))

  const replaced = await bucket.upload(coverPath, file('cover two'), options)
  check('the admin can replace the cover', !replaced.error, show(replaced.error))
  const newLink = await bucket.createSignedUrl(coverPath, 601)
  got = newLink.data ? await read(newLink.data.signedUrl) : null
  check('a new link gives the new cover, not a stale copy', got?.status === 200 && got.words === 'cover two', show(newLink.error ?? got))
  const stale = oldLink.data ? await read(oldLink.data.signedUrl) : null
  console.log(`note a link made before the replace now gives: "${stale?.words}" (status ${stale?.status})`)

  // --- A friend and a draft -------------------------------------------------------
  const seen = await f.from('releases').select('id').eq('id', id)
  check('a friend does not see the draft', !seen.error && seen.data.length === 0, show(seen.error ?? seen.data))
  const friendMade = await f.from('releases').insert({ title }).select()
  check('a friend cannot start a release', friendMade.error?.code === '42501', show(friendMade.error ?? friendMade.data))
  const friendSaved = await f.from('releases').update({ title: `${title} (changed by a friend)` }).eq('id', id).select()
  const friendDeleted = await f.from('releases').delete().eq('id', id).select()
  const untouched = await a.from('releases').select('title').eq('id', id).single()
  check(
    'a friend cannot change or delete one',
    (friendSaved.data ?? []).length === 0 && (friendDeleted.data ?? []).length === 0 && untouched.data?.title === title,
    show([friendSaved.data, friendDeleted.data, untouched.data]),
  )

  const noLinks = async (client) => {
    const one = await client.storage.from('media').createSignedUrl(coverPath, 60)
    const both = await client.storage.from('media').createSignedUrls([coverPath, blurPath], 60)
    return !one.data?.signedUrl && (both.data ?? []).every((entry) => !entry.signedUrl)
  }
  check("a friend gets no link to a draft's cover, nor to its blurred copy", await noLinks(f))
  const friendDownload = await friendBucket.download(blurPath)
  const friendList = await friendBucket.list(folder)
  check('and can neither download nor list them', Boolean(friendDownload.error) && (friendList.data ?? []).length === 0, show(friendList.data))

  const friendUpload = await friendBucket.upload(`${folder}/extra.jpg`, file('from a friend'), { contentType: 'image/jpeg' })
  const friendReplace = await friendBucket.upload(coverPath, file('from a friend'), options)
  const friendRemove = await friendBucket.remove([coverPath, blurPath])
  listed = await bucket.list(folder)
  const coverNow = await bucket.createSignedUrl(coverPath, 602)
  got = coverNow.data ? await read(coverNow.data.signedUrl) : null
  check(
    'a friend cannot upload, replace or delete a file',
    Boolean(friendUpload.error) && Boolean(friendReplace.error) && (friendRemove.data ?? []).length === 0 && listed.data?.length === 2 && got?.words === 'cover two',
    show([friendUpload.error?.message, friendReplace.error?.message, friendRemove.data, listed.data?.map((entry) => entry.name), got]),
  )

  const visitor = newClient()
  const visitorRows = await visitor.from('releases').select('id')
  check('someone who is not logged in gets nothing at all', (visitorRows.data ?? []).length === 0 && (await noLinks(visitor)), show(visitorRows.data))

  // --- Before and after the drop -----------------------------------------------------
  const tomorrow = new Date(Date.now() + 24 * 3600_000).toISOString()
  const scheduled = await a.from('releases').update({ status: 'scheduled', release_at: tomorrow }).eq('id', id).select().single()
  let links = await friendBucket.createSignedUrls([coverPath, blurPath], 60)
  let byPath = new Map((links.data ?? []).map((entry) => [entry.path, entry.signedUrl]))
  got = byPath.get(blurPath) ? await read(byPath.get(blurPath)) : null
  check(
    'before the drop a friend gets the blurred copy, and only that',
    !scheduled.error && got?.status === 200 && got.words === 'blur one' && !byPath.get(coverPath),
    show(scheduled.error ?? links.data),
  )
  let friendRow = await f.from('releases').select('id, title').eq('id', id)
  check('and still nothing else about the release', (friendRow.data ?? []).length === 0, show(friendRow.data))

  const minuteAgo = new Date(Date.now() - 60_000).toISOString()
  const live = await a.from('releases').update({ status: 'live', release_at: minuteAgo }).eq('id', id).select().single()
  links = await friendBucket.createSignedUrls([coverPath, blurPath], 60)
  byPath = new Map((links.data ?? []).map((entry) => [entry.path, entry.signedUrl]))
  got = byPath.get(coverPath) ? await read(byPath.get(coverPath)) : null
  friendRow = await f.from('releases').select('id, title, palette').eq('id', id)
  check(
    'after the drop a friend gets the cover, the title and the colors',
    !live.error && got?.status === 200 && got.words === 'cover two' && friendRow.data?.[0]?.title === title && show(friendRow.data?.[0]?.palette) === show(palette),
    show(live.error ?? [links.data, friendRow.data]),
  )

  await a.from('releases').update({ status: 'draft' }).eq('id', id)
  check('back to a draft, the friend loses all of it again', (await noLinks(f)) && ((await f.from('releases').select('id').eq('id', id)).data ?? []).length === 0)

  // --- The admin deletes it ------------------------------------------------------------
  listed = await bucket.list(folder, { limit: 1000 })
  const removed = await bucket.remove((listed.data ?? []).map((entry) => `${folder}/${entry.name}`))
  check('the admin can delete the files', !removed.error && removed.data.length === 2, show(removed.error ?? removed.data))
  const gone = await a.from('releases').delete().eq('id', id).select('id')
  check('and the release', !gone.error && gone.data.length === 1, show(gone.error ?? gone.data))
  listed = await bucket.list(folder)
  const after = await a.from('releases').select('id').eq('id', id)
  check('nothing of it is left', listed.data?.length === 0 && after.data?.length === 0, show([listed.data, after.data]))
  const dead = newLink.data ? await read(newLink.data.signedUrl) : null
  console.log(`note a link to the deleted cover now answers with status ${dead?.status}`)
} catch (error) {
  check('the check ran to the end', false, error instanceof Error ? error.message : String(error))
} finally {
  try {
    const left = adminClient ? await removeCheckReleases(adminClient) : { releases: 0, songs: 0, files: 0 }
    check('the throwaway release and files are deleted', left.releases + left.songs + left.files === 0, show(left))
  } catch (error) {
    check('the throwaway release and files are deleted', false, String(error))
  }
  try {
    const left = removeCheckData(mine)
    check('the throwaway accounts and links are deleted', left.users + left.profiles + left.links === 0, show(left))
  } catch (error) {
    check('the throwaway accounts and links are deleted', false, String(error))
  }
}

finish()
