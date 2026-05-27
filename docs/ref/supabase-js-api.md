# Supabase JS Client v2 — API Reference

Source: https://supabase.com/docs/reference/javascript/introduction
Fetched: 2026-05-27

---

## Client Initialization

```ts
import { createClient } from '@supabase/supabase-js'

const supabase = createClient('https://xyzcompany.supabase.co', 'your-publishable-key')

// With options
const supabase = createClient(url, key, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  }
})
```

**Latest version:** 2.106.2 (as of 2026-05-26)

---

## Database (PostgREST)

### Select

```ts
const { data, error } = await supabase
  .from('characters')
  .select()
```

`select(columns?, options?)` — columns like `"id, name, profiles(email)"` for joins.

### Insert

```ts
const { error } = await supabase
  .from('countries')
  .insert({ id: 1, name: 'Mordor' })
```

`insert(values, options)` — values is object or array.

### Update

```ts
const { error } = await supabase
  .from('instruments')
  .update({ name: 'piano' })
  .eq('id', 1)
```

`update(values, options)` — MUST chain filter methods to identify rows.

### Upsert

```ts
const { data, error } = await supabase
  .from('users')
  .upsert({ username: 'supabot' }, { onConflict: 'username' })
```

`upsert(values, options)` — `onConflict` is comma-separated unique column names.

### Delete

```ts
const response = await supabase
  .from('countries')
  .delete()
  .eq('id', 1)
```

`delete(options)` — MUST chain filter methods or deletes ALL rows.

### RPC

```ts
const { data } = await supabase
  .schema('schema_b')
  .rpc('function_a', {})
  .overrideTypes<{ id: string; user_id: string }[]>()
```

---

## Filter Methods

**IMPORTANT:** Filters MUST be chained AFTER `.select()` (or after insert/update/delete).
Calling `.eq()` before `.select()` is incorrect.

| Method | Signature | Example |
|---|---|---|
| `eq` | `(column, value)` | `.eq('name', 'Leia')` |
| `neq` | `(column, value)` | `.neq('name', 'Leia')` |
| `gt` | `(column, value)` | `.gt('id', 2)` |
| `gte` | `(column, value)` | `.gte('id', 2)` |
| `lt` | `(column, value)` | `.lt('id', 2)` |
| `lte` | `(column, value)` | `.lte('id', 2)` |
| `like` | `(column, pattern)` | `.like('name', '%Lu%')` |
| `ilike` | `(column, pattern)` | `.ilike('name', '%lu%')` |
| `is` | `(column, value)` | `.is('name', null)` |
| `in` | `(column, values[])` | `.in('name', ['Leia', 'Han'])` |
| `contains` | `(column, value)` | `.contains('tags', ['is:open'])` |
| `containedBy` | `(column, value)` | `.containedBy('days', ['mon', 'tue'])` |
| `rangeGt` | `(column, range)` | `.rangeGt('during', '[2000-01-02 08:00, 09:00)')` |
| `rangeGte` | `(column, range)` | `.rangeGte('during', '[2000-01-02 08:30, 09:30)')` |
| `rangeLt` | `(column, range)` | `.rangeLt('during', '[2000-01-01 15:00, 16:00)')` |
| `rangeLte` | `(column, range)` | `.rangeLte('during', '[2000-01-01 14:00, 16:00)')` |
| `rangeAdjacent` | `(column, range)` | `.rangeAdjacent('during', '[2000-01-01 12:00, 13:00)')` |
| `overlaps` | `(column, value)` | `.overlaps('tags', ['is:closed'])` |
| `textSearch` | `(column, query, options?)` | `.textSearch('content', "'eggs' & 'ham'", { config: "english" })` |
| `match` | `(query: object)` | `.match({ id: 2, name: 'Leia' })` — shorthand for multiple eq |
| `not` | `(column, operator, value)` | `.not('name', 'is', null)` — negate any filter |
| `or` | `(filters, options?)` | `.or('id.eq.2,name.eq.Han')` — OR conditions |
| `filter` | `(column, operator, value)` | `.filter('name', 'in', '("Han","Yoda")')` — raw PostgREST filter |

---

## Modifiers (after filters)

