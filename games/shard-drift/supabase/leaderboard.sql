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
--     submit_score(), which validates them, keeps each player's best and
--     picks a random pilot name on the server. Players can then rename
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

-- Records one finished run. Returns the player's pilot name, best score and
-- current place on the board (1 = top).
create or replace function public.submit_score(p_player_id uuid, p_score bigint)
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
begin
  if p_player_id is null or p_score is null or p_score < 0 or p_score > 100000000 then
    raise exception 'invalid score' using errcode = '22023';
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

revoke all on function public.submit_score(uuid, bigint) from public;
grant execute on function public.submit_score(uuid, bigint) to anon, authenticated;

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
