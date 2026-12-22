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
-- earn: run_cap_base + run_cap_per_second × seconds since the start. It
-- also checks the score against what it's made of (see "Consistency
-- checks"). A ticket is good for one score, within run_ticket_hours of its
-- start.
--
-- This stops a score being made up and posted without playing: a cheater
-- would have to wait out the time a real run takes and stay under the cap.
--
-- The cap's numbers live in run_cap(). Accepted runs stay in
-- leaderboard_runs (score and length), so the cap can be tuned to real play:
--   select score, extract(epoch from submitted_at - started_at)::int as secs,
--          round(score / greatest(extract(epoch from submitted_at - started_at), 1)) as per_sec
--     from public.leaderboard_runs where submitted_at is not null and refused is null
--    order by per_sec desc limit 20;
-- And the refused ones (cheating attempts, or a check that's too strict):
--   select started_at, score, refused, stats from public.leaderboard_runs
--    where refused is not null order by started_at desc limit 50;

create table if not exists public.leaderboard_runs (
  run_id       uuid primary key default gen_random_uuid(),
  player_id    uuid not null,
  started_at   timestamptz not null default now(),
  submitted_at timestamptz,
  score        bigint
);
-- Added with the consistency checks: what the score was made of, and why a
-- run was refused (null for an accepted run).
alter table public.leaderboard_runs add column if not exists stats jsonb;
alter table public.leaderboard_runs add column if not exists refused text;
create index if not exists leaderboard_runs_player_idx
  on public.leaderboard_runs (player_id, started_at desc);
create index if not exists leaderboard_runs_started_idx
  on public.leaderboard_runs (started_at);

-- No policies: nobody reads or writes the tickets directly, only through
-- the functions below.
alter table public.leaderboard_runs enable row level security;
revoke all on table public.leaderboard_runs from anon, authenticated;

-- The most a run of p_seconds can score. Generous on purpose: an aim-bot
-- that can't die makes about 900 points a second in the game's own
-- simulation, and real players less; the base covers a short, lucky first
-- wave. Tighten from the query above once there's data.
create or replace function public.run_cap(p_seconds double precision)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (25000 + 2000 * greatest(p_seconds, 0))::bigint;  -- run_cap_base, run_cap_per_second
$$;

revoke all on function public.run_cap(double precision) from public, anon, authenticated;

-- ── Consistency checks ────────────────────────────────────────────────────
-- With its score, the game sends what the score is made of (run.stats in
-- sim.js), as JSON:
--   { "wave": 7, "large": 20, "medium": 40, "small": 79,
--     "diamond_large": 4, "diamond_medium": 8, "diamond_small": 15,
--     "aliens": 3, "buoys": 2, "pickups": 3, "bonuses": 0 }
-- wave: the wave reached; large…small: scored rock destructions by size,
-- diamonds counted apart; aliens: shot down; buoys: collected (2,000 each);
-- pickups: shields and halos collected (1,000 each); bonuses: repair
-- bonuses (2,000 each).
--
-- run_consistent() returns null when the score and its parts agree with the
-- game's rules, or the name of the first check that fails:
--   'stats'    missing, not whole numbers, or negative;
--   'points'   the score minus the flat awards (aliens, buoys, pickups,
--              bonuses) must lie between the rocks' base points (every kill
--              at ×1) and three times that (every kill at the ×3 streak).
--              Base points: large 30, medium 75, small 150; diamonds 45,
--              113 and 225;
--   'rocks'    no more rocks than the waves reached could hold: waves have
--              4, 5, … up to 9 large rocks, each splitting into 2 medium
--              and 4 small;
--   'pickups'  at most one shield or halo per large rock;
--   'waves'    at least 2 seconds per wave cleared (the pause between waves);
--   'aliens'   aliens fly from wave 2, at least 6 seconds apart, so at most
--              seconds / 6 + 1 of them, and no more buoys than that;
--   'bonuses'  repair bonuses need a full meter at 5 lives: at least 312
--              repair units each, and kills give at most 9 units a rock
--              (13.5 for a diamond) and 25 an alien.
-- Keep this in step with the game's tuning (sim.js TUNING: rocks.sizes,
-- materials.diamond, waves, alien, pickupPoints, repair, streak).
create or replace function public.run_consistent(p_score bigint, p_stats jsonb, p_seconds double precision)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  w bigint; l bigint; m bigint; s bigint; dl bigint; dm bigint; ds bigint;
  a bigint; b bigint; p bigint; r bigint;
  base bigint; rock bigint; big bigint;
