-- Shardfall: leaderboard backend, separate from Shard Drift's.
--
-- Run once in the Supabase SQL editor of the same project as Shard Drift
-- (safe to run again). It needs Shard Drift's script to have run first: it
-- reuses public.clean_pilot_name(), the shared pilot-name rule. Everything
-- else is Shardfall's own: its board, run tickets and functions, all named
-- shardfall_*, so neither game can read or write the other's scores.
--
-- Security model (the page uses the public "publishable" key), as for
-- Shard Drift:
--   * Anyone can read the board: display_name, score and updated_at only.
--   * player_id is never readable. It is a random UUID kept in the player's
--     browser (its own one for Shardfall) and acts as the secret that
--     identifies their row.
--   * Nobody can insert, update or delete rows directly. Scores go through
--     shardfall_submit_score(), which needs a ticket from
--     shardfall_start_run(), checks the score against the run's length and
--     what it's made of, keeps each player's best and picks a random pilot
--     name. Players rename themselves only through
--     shardfall_set_pilot_name().

do $$
begin
  if to_regprocedure('public.clean_pilot_name(text)') is null then
    raise exception 'Run Shard Drift''s supabase/leaderboard.sql first: it creates public.clean_pilot_name()';
  end if;
end;
$$;

-- ── The board ─────────────────────────────────────────────────────────────
create table if not exists public.shardfall_leaderboard (
  player_id    uuid primary key,
  display_name text not null,
  score        bigint not null default 0,
  updated_at   timestamptz not null default now()
);

alter table public.shardfall_leaderboard enable row level security;

drop policy if exists "Shardfall leaderboard is public" on public.shardfall_leaderboard;
create policy "Shardfall leaderboard is public"
  on public.shardfall_leaderboard
  for select
  to anon, authenticated
  using (true);

revoke all on table public.shardfall_leaderboard from anon, authenticated;
grant select (display_name, score, updated_at)
  on table public.shardfall_leaderboard to anon, authenticated;

create index if not exists shardfall_leaderboard_score_idx
  on public.shardfall_leaderboard (score desc, updated_at asc);
create unique index if not exists shardfall_leaderboard_name_idx
  on public.shardfall_leaderboard (lower(display_name));

