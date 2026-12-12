-- Group photo stickers (2026-12-12): a photo sent to a group keeps the
-- sticker picked for its place in 스티커 선택 (its place kind — a base kind
-- like 'cafe' or a picked one like 'pick-palace-gate'), and its ping is drawn
-- as that sticker on everyone's group map. Older photos have none (a pin).

alter table public.group_photos
  add column kind text check (kind is null or kind ~ '^[a-z0-9_-]{1,60}$');

-- send_group_photo: as before, with the place's sticker. The old six-argument
-- one stays for apps that don't send it yet.
create function public.send_group_photo(gids uuid[], on_day date, at_time timestamptz, ping_center jsonb, place_name text, photo_path text, place_kind text)
returns integer
language plpgsql security definer set search_path = pg_catalog as $$
declare sent integer;
begin
  if auth.uid() is null or gids is null or cardinality(gids) > 30 then return 0; end if;
  if split_part(photo_path, '/', 1) <> auth.uid()::text then return 0; end if;
  insert into public.group_photos (group_id, user_id, day, at, center, name, path, kind)
    select distinct g, auth.uid(), on_day, at_time, ping_center, left(btrim(place_name), 80), photo_path,
           case when place_kind ~ '^[a-z0-9_-]{1,60}$' then place_kind end
      from unnest(gids) g where public.is_group_member(g);
  get diagnostics sent = row_count;
  return sent;
end
$$;

revoke execute on function public.send_group_photo(uuid[], date, timestamptz, jsonb, text, text, text) from public, anon;
grant execute on function public.send_group_photo(uuid[], date, timestamptz, jsonb, text, text, text) to authenticated;

-- my_groups: as before (20261116000000), each photo ping with its sticker.
create or replace function public.my_groups(on_day date) returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'name', g.name, 'cover', g.cover, 'cover_path', g.cover_path, 'cover_swatch', g.cover_swatch, 'invite_slug', g.invite_slug,
    'mine', g.owner_id = auth.uid(), 'created_at', g.created_at,
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'slot', m.slot, 'color', m.color, 'nickname', p.nickname,
        'own_profile', m.own_profile,
        'alias', case when m.own_profile then m.alias end,
        'avatar_path', case when m.own_profile and m.photo_path is not null then m.photo_path else p.avatar_path end,
        'group_alias', case when m.user_id = auth.uid() then m.alias end,
        'group_photo', case when m.user_id = auth.uid() then m.photo_path end,
        'looks', (select l.looks from public.group_ping_looks l where l.group_id = g.id and l.user_id = m.user_id),
        'pings', (select coalesce(jsonb_agg(jsonb_build_object('at', f.at, 'center', f.center, 'name', f.name, 'photo', f.path, 'kind', f.kind) order by f.at), '[]'::jsonb)
                      from public.group_photos f where f.group_id = g.id and f.user_id = m.user_id and f.day = on_day)
      ) order by m.slot), '[]'::jsonb)
      from public.group_members m left join public.profiles p on p.id = m.user_id where m.group_id = g.id)
  ) order by g.created_at), '[]'::jsonb)
  from public.groups g where public.is_group_member(g.id)
$$;

notify pgrst, 'reload schema';
