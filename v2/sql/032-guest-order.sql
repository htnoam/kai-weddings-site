-- 28/12/2026: guest numbers always in order (1, 2, 3 … no gaps), and a guest who joins later sits under their family.
--   The number IS the place in the list (like a row in Excel). Moving or inserting renumbers the event with kai_renumber
--   (guest_log, changes and rsvp_map follow; the trash goes last). Clients see the new event version and reload.
--   * New guests from the RSVP form, the guest area, the RSVP site and the Grand form go right under the last guest on the
--     same phone (kai_new_guest notes them; kai_place_new places them before the action returns).
--   * Noam's "Add guest" with a phone already on the list goes under that family; "Add guest below" goes under the chosen row.
--   * 'move' {nos, after} (Noam): puts the guests right under guest `after` (0 = top).
--   * Delete closes the gap; Undo puts the guests back where they were ('restore' with after).
--   * 'update' / 'delete' / 'restore' may send `was` (the names the screen showed) – if the number now belongs to someone
--     else (the list was renumbered a moment ago), nothing is changed and the screen reloads.
--   * "Possible duplicate of #N" notes now name the guest instead (numbers move).

-- Renumber the event so the non-deleted guests follow `ord` (then the trash). Does nothing when that is already the order.
create or replace function public.kai_order_apply(ev uuid, ord int[]) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare same boolean;
begin
  select coalesce(bool_and(x."no" = x.rn), true) into same from (
    select g."no", row_number() over (order by coalesce(array_position(ord, g."no"), 1000000), g.deleted, g."no") rn
    from public.guests g where g.event_id = ev) x;
  if same then return null; end if;
  return public.kai_renumber(ev, ord);
end $$;

-- The current order of the event's guests (not deleted), leaving out `excl`.
create or replace function public.kai_order_list(ev uuid, excl int[]) returns int[]
language sql stable set search_path to 'public' as $$
  select coalesce(array_agg(g."no" order by g."no"), '{}') from public.guests g
  where g.event_id = ev and not g.deleted and not (g."no" = any (coalesce(excl, '{}')));
$$;

-- `ord` with `n` put right after `after_no` (0 = first; not found = last).
create or replace function public.kai_ord_insert(ord int[], n int, after_no int) returns int[]
language plpgsql immutable as $$
declare p int;
begin
  if after_no = 0 then return array[n] || ord; end if;
  p := array_position(ord, after_no);
  if p is null then return ord || n; end if;
  return ord[1:p] || n || ord[p + 1:];
end $$;

-- Put guests right under the last guest with the same phone (else at the end). For guests who joined or came back.
create or replace function public.kai_place_family(ev uuid, nos int[]) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare ord int[]; n int; ph text; anchor int; i int;
begin
  if coalesce(array_length(nos, 1), 0) = 0 then return null; end if;
  perform pg_advisory_xact_lock(hashtext(ev::text));
  ord := public.kai_order_list(ev, nos);
  foreach n in array (select array_agg(x order by x) from unnest(nos) x) loop
    select phone into ph from public.guests where event_id = ev and "no" = n and not deleted;
    if not found then continue; end if;
    anchor := null;
    if coalesce(ph, '') <> '' then
      for i in reverse coalesce(array_length(ord, 1), 0) .. 1 loop
        if exists (select 1 from public.guests where event_id = ev and "no" = ord[i] and phone = ph) then anchor := ord[i]; exit; end if;
      end loop;
    end if;
    ord := public.kai_ord_insert(ord, n, anchor);
  end loop;
  return public.kai_order_apply(ev, ord);
end $$;

-- Put guests (in the given order) right under guest `after_no` (0 = top).
create or replace function public.kai_place_after(ev uuid, nos int[], after_no int) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare ord int[]; n int; cur int := after_no;
begin
  perform pg_advisory_xact_lock(hashtext(ev::text));
  if after_no = any (nos) then return null; end if;
  ord := public.kai_order_list(ev, nos);
  foreach n in array nos loop
    if not exists (select 1 from public.guests where event_id = ev and "no" = n and not deleted) then continue; end if;
    ord := public.kai_ord_insert(ord, n, cur); cur := n;
  end loop;
  return public.kai_order_apply(ev, ord);
end $$;