| Method | Signature | Example |
|---|---|---|
| `select` | `(columns?)` | `.select()` after upsert/insert to return data |
| `order` | `(column, options?)` | `.order('id', { ascending: false })` |
| `limit` | `(count, options?)` | `.limit(1)` |
| `range` | `(from, to, options?)` | `.range(0, 1)` — pagination by offset/limit |
| `single` | `()` | `.single()` — returns single object, ERRORS if 0 or 2+ rows |
| `maybeSingle` | `()` | `.maybeSingle()` — returns single object or null, no error |
| `csv` | `()` | `.csv()` — return as CSV string |
| `stripNulls` | `()` | `.stripNulls()` — remove null fields from response |
| `returns` | `()<T>()` | `.returns<Array<MyType>>()` — type override |
| `overrideTypes` | `()<T>()` | `.overrideTypes<{ custom: string }>()` — type merge/replace |
| `explain` | `(options?)` | `.explain()` — get query plan |
| `abortSignal` | `(signal)` | `.abortSignal(ac.signal)` — abort request |

---

## Auth

### Event Types

From `onAuthStateChange(callback)`:

| Event | When |
|---|---|
| `INITIAL_SESSION` | Right after client constructed + session loaded from storage |
| `SIGNED_IN` | User session confirmed or re-established (including tab refocus) |
| `SIGNED_OUT` | User signed out |
| `PASSWORD_RECOVERY` | Password recovery flow triggered |
| `TOKEN_REFRESHED` | Token refresh completed |
| `USER_UPDATED` | User object updated |
| `MFA_CHALLENGE_VERIFIED` | MFA challenge verified |

### Callback Signature

```ts
const { data } = supabase.auth.onAuthStateChange((event, session) => {
  console.log(event, session)
  // event: one of the types above
  // session: Session | null (null on SIGNED_OUT)
})

// Unsubscribe
data.subscription.unsubscribe()
```

### Key Auth Methods

| Method | Description |
|---|---|
| `signUp(credentials)` | Register new user |
| `signInWithPassword(credentials)` | Email/password sign-in |
| `signInWithOAuth(credentials)` | OAuth provider sign-in |
| `signInWithOtp(credentials)` | Passwordless OTP sign-in |
| `signInWithIdToken(credentials)` | OpenID Connect sign-in |
| `signInWithSSO(params)` | SSO/SAML sign-in |
| `signInWithWeb3(credentials)` | Wallet-based sign-in (Ethereum/Solana) |
| `signInAnonymously(credentials?)` | Anonymous sign-in |
| `signInWithPasskey(credentials?)` | Passkey sign-in |
| `signOut(options?)` | Sign out |
| `getSession()` | Get current session |
| `getUser(jwt?)` | Get current user |
| `refreshSession(currentSession?)` | Refresh session |
| `updateUser(attributes, options)` | Update user attributes |
| `setSession(currentSession)` | Set session from tokens |
| `onAuthStateChange(callback)` | Listen for auth state changes |

---

## Realtime (Postgres Changes)

### Channel-based API

```ts
const channel = supabase
  .channel('channel-name')  // any string except 'realtime'
  .on(
    'postgres_changes',
    {
      event: '*',        // 'INSERT' | 'UPDATE' | 'DELETE' | '*'
      schema: 'public',  // required
      table: 'todos',     // optional — filter by table
      filter: 'id=eq.1', // optional — server-side filter
    },
    (payload) => console.log(payload)
  )
  .subscribe()
```

### Event Types

| Event | Payload contains |
|---|---|
| `INSERT` | `new` (full new row) |
| `UPDATE` | `new` (new state), `old` (only if `replica identity full`) |
| `DELETE` | `old` (only primary key, or full row if `replica identity full`) |
| `*` | All of the above |

### Filter Format

Realtime filters use PostgREST syntax as a single string:

| Filter | Format | Example |
|---|---|---|
| Equal | `column=eq.value` | `'id=eq.1'` |
| Not equal | `column=neq.value` | `'body=neq.bye'` |
| Less than | `column=lt.value` | `'age=lt.65'` |
| Less than or equal | `column=lte.value` | `'age=lte.65'` |
| Greater than | `column=gt.value` | `'quantity=gt.10'` |
| Greater than or equal | `column=gte.value` | `'quantity=gte.10'` |
| In list | `column=in.(val1, val2)` | `'name=in.(red, blue, yellow)'` |

**IMPORTANT:** DELETE events are NOT filterable. This is a Postgres limitation.

### Replica Identity

By default, `old` record only contains primary key on UPDATE/DELETE.
To get full previous row:

```sql
ALTER TABLE messages REPLICA IDENTITY FULL;
```

### Multiple subscriptions on same channel

```ts
const channel = supabase
  .channel('db-changes')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, handler1)
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'users' }, handler2)
  .subscribe()
```

