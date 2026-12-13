-- Trust mode: sessions earn points without the parent PIN / Guided Access check.
-- The PIN check is kept and can be switched back on from the parent screen (Settings).
-- Run once in Supabase → SQL Editor.

alter table parent_settings add column if not exists require_pin boolean not null default false;

create or replace function set_require_pin(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update parent_settings set require_pin = p_on where parent_id = auth.uid();
  if not found then raise exception 'Only a parent can change this'; end if;
end $$;

create or replace function start_session(p_subjects text[], p_size int, p_pin text default null)
returns sessions language plpgsql security definer set search_path = public, extensions as $$
declare me profiles; ok boolean := false; h text; req boolean; ids bigint[]; s sessions;
begin
  select * into me from profiles where id = auth.uid() and role = 'student';
  if me.id is null then raise exception 'Only students start sessions'; end if;
  if p_size not in (1,3,5,10,20) then raise exception 'Choose 1, 3, 5, 10 or 20 questions'; end if;
  select pin_hash, require_pin into h, req from parent_settings where parent_id = me.parent_id;
  if not coalesce(req, false) then ok := true; end if;  -- trust mode: every session counts
  if req and p_pin is not null then
    if h is null then raise exception 'Your parent has not set a PIN yet'; end if;
    ok := crypt(p_pin, h) = h;
    if not ok then raise exception 'Wrong PIN'; end if;
  end if;
  -- Prefer questions not seen in the last 7 days.
  select array_agg(id) into ids from (
    select q.id from questions q
    where q.active and (p_subjects is null or q.subject = any(p_subjects))
    order by exists (select 1 from question_times t where t.question_id = q.id and t.student_id = me.id
                     and t.session_id in (select id from sessions where started_at > now() - interval '7 days')),
             random()
    limit p_size) x;
  if ids is null then raise exception 'No questions available for these subjects yet'; end if;
  insert into sessions(student_id, subjects, size, counted, question_ids)
  values (me.id, coalesce(p_subjects, '{}'), array_length(ids,1), ok, ids) returning * into s;
  return s;
end $$;

create or replace function student_summary(p_student uuid default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare s uuid := coalesce(p_student, auth.uid()); life int; lvl int; ex int; pend int; st parent_settings;
begin
  if not can_see(s) then raise exception 'Not allowed'; end if;
  life := lifetime_points(s); lvl := level_of(life); ex := exchanged_points(s);
  select coalesce(sum(max_points),0) into pend from typed_answers t
    join sessions x on x.id = t.session_id where t.student_id = s and t.status = 'pending' and x.counted;
  select ps.* into st from parent_settings ps join profiles p on p.parent_id = ps.parent_id where p.id = s;
  return json_build_object(
    'lifetime', life, 'spendable', greatest(life - ex, 0), 'pending_max', pend,
    'level', lvl, 'level_start', level_start(lvl), 'next_level', level_start(lvl + 1),
    'points_per_euro', st.points_per_euro, 'min_exchange', st.min_exchange, 'monthly_max_eur', st.monthly_max_eur, 'require_pin', st.require_pin);
end $$;


grant execute on all functions in schema public to authenticated;
