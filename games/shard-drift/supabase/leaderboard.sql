-- Shard Drift: global leaderboard backend.
--
-- Run once in the Supabase SQL editor (safe to run again). It expects the
-- existing table:
--   public.global_leaderboard (
--     player_id    uuid primary key,
--     display_name text,
--     score        int8,
--     updated_at   timestamptz
--   )
--
-- Security model (the page uses the public "publishable" key):
--   * Anyone can read the board: display_name, score and updated_at only.
--   * player_id is never readable. It is a random UUID kept in the player's
--     browser and acts as the secret that identifies their row.
--   * Nobody can insert, update or delete rows directly. Scores go through
--     submit_score(), which needs a ticket from start_run() (see "Run
--     tickets"), validates the score, keeps each player's best and picks a
--     random pilot name on the server. Players can then rename
--     themselves only through set_pilot_name(), which allows letters, digits
--     and single spaces.

alter table public.global_leaderboard enable row level security;

drop policy if exists "Leaderboard is public" on public.global_leaderboard;
create policy "Leaderboard is public"
  on public.global_leaderboard
  for select
  to anon, authenticated
  using (true);

revoke all on table public.global_leaderboard from anon, authenticated;
grant select (display_name, score, updated_at)
  on table public.global_leaderboard to anon, authenticated;

create index if not exists global_leaderboard_score_idx
  on public.global_leaderboard (score desc, updated_at asc);

-- ── Run tickets ───────────────────────────────────────────────────────────
-- A score can only be sent for a run the server saw start. Pressing Play
-- calls start_run(), which records the start time (the server's clock) and
-- returns a run id: the ticket. submit_score() needs an unused ticket of
-- that player and refuses a score higher than a run of that length could
-- earn: run_cap_base + run_cap_per_second × seconds since the start. A
-- ticket is good for one score, within run_ticket_hours of its start.
--
-- This stops a score being made up and posted without playing: a cheater
-- would have to wait out the time a real run takes and stay under the cap.
--
-- The cap's numbers live in run_cap(). Accepted runs stay in
-- leaderboard_runs (score and length), so the cap can be tuned to real play:
--   select score, extract(epoch from submitted_at - started_at)::int as secs,
--          round(score / greatest(extract(epoch from submitted_at - started_at), 1)) as per_sec
--     from public.leaderboard_runs where submitted_at is not null
--    order by per_sec desc limit 20;

create table if not exists public.leaderboard_runs (
  run_id       uuid primary key default gen_random_uuid(),
  player_id    uuid not null,
  started_at   timestamptz not null default now(),
  submitted_at timestamptz,
  score        bigint
);
create index if not exists leaderboard_runs_player_idx
  on public.leaderboard_runs (player_id, started_at desc);
create index if not exists leaderboard_runs_started_idx
  on public.leaderboard_runs (started_at);

-- No policies: nobody reads or writes the tickets directly, only through
-- the functions below.
alter table public.leaderboard_runs enable row level security;
revoke all on table public.leaderboard_runs from anon, authenticated;

-- The most a run of p_seconds can score. Generous on purpose: the best real
-- runs earn a few hundred points a second; the base covers a short, lucky
-- first wave. Tighten from the query above once there's data.
create or replace function public.run_cap(p_seconds double precision)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (25000 + 2000 * greatest(p_seconds, 0))::bigint;  -- run_cap_base, run_cap_per_second
$$;

revoke all on function public.run_cap(double precision) from public, anon, authenticated;

-- Starts a run: returns its ticket. At most 60 tickets per player an hour.
create or replace function public.start_run(p_player_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
begin
  if p_player_id is null then
    raise exception 'invalid player' using errcode = '22023';
  end if;
  if (select count(*) from public.leaderboard_runs r
       where r.player_id = p_player_id and r.started_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many runs' using errcode = '54000';
  end if;

  -- Housekeeping: unused tickets go after a day, finished runs after 90 days.
  delete from public.leaderboard_runs r
   where (r.submitted_at is null and r.started_at < now() - interval '1 day')
      or r.started_at < now() - interval '90 days';

  insert into public.leaderboard_runs (player_id) values (p_player_id)
  returning run_id into v_run;
  return v_run;
end;
$$;

revoke all on function public.start_run(uuid) from public;
grant execute on function public.start_run(uuid) to anon, authenticated;

-- Records one finished run. Returns the player's pilot name, best score and
-- current place on the board (1 = top). Errors: 'invalid score', 'invalid
-- run' (unknown ticket, another player's, or already used), 'run expired'
-- (older than 6 hours) and 'score not plausible' (over the cap).
drop function if exists public.submit_score(uuid, bigint);
create or replace function public.submit_score(p_player_id uuid, p_run_id uuid, p_score bigint)
returns table (pilot text, best bigint, place bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  adjectives text[] := array[
    'Amber', 'Brave', 'Cobalt', 'Copper', 'Crimson', 'Drifting', 'Feral',
    'Frosty', 'Iron', 'Lucky', 'Lunar', 'Nimble', 'Quantum', 'Rogue',
    'Rusty', 'Silent', 'Static', 'Stellar', 'Swift', 'Velvet'];
  nouns text[] := array[
    'Comet', 'Corsair', 'Drifter', 'Falcon', 'Meteor', 'Miner', 'Nebula',
    'Nomad', 'Orbit', 'Pilot', 'Prospector', 'Ranger', 'Raven', 'Rocket',
    'Salvager', 'Scout', 'Shard', 'Spark', 'Voyager', 'Wrangler'];
  new_name text;
  v_started timestamptz;
  v_secs double precision;
begin
  if p_player_id is null or p_run_id is null or p_score is null
     or p_score < 0 or p_score > 100000000 then
    raise exception 'invalid score' using errcode = '22023';
  end if;

  -- The ticket: this player's, not used yet. Locked, so it can't be spent twice.
  select r.started_at into v_started
    from public.leaderboard_runs r
   where r.run_id = p_run_id and r.player_id = p_player_id and r.submitted_at is null
   for update;
  if v_started is null then
    raise exception 'invalid run' using errcode = '22023';
  end if;

  v_secs := extract(epoch from now() - v_started);
  if v_secs > 6 * 3600 then  -- run_ticket_hours
    raise exception 'run expired' using errcode = '22023';
  end if;
  if p_score > public.run_cap(v_secs) then
    raise exception 'score not plausible' using errcode = '22023';
  end if;

  update public.leaderboard_runs r
     set submitted_at = now(), score = p_score
   where r.run_id = p_run_id;

  new_name := adjectives[1 + floor(random() * array_length(adjectives, 1))::int]
    || ' ' || nouns[1 + floor(random() * array_length(nouns, 1))::int]
    || ' ' || (10 + floor(random() * 90))::int;

  insert into public.global_leaderboard as g (player_id, display_name, score, updated_at)
  values (p_player_id, new_name, p_score, now())
  on conflict (player_id) do update
    set score = greatest(g.score, excluded.score),
        updated_at = case when excluded.score > g.score then now() else g.updated_at end;

  return query
    select g.display_name,
           g.score,
           (select count(*) + 1
              from public.global_leaderboard o
             where o.score > g.score
                or (o.score = g.score and o.updated_at < g.updated_at))
      from public.global_leaderboard g
     where g.player_id = p_player_id;
end;
$$;

revoke all on function public.submit_score(uuid, uuid, bigint) from public;
grant execute on function public.submit_score(uuid, uuid, bigint) to anon, authenticated;

-- Let the REST API see the new and changed functions straight away.
notify pgrst, 'reload schema';

-- ── Custom pilot names ────────────────────────────────────────────────────
-- Players may replace their random pilot name on the Run over screen.
--
-- clean_pilot_name() returns the tidied name, or null if it isn't allowed:
--   * NFC-normalised, outer spaces trimmed, runs of spaces collapsed to one;
--   * 1 to 20 characters;
--   * letters of any script (with their combining marks) and digits only;
--     punctuation, symbols, emoji, control and other space characters are
--     refused. The check lists what is refused rather than what is allowed,
--     so it doesn't depend on the database locale's idea of a "letter".
create or replace function public.clean_pilot_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_name is null then
    return null;
  end if;
  v := normalize(p_name, NFC);
  v := regexp_replace(btrim(v, ' '), ' {2,}', ' ', 'g');
  if char_length(v) < 1 or char_length(v) > 20 then
    return null;
  end if;
  if v ~ '[\u0001-\u001F\u007F-\u00A0\u0021-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u007E\u00A1-\u00BF\u00D7\u00F7\u037E\u0387\u055A-\u055F\u0589-\u058A\u05BE\u05C0\u05C3\u05C6\u05F3-\u05F4\u060C-\u060D\u061B\u061F\u066A-\u066D\u06D4\u0964-\u0965\u0970\u0E4F\u0E5A-\u0E5B\u2000-\u200B\u200E-\u206F\u20A0-\u2BFF\u2E00-\u2E7F\u3000-\u3004\u3008-\u3020\u3030\u303D\u30FB\uE000-\uF8FF\uFE00-\uFE6F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65\uFFF0-\uFFFF\U0001F000-\U0001FAFF\U000E0000-\U000E007F]' then
    return null;
  end if;
  return v;
end;
$$;

revoke all on function public.clean_pilot_name(text) from public, anon, authenticated;

-- Renames the player's row. Errors: 'invalid name', 'name taken' (names are
-- unique on the board, ignoring case) and 'unknown player' (no run recorded
-- yet for this id).
create or replace function public.set_pilot_name(p_player_id uuid, p_name text)
returns table (pilot text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := public.clean_pilot_name(p_name);
begin
  if p_player_id is null or v_name is null then
    raise exception 'invalid name' using errcode = '22023';
  end if;
  if not exists (select 1 from public.global_leaderboard g where g.player_id = p_player_id) then
    raise exception 'unknown player' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.global_leaderboard g
              where g.player_id <> p_player_id and lower(g.display_name) = lower(v_name)) then
    raise exception 'name taken' using errcode = '23505';
  end if;
  update public.global_leaderboard g set display_name = v_name where g.player_id = p_player_id;
  return query select v_name;
end;
$$;

revoke all on function public.set_pilot_name(uuid, text) from public;
grant execute on function public.set_pilot_name(uuid, text) to anon, authenticated;

-- Self-test: stops with an error if the name rules don't behave as expected
-- on this database.
do $$
declare
  ok text[] := array['José Müller', 'Иван Петров', '李小龍', 'محمد علي', 'नमस्ते', 'สมชาย', 'Ace 42', 'Zoë'];
  bad text[] := array['Bad!', 'a.b', '<b>x</b>', 'Rocket 🚀', 'tab' || chr(9) || 'name', 'semi;colon', 'x__y', 'Ünder€', '',
                      repeat('a', 21)];
  n text;
begin
  foreach n in array ok loop
    if public.clean_pilot_name(n) is distinct from n then
      raise exception 'pilot name self-test: "%" should be allowed', n;
    end if;
  end loop;
  if public.clean_pilot_name('  Two   Spaces  ') is distinct from 'Two Spaces' then
    raise exception 'pilot name self-test: spaces are not tidied';
  end if;
  foreach n in array bad loop
    if public.clean_pilot_name(n) is not null then
      raise exception 'pilot name self-test: "%" should be refused', n;
    end if;
  end loop;
end;
$$;