begin
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    return 'stats';
  end if;
  foreach k in array array['wave', 'large', 'medium', 'small', 'diamond_large', 'diamond_medium',
                           'diamond_small', 'aliens', 'buoys', 'pickups', 'bonuses'] loop
    if jsonb_typeof(p_stats -> k) is distinct from 'number' then
      return 'stats';
    end if;
    if (p_stats ->> k) !~ '^[0-9]{1,9}$' then  -- whole, not negative, sane size
      return 'stats';
    end if;
  end loop;
  w := (p_stats ->> 'wave')::bigint;
  l := (p_stats ->> 'large')::bigint;   m := (p_stats ->> 'medium')::bigint;   s := (p_stats ->> 'small')::bigint;
  dl := (p_stats ->> 'diamond_large')::bigint; dm := (p_stats ->> 'diamond_medium')::bigint; ds := (p_stats ->> 'diamond_small')::bigint;
  a := (p_stats ->> 'aliens')::bigint;  b := (p_stats ->> 'buoys')::bigint;
  p := (p_stats ->> 'pickups')::bigint; r := (p_stats ->> 'bonuses')::bigint;
  if w < 1 then
    return 'stats';
  end if;

  rock := p_score - (1000 * a + 2000 * b + 1000 * p + 2000 * r);
  base := 30 * l + 75 * m + 150 * s + 45 * dl + 113 * dm + 225 * ds;
  if rock < base or rock > 3 * base then
    return 'points';
  end if;

  -- Large rocks in waves 1..w: 4, 5, 6, 7, 8, then 9 a wave.
  big := case when w <= 6 then 3 * w + w * (w + 1) / 2 else 39 + 9 * (w - 6) end;
  if l + dl > big or m + dm > 2 * big or s + ds > 4 * big then
    return 'rocks';
  end if;
  if p > big then
    return 'pickups';
  end if;
  if p_seconds < 2 * (w - 1) then
    return 'waves';
  end if;
  if a > (case when w >= 2 then floor(p_seconds / 6) + 1 else 0 end)
     or b > (case when w >= 2 then floor(p_seconds / 6) + 1 else 0 end) then
    return 'aliens';
  end if;
  if r * 312 > 3 * (3 * l + 2 * m + s) + 4.5 * (3 * dl + 2 * dm + ds) + 25 * a then
    return 'bonuses';
  end if;
  return null;
end;
$$;

revoke all on function public.run_consistent(bigint, jsonb, double precision) from public, anon, authenticated;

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

-- Records one finished run, with what its score is made of (p_stats, see
-- run_consistent). Returns the player's pilot name, best score and current
-- place on the board (1 = top).
-- Errors: 'invalid score', 'invalid run' (unknown ticket, another player's,
-- or already used) and 'run expired' (older than 6 hours).
-- A run that is over the cap or fails a consistency check returns no row:
-- its ticket is spent and the reason kept in leaderboard_runs.refused
-- ('cap', or the name of the failed check), so it can be reviewed and the
-- same ticket can't be used to probe the limits.
drop function if exists public.submit_score(uuid, bigint);
drop function if exists public.submit_score(uuid, uuid, bigint);
create or replace function public.submit_score(p_player_id uuid, p_run_id uuid, p_score bigint, p_stats jsonb)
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
  v_refused text;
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
  v_refused := case when p_score > public.run_cap(v_secs) then 'cap'
                    else public.run_consistent(p_score, p_stats, v_secs) end;

  update public.leaderboard_runs r
     set submitted_at = now(), score = p_score, stats = p_stats, refused = v_refused
   where r.run_id = p_run_id;
  if v_refused is not null then
    return;  -- refused: no row
  end if;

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

revoke all on function public.submit_score(uuid, uuid, bigint, jsonb) from public;
grant execute on function public.submit_score(uuid, uuid, bigint, jsonb) to anon, authenticated;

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
