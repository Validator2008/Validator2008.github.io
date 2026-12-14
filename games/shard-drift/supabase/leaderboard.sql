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
--     picks the random pilot name on the server (so no player-chosen text
--     ever reaches the board).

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