-- ── Run tickets ───────────────────────────────────────────────────────────
-- Launch calls shardfall_start_run(), which records the start time (the
-- server's clock) and returns the run's ticket. shardfall_submit_score()
-- needs an unused ticket of that player and refuses a score higher than a
-- run of that length could earn (shardfall_run_cap) or one that doesn't
-- add up (shardfall_run_consistent). A ticket is good for one score, within
-- 6 hours of its start.
--
-- Tune the cap to real play:
--   select score, extract(epoch from submitted_at - started_at)::int as secs,
--          round(score / greatest(extract(epoch from submitted_at - started_at), 1)) as per_sec
--     from public.shardfall_runs where submitted_at is not null and refused is null
--    order by per_sec desc limit 20;
-- And review the refused ones (cheating attempts, or a check that's too strict):
--   select started_at, score, refused, stats from public.shardfall_runs
--    where refused is not null order by started_at desc limit 50;

create table if not exists public.shardfall_runs (
  run_id       uuid primary key default gen_random_uuid(),
  player_id    uuid not null,
  started_at   timestamptz not null default now(),
  submitted_at timestamptz,
  score        bigint,
  stats        jsonb,
  refused      text
);
create index if not exists shardfall_runs_player_idx
  on public.shardfall_runs (player_id, started_at desc);
create index if not exists shardfall_runs_started_idx
  on public.shardfall_runs (started_at);

-- No policies: nobody reads or writes the tickets directly.
alter table public.shardfall_runs enable row level security;
revoke all on table public.shardfall_runs from anon, authenticated;

-- The most a run of p_seconds can score. Generous on purpose: an aim-bot
-- that can't die, forced into sector 3 and using its power whenever it's
-- charged, makes about 1,200 points a second; real players make less. The
-- base covers a short, lucky start.
create or replace function public.shardfall_run_cap(p_seconds double precision)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (25000 + 3000 * greatest(p_seconds, 0))::bigint;
$$;

revoke all on function public.shardfall_run_cap(double precision) from public, anon, authenticated;

-- ── Consistency checks ────────────────────────────────────────────────────
-- With its score, the game sends what the score is made of (run.stats in
-- game.js, see runStats() in leaderboard.js):
--   { "sector": 4, "cleared": 3, "large": 40, "medium": 70, "small": 120,
--     "diamond_large": 3, "diamond_medium": 6, "diamond_small": 11,
--     "hunters": 2, "scavengers": 1, "saboteurs": 1, "mines": 4, "buoys": 2 }
-- sector: the sector reached; cleared: sectors cleared (bonus 500 × the
-- sector's number each); large…small: rocks destroyed by size, diamonds
-- counted apart; hunters…saboteurs: aliens shot down; mines: mines
-- destroyed for 50 points each; buoys: buoys shot for 25 points each.
--
-- shardfall_run_consistent() returns null when the score and its parts
-- agree with the game's rules, or the name of the first check that fails:
--   'stats'    missing, not whole numbers, negative, or sector and cleared
--              that don't fit (cleared is sector − 1, or sector while the
--              next one is being announced);
--   'points'   the score minus the flat awards (sector bonuses, mines,
--              buoys) must lie between the kills' base points (every kill
--              at ×1) and three times that (the ×3 streak). Base points:
--              rocks 30, 75, 150; diamonds 45, 112.5, 225 (rounded per
--              kill); Hunter 500, Scavenger 400, Saboteur 600;
--   'sectors'  each cleared sector takes at least 40 seconds;
--   'rocks'    no more rocks than could have fallen: a new rock or group
--              at most every 0.49 s (the shortest gap, 0.7 s × 0.7), each
--              large one splitting into 2 medium and 4 small;
--   'aliens'   aliens come from sector 2, one at a time, at least 7 s
--              apart (Saboteurs from sector 3);
--   'mines'    five mines per Saboteur pass at most;
--   'buoys'    a buoy at most every 10 s, plus one dropped per Scavenger.
-- Keep this in step with game.js (TUNE: rocks, sector, streak, buoy,
-- aliens, saboteur).
create or replace function public.shardfall_run_consistent(p_score bigint, p_stats jsonb, p_seconds double precision)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
  sec bigint; cl bigint;
  l bigint; m bigint; s bigint; dl bigint; dm bigint; ds bigint;
  h bigint; sc bigint; sa bigint; mi bigint; b bigint;
  lo numeric; hi numeric; kill numeric; spawns bigint; passes bigint;
begin
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then
    return 'stats';
  end if;
  foreach k in array array['sector', 'cleared', 'large', 'medium', 'small', 'diamond_large', 'diamond_medium',
                           'diamond_small', 'hunters', 'scavengers', 'saboteurs', 'mines', 'buoys'] loop
    if jsonb_typeof(p_stats -> k) is distinct from 'number' then
      return 'stats';
    end if;
    if (p_stats ->> k) !~ '^[0-9]{1,9}$' then  -- whole, not negative, sane size
      return 'stats';
    end if;
  end loop;
  sec := (p_stats ->> 'sector')::bigint;   cl := (p_stats ->> 'cleared')::bigint;
  l := (p_stats ->> 'large')::bigint;      m := (p_stats ->> 'medium')::bigint;     s := (p_stats ->> 'small')::bigint;
  dl := (p_stats ->> 'diamond_large')::bigint; dm := (p_stats ->> 'diamond_medium')::bigint; ds := (p_stats ->> 'diamond_small')::bigint;
  h := (p_stats ->> 'hunters')::bigint;    sc := (p_stats ->> 'scavengers')::bigint; sa := (p_stats ->> 'saboteurs')::bigint;
  mi := (p_stats ->> 'mines')::bigint;     b := (p_stats ->> 'buoys')::bigint;
  if sec < 1 or cl < sec - 1 or cl > sec then
    return 'stats';
  end if;

  kill := p_score - (250 * cl * (cl + 1) + 50 * mi + 25 * b);
  lo := 30 * l + 75 * m + 150 * s + 45 * dl + 112 * dm + 225 * ds + 500 * h + 400 * sc + 600 * sa;
  hi := 3 * (30 * l + 75 * m + 150 * s + 45 * dl + 113 * dm + 225 * ds + 500 * h + 400 * sc + 600 * sa);
  if kill < lo or kill > hi then
    return 'points';
  end if;

  if p_seconds < 40 * cl then
    return 'sectors';
  end if;

  spawns := floor(p_seconds / 0.49) + 1;
  if l + dl > spawns or m + dm > 2 * spawns or s + ds > 4 * spawns then
    return 'rocks';
  end if;

  passes := case when sec >= 2 then floor(p_seconds / 7) + 1 else 0 end;
  if h + sc + sa > passes or (sec < 3 and sa > 0) then
    return 'aliens';
  end if;
  if mi > 5 * passes or (sec < 3 and mi > 0) then
    return 'mines';
  end if;
  if b > floor(p_seconds / 10) + 1 + sc then
    return 'buoys';
  end if;
  return null;
end;
$$;

revoke all on function public.shardfall_run_consistent(bigint, jsonb, double precision) from public, anon, authenticated;

-- Starts a run: returns its ticket. At most 60 tickets per player an hour.
create or replace function public.shardfall_start_run(p_player_id uuid)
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
  if (select count(*) from public.shardfall_runs r
       where r.player_id = p_player_id and r.started_at > now() - interval '1 hour') >= 60 then
    raise exception 'too many runs' using errcode = '54000';
  end if;

  -- Housekeeping: unused tickets go after a day, finished runs after 90 days.
  delete from public.shardfall_runs r
   where (r.submitted_at is null and r.started_at < now() - interval '1 day')
      or r.started_at < now() - interval '90 days';

  insert into public.shardfall_runs (player_id) values (p_player_id)
  returning run_id into v_run;
  return v_run;
end;
$$;

revoke all on function public.shardfall_start_run(uuid) from public;
grant execute on function public.shardfall_start_run(uuid) to anon, authenticated;

-- Records one finished run with what its score is made of. Returns the
-- player's pilot name, best score and place on the Shardfall board.
-- Errors: 'invalid score', 'invalid run' (unknown ticket, another player's,
-- or already used) and 'run expired' (older than 6 hours). A run over the
-- cap or failing a check returns no row: its ticket is spent and the
-- reason kept in shardfall_runs.refused.
create or replace function public.shardfall_submit_score(p_player_id uuid, p_run_id uuid, p_score bigint, p_stats jsonb)
returns table (pilot text, best bigint, place bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  adjectives text[] := array[
    'Amber', 'Brave', 'Cobalt', 'Copper', 'Crimson', 'Falling', 'Feral',
    'Frosty', 'Iron', 'Lucky', 'Lunar', 'Nimble', 'Quantum', 'Rising',
    'Rusty', 'Silent', 'Static', 'Stellar', 'Swift', 'Velvet'];
  nouns text[] := array[
    'Comet', 'Corsair', 'Climber', 'Falcon', 'Meteor', 'Miner', 'Nebula',
    'Nomad', 'Orbit', 'Pilot', 'Prospector', 'Ranger', 'Raven', 'Rocket',
    'Salvager', 'Scout', 'Shard', 'Spark', 'Voyager', 'Wrangler'];
  new_name text;
  tries int := 0;
  v_started timestamptz;
  v_secs double precision;
  v_refused text;
begin
  if p_player_id is null or p_run_id is null or p_score is null
     or p_score < 0 or p_score > 100000000 then
    raise exception 'invalid score' using errcode = '22023';
  end if;

  select r.started_at into v_started
    from public.shardfall_runs r
   where r.run_id = p_run_id and r.player_id = p_player_id and r.submitted_at is null
   for update;
  if v_started is null then
    raise exception 'invalid run' using errcode = '22023';
  end if;

  v_secs := extract(epoch from now() - v_started);
  if v_secs > 6 * 3600 then
    raise exception 'run expired' using errcode = '22023';
  end if;
  v_refused := case when p_score > public.shardfall_run_cap(v_secs) then 'cap'
                    else public.shardfall_run_consistent(p_score, p_stats, v_secs) end;

  update public.shardfall_runs r
     set submitted_at = now(), score = p_score, stats = p_stats, refused = v_refused
   where r.run_id = p_run_id;
  if v_refused is not null then
    return;  -- refused: no row
  end if;

  if not exists (select 1 from public.shardfall_leaderboard g where g.player_id = p_player_id) then
    -- A new pilot: a random name not already on this board.
    loop
      new_name := adjectives[1 + floor(random() * array_length(adjectives, 1))::int]
        || ' ' || nouns[1 + floor(random() * array_length(nouns, 1))::int]
        || ' ' || (10 + floor(random() * 90))::int;
      tries := tries + 1;
      exit when tries > 20 or not exists (
        select 1 from public.shardfall_leaderboard g where lower(g.display_name) = lower(new_name));
    end loop;
    if tries > 20 then
      new_name := new_name || ' ' || substr(md5(p_player_id::text), 1, 4);
    end if;
  end if;

  insert into public.shardfall_leaderboard as g (player_id, display_name, score, updated_at)
  values (p_player_id, coalesce(new_name, 'Pilot'), p_score, now())
  on conflict (player_id) do update
    set score = greatest(g.score, excluded.score),
        updated_at = case when excluded.score > g.score then now() else g.updated_at end;

  return query
    select g.display_name,
           g.score,
           (select count(*) + 1
              from public.shardfall_leaderboard o
             where o.score > g.score
                or (o.score = g.score and o.updated_at < g.updated_at))
      from public.shardfall_leaderboard g
     where g.player_id = p_player_id;
end;
$$;

revoke all on function public.shardfall_submit_score(uuid, uuid, bigint, jsonb) from public;
grant execute on function public.shardfall_submit_score(uuid, uuid, bigint, jsonb) to anon, authenticated;

-- ── Custom pilot names ────────────────────────────────────────────────────
-- Same rule as Shard Drift (public.clean_pilot_name): letters of any script
-- and digits, single spaces, 1–20 characters. Names are unique on this
-- board, ignoring case; a Shard Drift pilot may use the same name here.
-- Errors: 'invalid name', 'name taken' and 'unknown player' (no accepted
-- run yet for this id).
create or replace function public.shardfall_set_pilot_name(p_player_id uuid, p_name text)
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
  if not exists (select 1 from public.shardfall_leaderboard g where g.player_id = p_player_id) then
    raise exception 'unknown player' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.shardfall_leaderboard g
              where g.player_id <> p_player_id and lower(g.display_name) = lower(v_name)) then
    raise exception 'name taken' using errcode = '23505';
  end if;
  update public.shardfall_leaderboard g set display_name = v_name where g.player_id = p_player_id;
  return query select v_name;
end;
$$;

revoke all on function public.shardfall_set_pilot_name(uuid, text) from public;
grant execute on function public.shardfall_set_pilot_name(uuid, text) to anon, authenticated;

-- Self-test: stops with an error if the checks don't behave as expected.
do $$
declare
  good jsonb := '{"sector": 2, "cleared": 1, "large": 20, "medium": 30, "small": 40, "diamond_large": 1,
                  "diamond_medium": 2, "diamond_small": 2, "hunters": 1, "scavengers": 0, "saboteurs": 0,
                  "mines": 0, "buoys": 1}';
  -- kills at ×1: 600 + 2250 + 6000 + 45 + 225 + 450 + 500 = 10070; flat: 500 bonus + 25 buoy
begin
  if public.shardfall_run_consistent(10595, good, 70) is not null then
    raise exception 'shardfall self-test: a fair run is refused (%)', public.shardfall_run_consistent(10595, good, 70);
  end if;
  if public.shardfall_run_consistent(10595 * 4, good, 70) is distinct from 'points' then
    raise exception 'shardfall self-test: an inflated score passes';
  end if;
  if public.shardfall_run_consistent(10595, good, 30) is distinct from 'sectors' then
    raise exception 'shardfall self-test: a sector cleared too fast passes';
  end if;
  if public.shardfall_run_consistent(10595, good || '{"saboteurs": 1}', 70) is distinct from 'points' then
    raise exception 'shardfall self-test: points that don''t add up pass';
  end if;
  if public.shardfall_run_consistent(10595, good - 'buoys', 70) is distinct from 'stats' then
    raise exception 'shardfall self-test: missing stats pass';
  end if;
end;
$$;

-- Let the REST API see the new functions straight away.
notify pgrst, 'reload schema';