### Channel management

| Method | Description |
|---|---|
| `supabase.removeChannel(channel)` | Remove a specific channel |
| `supabase.removeAllChannels()` | Remove all channels |
| `supabase.getChannels()` | Get all active channels |
| `channel.subscribe(callback)` | Subscribe to channel |
| `channel.unsubscribe()` | Unsubscribe |
| `supabase.realtime.setAuth(token)` | Set JWT for realtime auth |

### Broadcast

```ts
const channel = supabase.channel("room1")

channel.on("broadcast", { event: "cursor-pos" }, (payload) => {
  console.log("Cursor position received!", payload);
}).subscribe((status) => {
  if (status === "SUBSCRIBED") {
    channel.send({
      type: "broadcast",
      event: "cursor-pos",
      payload: { x: Math.random(), y: Math.random() },
    });
  }
});
```

### Presence (not documented in fetched content but exists)

Uses `channel.on('presence', ...)` pattern.

---

## Storage

### File Operations

| Method | Signature | Returns |
|---|---|---|
| `upload` | `(path, fileBody, fileOptions?)` | `{ data: { path }, error }` |
| `update` | `(path, fileBody, fileOptions?)` | `{ data: { path }, error }` — replaces existing file |
| `move` | `(fromPath, toPath, options?)` | `{ data, error }` |
| `copy` | `(fromPath, toPath, options?)` | `{ data, error }` |
| `download` | `(path, options?, parameters?)` | `{ data: Blob, error }` |
| `remove` | `(paths: string[])` | `{ data: [{ name }], error }` — takes ARRAY |
| `list` | `(path?, options?, parameters?)` | `{ data: [{ name, id, metadata }], error }` |
| `listV2` | `(options?, parameters?)` | `{ data: { objects, folders, hasNext, nextCursor }, error }` |
| `exists` | `(path)` | `{ data: boolean, error }` |
| `info` | `(path)` | `{ data: { lastModified, size }, error }` |

### URL Operations

| Method | Signature | Returns |
|---|---|---|
| `createSignedUrl` | `(path, expiresIn, options?)` | `{ data: { signedUrl }, error }` |
| `createSignedUrls` | `(paths: string[], expiresIn, options?)` | `{ data: [{ signedUrl }], error }` |
| `createSignedUploadUrl` | `(path, options?)` | `{ data: { path, token }, error }` |
| `uploadToSignedUrl` | `(path, token, fileBody, fileOptions?)` | For resumable uploads |
| `getPublicUrl` | `(path, options?)` | `{ data: { publicUrl } }` — no await needed, sync |

### Bucket Operations

| Method | Signature | Description |
|---|---|---|
| `from(bucket)` | `(id)` | Get bucket reference |
| `listBuckets` | `(options?)` | List all buckets |
| `getBucket` | `(id)` | Get bucket details |
| `createBucket` | `(id, options)` | Create bucket |
| `emptyBucket` | `(id)` | Empty all files in bucket |
| `updateBucket` | `(id, options)` | Update bucket settings |
| `deleteBucket` | `(id)` | Delete bucket |

### Storage `list` options

```ts
supabase.storage.from('avatars').list('folder', {
  limit: 100,
  offset: 0,
  sortBy: { column: 'name', order: 'asc' },
})
```

Files vs folders: `item.id !== null` means it's a file, `null` means folder.

### Storage `upload` options

```ts
supabase.storage.from('avatars').upload('public/avatar1.png', avatarFile, {
  cacheControl: '3600',
  upsert: false,  // set true to overwrite
})
```

### Public URLs

```ts
const { data } = supabase.storage.from('public-bucket').getPublicUrl('folder/avatar1.png')
// data.publicUrl — no auth needed for public buckets
```

---

## Edge Functions

```ts
const { data, error } = await supabase.functions.invoke('hello-world', {
  body: { name: 'Ada' },
})
```

---

## New APIs (2025-2026)

These were found in the latest docs but are newer:

- **Analytics Storage** — time series: `supabase.storage.analytics.listBuckets()`
- **Vector Storage** — vector search: `supabase.storage.vectors.from(bucket).index(name).queryVectors(...)`
- **Passkeys** — `signInWithPasskey`, `registerPasskey`
- **Web3** — `signInWithWeb3({ chain: 'ethereum' | 'solana' })`
- **MFA Challenge Verified** auth event
- **`MFA_CHALLENGE_VERIFIED`** auth event type
- **`toBase64(data)`** — convert download blob to base64