-- The guests kai_new_guest added in this request go under their families.
create or replace function public.kai_place_new(ev uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s text := coalesce(current_setting('kai.new_nos', true), ''); nos int[];
begin
  perform set_config('kai.new_nos', '', true);
  select array_agg(x::int) into nos from unnest(string_to_array(s, ',')) x where x ~ '^[0-9]+$';
  return public.kai_place_family(ev, nos);
end $$;

revoke all on function public.kai_order_apply(uuid, int[]), public.kai_place_family(uuid, int[]), public.kai_place_after(uuid, int[], int), public.kai_place_new(uuid) from public, anon, authenticated;

-- Existing notes: "Possible duplicate of #N" → the guest's name (numbers move from now on).
update public.guests g set notes = regexp_replace(g.notes, 'Possible duplicate of #' || d."no" || '(?![0-9])', 'Possible duplicate of ' || d."first" || ' ' || d."last")
from public.guests d
where d.event_id = g.event_id and g.notes ~ ('Possible duplicate of #' || d."no" || '(?![0-9])');

-- Existing functions, edited in place (each change checked before it is made):
do $m$
declare d text;
begin
  d := pg_get_functiondef('public.kai_new_guest'::regproc);
  if position($q$    values (ev, log_by, nxt, public.kai_clean(f ->> 'first') || ' ' || public.kai_clean(f ->> 'last'), 'Added', details);
  return nxt;$q$ in d) = 0 then raise exception 'kai_new_guest: no match'; end if;
  d := replace(d, $q$    values (ev, log_by, nxt, public.kai_clean(f ->> 'first') || ' ' || public.kai_clean(f ->> 'last'), 'Added', details);
  return nxt;$q$, $q$    values (ev, log_by, nxt, public.kai_clean(f ->> 'first') || ' ' || public.kai_clean(f ->> 'last'), 'Added', details);
  -- 28/12/2026: noted so the request can put it under its family before it returns (kai_place_new)
  perform set_config('kai.new_nos', coalesce(current_setting('kai.new_nos', true), '') || ',' || nxt, true);
  return nxt;$q$);
  execute d;
  d := pg_get_functiondef('public.kai_rsvp'::regproc);
  if position($q$  st text := case d ->> 'attend' when 'yes' then 'Confirmed' when 'no' then 'Declined' when 'maybe' then 'Maybe' else 'Confirmed' end;
  people jsonb; p jsonb; grp text; g public.guests; f jsonb; i int := 0; age text; known boolean; own text; dup int; nno int;
begin$q$ in d) = 0 then raise exception 'kai_rsvp: no match'; end if;
  d := replace(d, $q$  st text := case d ->> 'attend' when 'yes' then 'Confirmed' when 'no' then 'Declined' when 'maybe' then 'Maybe' else 'Confirmed' end;
  people jsonb; p jsonb; grp text; g public.guests; f jsonb; i int := 0; age text; known boolean; own text; dup int; nno int;
begin$q$, $q$  st text := case d ->> 'attend' when 'yes' then 'Confirmed' when 'no' then 'Declined' when 'maybe' then 'Maybe' else 'Confirmed' end;
  people jsonb; p jsonb; grp text; g public.guests; f jsonb; i int := 0; age text; known boolean; own text; dup int; nno int; dupname text;
begin$q$);
  if position($q$    -- Same name already in another family: keep both, and flag it for Noam.
    select x."no" into dup from public.guests x where x.event_id = ev and not x.deleted and x.phone <> ph
      and lower(x."first" || '|' || x."last") = lower(public.kai_clean(p ->> 'first') || '|' || public.kai_clean(p ->> 'last')) order by x."no" limit 1;
    nno := public.kai_new_guest(ev, f || jsonb_build_object('first', p ->> 'first', 'last', p ->> 'last', 'phone', ph, 'group', grp),
      'RSVP', 'RSVP form', st || ' · ' || age || ' · ' || grp || case when dup is not null then ' · Possible duplicate of #' || dup else '' end);
    if dup is not null then
      update public.guests set notes = concat_ws(E'\n', nullif(notes, ''), 'Possible duplicate of #' || dup) where event_id = ev and "no" = nno;
    end if;$q$ in d) = 0 then raise exception 'kai_rsvp: no match'; end if;
  d := replace(d, $q$    -- Same name already in another family: keep both, and flag it for Noam.
    select x."no" into dup from public.guests x where x.event_id = ev and not x.deleted and x.phone <> ph
      and lower(x."first" || '|' || x."last") = lower(public.kai_clean(p ->> 'first') || '|' || public.kai_clean(p ->> 'last')) order by x."no" limit 1;
    nno := public.kai_new_guest(ev, f || jsonb_build_object('first', p ->> 'first', 'last', p ->> 'last', 'phone', ph, 'group', grp),
      'RSVP', 'RSVP form', st || ' · ' || age || ' · ' || grp || case when dup is not null then ' · Possible duplicate of #' || dup else '' end);
    if dup is not null then
      update public.guests set notes = concat_ws(E'\n', nullif(notes, ''), 'Possible duplicate of #' || dup) where event_id = ev and "no" = nno;
    end if;$q$, $q$    -- Same name already in another family: keep both, and flag it for Noam.
    select x."no", x."first" || ' ' || x."last" into dup, dupname from public.guests x where x.event_id = ev and not x.deleted and x.phone <> ph
      and lower(x."first" || '|' || x."last") = lower(public.kai_clean(p ->> 'first') || '|' || public.kai_clean(p ->> 'last')) order by x."no" limit 1;
    nno := public.kai_new_guest(ev, f || jsonb_build_object('first', p ->> 'first', 'last', p ->> 'last', 'phone', ph, 'group', grp),
      'RSVP', 'RSVP form', st || ' · ' || age || ' · ' || grp || case when dup is not null then ' · Possible duplicate of ' || dupname else '' end);
    if dup is not null then
      update public.guests set notes = concat_ws(E'\n', nullif(notes, ''), 'Possible duplicate of ' || dupname) where event_id = ev and "no" = nno;
    end if;$q$);
  if position($q$  end loop;
  return jsonb_build_object('ok', true, 'known', known);$q$ in d) = 0 then raise exception 'kai_rsvp: no match'; end if;
  d := replace(d, $q$  end loop;
  return jsonb_build_object('ok', true, 'known', known);$q$, $q$  end loop;
  perform public.kai_place_new(ev);
  return jsonb_build_object('ok', true, 'known', known);$q$);
  execute d;
  d := pg_get_functiondef('public.kai_public_core'::regproc);
  if position($q$    end loop;
    return public.kai_portal_view(e, ph);$q$ in d) = 0 then raise exception 'kai_public_core: no match'; end if;
  d := replace(d, $q$    end loop;
    return public.kai_portal_view(e, ph);$q$, $q$    end loop;
    perform public.kai_place_new(ev);
    return public.kai_portal_view(e, ph);$q$);
  execute d;
  d := pg_get_functiondef('public.kai_external'::regproc);
  if position($q$  end loop;
  if err is not null then return jsonb_build_object('ok', false, 'error', err, 'added', added, 'updated', updated); end if;$q$ in d) = 0 then raise exception 'kai_external: no match'; end if;
  d := replace(d, $q$  end loop;
  if err is not null then return jsonb_build_object('ok', false, 'error', err, 'added', added, 'updated', updated); end if;$q$, $q$  end loop;
  perform public.kai_place_new(ev);
  if err is not null then return jsonb_build_object('ok', false, 'error', err, 'added', added, 'updated', updated); end if;$q$);
  execute d;
  d := pg_get_functiondef('public.kai_grand_save'::regproc);
  if position($q$  end loop;
  insert into public.rsvp_data (event_id, ref, data) values (ev, x ->> 'id', x)$q$ in d) = 0 then raise exception 'kai_grand_save: no match'; end if;
  d := replace(d, $q$  end loop;
  insert into public.rsvp_data (event_id, ref, data) values (ev, x ->> 'id', x)$q$, $q$  end loop;
  perform public.kai_place_new(ev);
  insert into public.rsvp_data (event_id, ref, data) values (ev, x ->> 'id', x)$q$);
  execute d;
  d := pg_get_functiondef('public.kai_act_guests'::regproc);
  if position($q$declare g public.guests; r jsonb; out jsonb := '[]'::jsonb; n int; nxt int; vk text; v text; x jsonb; f jsonb; err text;
  skipped jsonb := '[]'::jsonb; added int := 0; seen text[] := '{}'; vkey text; i int := 0; c record;
begin$q$ in d) = 0 then raise exception 'kai_act_guests: no match'; end if;
  d := replace(d, $q$declare g public.guests; r jsonb; out jsonb := '[]'::jsonb; n int; nxt int; vk text; v text; x jsonb; f jsonb; err text;
  skipped jsonb := '[]'::jsonb; added int := 0; seen text[] := '{}'; vkey text; i int := 0; c record;
begin$q$, $q$declare g public.guests; r jsonb; out jsonb := '[]'::jsonb; n int; nxt int; vk text; v text; x jsonb; f jsonb; err text;
  skipped jsonb := '[]'::jsonb; added int := 0; seen text[] := '{}'; vkey text; i int := 0; c record; mp jsonb; nos int[]; aft int; ord int[];
begin$q$);
  if position($q$      values (ev, who, nxt, g."first" || ' ' || g."last", 'Added', g.status || ' · ' || g.age || case when g."group" <> '' then ' · ' || g."group" else '' end);
    return jsonb_build_object('ok', true, 'guest', public.kai_guest_json(g));
  end if;$q$ in d) = 0 then raise exception 'kai_act_guests: no match'; end if;
  d := replace(d, $q$      values (ev, who, nxt, g."first" || ' ' || g."last", 'Added', g.status || ' · ' || g.age || case when g."group" <> '' then ' · ' || g."group" else '' end);
    return jsonb_build_object('ok', true, 'guest', public.kai_guest_json(g));
  end if;$q$, $q$      values (ev, who, nxt, g."first" || ' ' || g."last", 'Added', g.status || ' · ' || g.age || case when g."group" <> '' then ' · ' || g."group" else '' end);
    -- 28/12/2026: under the chosen row ("Add guest below"), else under the last guest with the same phone; numbers stay in order
    if coalesce(d ->> 'after', '') ~ '^[0-9]+$' and exists (select 1 from public.guests where event_id = ev and "no" = (d ->> 'after')::int and not deleted)
    then mp := public.kai_place_after(ev, array[nxt], (d ->> 'after')::int);
    else mp := public.kai_place_family(ev, array[nxt]); end if;
    if mp is not null then select * into g from public.guests where event_id = ev and "no" = (mp ->> nxt::text)::int; end if;
    return jsonb_build_object('ok', true, 'guest', public.kai_guest_json(g), 'renumbered', mp is not null);
  end if;$q$);
  if position($q$    if g."no" is null then return jsonb_build_object('ok', false, 'error', 'Guest not found. Refresh and try again.'); end if;
    r := public.kai_apply(ev, g, coalesce(d -> 'fields', '{}'::jsonb), who, is_admin);$q$ in d) = 0 then raise exception 'kai_act_guests: no match'; end if;
  d := replace(d, $q$    if g."no" is null then return jsonb_build_object('ok', false, 'error', 'Guest not found. Refresh and try again.'); end if;
    r := public.kai_apply(ev, g, coalesce(d -> 'fields', '{}'::jsonb), who, is_admin);$q$, $q$    if g."no" is null then return jsonb_build_object('ok', false, 'error', 'Guest not found. Refresh and try again.'); end if;
    if coalesce(d ->> 'was', '') <> '' and lower(trim(g."first" || ' ' || g."last")) <> lower(trim(d ->> 'was')) then
      return jsonb_build_object('ok', false, 'error', 'The list order just changed. It’s reloading – try again in a second.', 'reload', true);
    end if;
    r := public.kai_apply(ev, g, coalesce(d -> 'fields', '{}'::jsonb), who, is_admin);$q$);
  if position($q$  if p_action in ('delete', 'restore') then
    for n in select (jsonb_array_elements_text(coalesce(d -> 'nos', '[]'::jsonb)))::int loop$q$ in d) = 0 then raise exception 'kai_act_guests: no match'; end if;
  d := replace(d, $q$  if p_action in ('delete', 'restore') then
    for n in select (jsonb_array_elements_text(coalesce(d -> 'nos', '[]'::jsonb)))::int loop$q$, $q$  if p_action in ('delete', 'restore') then
    perform pg_advisory_xact_lock(hashtext(ev::text));
    nos := '{}';
    -- the numbers must still belong to the people the screen showed (the list may have been renumbered a moment ago)
    if jsonb_typeof(d -> 'was') = 'object' and exists (select 1 from jsonb_array_elements_text(coalesce(d -> 'nos', '[]'::jsonb)) w(t)
      where (d -> 'was') ? w.t and not exists (select 1 from public.guests gy where gy.event_id = ev and gy."no"::text = w.t
        and lower(trim(gy."first" || ' ' || gy."last")) = lower(trim(d -> 'was' ->> w.t)))) then
      return jsonb_build_object('ok', false, 'error', 'The list order just changed. It’s reloading – try again in a second.', 'reload', true);
    end if;
    for n in select (jsonb_array_elements_text(coalesce(d -> 'nos', '[]'::jsonb)))::int loop$q$);
  if position($q$      out := out || jsonb_build_array(public.kai_guest_json(g));
    end loop;
    return jsonb_build_object('ok', true, 'guests', out);
  end if;$q$ in d) = 0 then raise exception 'kai_act_guests: no match'; end if;
  d := replace(d, $q$      out := out || jsonb_build_array(public.kai_guest_json(g));
    end loop;
    return jsonb_build_object('ok', true, 'guests', out);
  end if;$q$, $q$      out := out || jsonb_build_array(public.kai_guest_json(g));
      nos := nos || n;
    end loop;
    -- 28/12/2026: numbers stay in order. Delete closes the gap (the trash goes last); a restored guest goes back under the
    -- row given in `after` {no: after_no} (Undo), else under its family, else last.
    if p_action = 'delete' then mp := public.kai_order_apply(ev, public.kai_order_list(ev, '{}'));
    elsif jsonb_typeof(d -> 'after') = 'object' then
      ord := public.kai_order_list(ev, nos);
      foreach n in array nos loop
        aft := case when coalesce(d -> 'after' ->> n::text, '') ~ '^[0-9]+$' then (d -> 'after' ->> n::text)::int end;
        ord := public.kai_ord_insert(ord, n, aft);
      end loop;
      mp := public.kai_order_apply(ev, ord);
    else mp := public.kai_place_family(ev, nos); end if;
    return jsonb_build_object('ok', true, 'guests', case when mp is null then out else public.kai_guests(ev) end, 'renumbered', mp is not null, 'map', mp);
  end if;

  -- 28/12/2026: Noam moves guests (in this order) right under guest `after` (0 = top). The list is renumbered.
  if p_action = 'move' then
    if not is_admin then return jsonb_build_object('ok', false, 'error', 'Only Noam can change the order.'); end if;
    select coalesce(array_agg(w.t::int order by w.o), '{}') into nos from jsonb_array_elements_text(coalesce(d -> 'nos', '[]'::jsonb)) with ordinality w(t, o) where w.t ~ '^[0-9]+$';
    if jsonb_typeof(d -> 'was') = 'object' and exists (select 1 from unnest(nos) u(m) where (d -> 'was') ? u.m::text and not exists (select 1 from public.guests gy
      where gy.event_id = ev and gy."no" = u.m and lower(trim(gy."first" || ' ' || gy."last")) = lower(trim(d -> 'was' ->> u.m::text)))) then
      return jsonb_build_object('ok', false, 'error', 'The list order just changed. It’s reloading – try again in a second.', 'reload', true);
    end if;
    mp := public.kai_place_after(ev, nos, coalesce((d ->> 'after')::int, 0));
    return jsonb_build_object('ok', true, 'renumbered', mp is not null, 'map', mp, 'guests', public.kai_guests(ev));
  end if;$q$);
  execute d;
end $m$;

-- kai_renumber ran only from SQL before; through the API a DELETE needs a WHERE clause:
do $m$
declare d text := pg_get_functiondef('public.kai_renumber'::regproc);
begin
  if position('  delete from kai_map;' in d) = 0 then raise exception 'kai_renumber: no match'; end if;
  execute replace(d, '  delete from kai_map;', '  delete from kai_map where true;   -- 28/12/2026: API calls refuse a DELETE without WHERE');
end $m$;
