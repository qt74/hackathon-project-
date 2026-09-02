# Turning on accounts

Accounts are **optional** and ship **switched off**. With the two values below
left empty, the app behaves exactly as it does today: no sign-in button, no
network calls, everything in the browser. Filling them in turns the feature on.

It takes about ten minutes.

## 1. Create the project

1. Go to <https://supabase.com>, sign up, and create a new project.
2. Choose a region close to your users (Frankfurt or Mumbai are the closest to
   the Gulf) and set a database password. Keep that password somewhere safe —
   it is not the same as the keys below and the app never uses it.
3. Wait for the project to finish provisioning.

## 2. Create the table the app writes to

Open **SQL Editor** in the Supabase dashboard, paste this, and run it.

```sql
-- One row per person. `data` holds their assessment answers, plan progress
-- and CV — nothing else is written here.
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Each person may read and write their own row, and no other.
create policy "read own profile"   on public.profiles
  for select using (auth.uid() = id);
create policy "insert own profile" on public.profiles
  for insert with check (auth.uid() = id);
create policy "update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);
```

Row-level security is what actually protects the data. Without those policies
the anon key below would let anyone read every row, so do not skip this step.

## 3. Allow your site to talk to the project

In **Authentication → URL Configuration**, add your site to the redirect
allow-list:

- `https://hackation.netlify.app`
- `https://deploy-preview-*--hackation.netlify.app` (for pull-request previews)

While testing you may also want **Authentication → Providers → Email** with
"Confirm email" turned off, so a new account signs in immediately instead of
waiting for a confirmation mail. Turn it back on before real users arrive.

## 4. Paste the two values

In **Project Settings → API**, copy:

- **Project URL** — looks like `https://abcdefgh.supabase.co`
- **anon / publishable key** — a long string beginning `eyJ…`

Put them at the top of `src/app.html`:

```js
var CONFIG = {
  supabaseUrl: "https://abcdefgh.supabase.co",
  supabaseAnonKey: "eyJhbGciOi…"
};
```

Then run `./build.sh`, commit, and push. Netlify rebuilds and the sign-in
button appears.

## Is it safe to commit the anon key?

Yes. It is a public client key — it is designed to be visible in the browser
and identifies the project, not a person. What keeps one person out of another
person's row is the row-level security in step 2. Never commit the **service
role** key; that one bypasses those policies entirely.

## What the app stores

Only three things, and only for someone who has signed in:

| Stored | Why |
|---|---|
| Assessment answers | So results follow them to another device |
| Learning-plan progress | So ticked-off tasks are not lost |
| CV content | So they can finish a CV on a laptop they started on a phone |

No analytics, no behavioural tracking, no third parties. Signing out leaves the
work on the device. The privacy page in the app describes this in both
languages — if you change what is stored, change that page too.

## Turning it back off

Empty the two values in `CONFIG`, rebuild and push. The sign-in button
disappears and the app makes no network calls. Existing rows stay in Supabase
until you delete them there.
