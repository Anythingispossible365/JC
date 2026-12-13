-- Junior Cycle Practice App: database schema, security rules and server-side logic.
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- Points are only ever calculated here (in the database), never on the phone.

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── Tables ─────────────────────────

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('student','parent')),
  display_name text not null,
  parent_id uuid references profiles(id) on delete set null,
  invite_code text unique,
  created_at timestamptz not null default now()
);

create table if not exists parent_settings (
  parent_id uuid primary key references profiles(id) on delete cascade,
  pin_hash text,
  points_per_euro int not null default 20 check (points_per_euro > 0),
  min_exchange int not null default 50 check (min_exchange >= 0),
  monthly_max_eur numeric(8,2) not null default 20,
  require_pin boolean not null default false
);

create table if not exists questions (
  id bigserial primary key,
  subject text not null,              -- 'Maths' | 'English' | …
  level text not null default 'Higher',
  topic text,
  source text,                        -- e.g. '2026 Higher · Text 1 · Q A(i)'
  title text,
  body text,                          -- the question as shown to the student
  parts jsonb not null,               -- [{type:'mcq'|'input'|'typed', prompt, options?, explain?}]
  difficulty int not null default 3 check (difficulty between 1 and 5),
  est_seconds int not null default 120,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Answers live in a separate table that students can never read.
create table if not exists question_keys (
  question_id bigint references questions(id) on delete cascade,
  part_no int not null,
  answer text,                        -- accepted answers separated by '|'; null for typed parts
  points int not null,                -- points for a correct answer (max points for typed)
  primary key (question_id, part_no)
);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references profiles(id) on delete cascade,
  subjects text[] not null,
  size int not null,
  counted boolean not null,           -- true only when started with the parent PIN (Guided Access)
  status text not null default 'active' check (status in ('active','done','ended')),
  breaches int not null default 0,
  warned boolean not null default false,
  question_ids bigint[] not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists attempts (
  id bigserial primary key,
  session_id uuid not null references sessions(id) on delete cascade,
  student_id uuid not null references profiles(id) on delete cascade,
  question_id bigint not null references questions(id),
  part_no int not null,
  answer text,
  correct boolean not null,
  points int not null,
  created_at timestamptz not null default now(),
  unique (session_id, question_id, part_no)   -- only the first attempt counts
);

create table if not exists question_times (
  session_id uuid not null references sessions(id) on delete cascade,
  student_id uuid not null references profiles(id) on delete cascade,
  question_id bigint not null references questions(id),
  seconds int not null,
  forfeited boolean not null default false,
  primary key (session_id, question_id)
);

create table if not exists typed_answers (
  id bigserial primary key,
  session_id uuid not null references sessions(id) on delete cascade,
  student_id uuid not null references profiles(id) on delete cascade,
  question_id bigint not null references questions(id),
  part_no int not null,
  body text not null,
  word_count int not null,
  dictated_words int not null default 0,
  possibly_dictated boolean not null default false,
  max_points int not null,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  band text,
  points int,
  note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (session_id, question_id, part_no)
);

create table if not exists ledger (
  id bigserial primary key,
  student_id uuid not null references profiles(id) on delete cascade,
  session_id uuid references sessions(id) on delete set null,
  amount int not null,
  reason text not null,
  status text not null default 'final' check (status in ('final','void')),
  created_at timestamptz not null default now()
);

create table if not exists breaches (
  id bigserial primary key,
  session_id uuid not null references sessions(id) on delete cascade,
  student_id uuid not null references profiles(id) on delete cascade,
  seconds int not null,
  outcome text not null,              -- 'warning' | 'question_lost' | 'session_ended'
  points_lost int not null default 0,
  reversed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists exchanges (
  id bigserial primary key,
  student_id uuid not null references profiles(id) on delete cascade,
  points int not null check (points > 0),
  euro numeric(8,2) not null,
  status text not null default 'requested' check (status in ('requested','approved','declined','paid')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  paid_at timestamptz
);

-- ───────────────────────── Helpers ─────────────────────────

create or replace function is_parent_of(child uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = child and parent_id = auth.uid());
$$;

create or replace function my_parent_id() returns uuid
language sql stable security definer set search_path = public as $$
  select parent_id from profiles where id = auth.uid();
$$;

create or replace function can_see(student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select student = auth.uid() or is_parent_of(student);
$$;

-- Levels: level n starts at 100 × (n−1)^1.5 lifetime points.
create or replace function level_of(pts int) returns int
language sql immutable as $$
  select greatest(1, floor(power(greatest(pts,0) / 100.0, 2.0/3.0))::int + 1);
$$;
create or replace function level_start(lvl int) returns int
language sql immutable as $$ select floor(100 * power(lvl - 1, 1.5))::int; $$;

create or replace function lifetime_points(student uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(coalesce(sum(amount),0), 0)::int from ledger where student_id = student and status = 'final';
$$;


-- A loss never takes a student below the start of their current level (or below 0).
create or replace function capped_loss(student uuid, loss int) returns int
language sql stable security definer set search_path = public as $$
  select least(greatest(loss,0), greatest(lifetime_points(student) - level_start(level_of(lifetime_points(student))), 0));
$$;

create or replace function exchanged_points(student uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(points),0)::int from exchanges
  where student_id = student and status in ('requested','approved','paid');
$$;

-- ───────────────────────── Row level security ─────────────────────────

alter table profiles enable row level security;
alter table parent_settings enable row level security;
alter table questions enable row level security;
alter table question_keys enable row level security;   -- no policies: nobody reads keys directly
alter table sessions enable row level security;
alter table attempts enable row level security;
alter table question_times enable row level security;
alter table typed_answers enable row level security;
alter table ledger enable row level security;
alter table breaches enable row level security;
alter table exchanges enable row level security;

drop policy if exists p_profiles on profiles;
create policy p_profiles on profiles for select using (
  id = auth.uid() or parent_id = auth.uid() or id = my_parent_id()
);
drop policy if exists p_settings on parent_settings;
create policy p_settings on parent_settings for select using (parent_id = auth.uid());
drop policy if exists p_questions on questions;
create policy p_questions on questions for select to authenticated using (active);

do $$ declare t text; begin
  foreach t in array array['sessions','attempts','question_times','typed_answers','ledger','breaches','exchanges'] loop
    execute format('drop policy if exists p_%1$s on %1$s', t);
    execute format('create policy p_%1$s on %1$s for select using (can_see(student_id))', t);
  end loop;
end $$;
-- All writes go through the functions below (security definer), never directly.

-- ───────────────────────── Accounts ─────────────────────────

create or replace function setup_profile(p_role text, p_name text, p_invite text default null)
returns profiles language plpgsql security definer set search_path = public as $$
declare me profiles; par uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from profiles where id = auth.uid()) then
    select * into me from profiles where id = auth.uid(); return me;
  end if;
  if p_role = 'parent' then
    insert into profiles(id, role, display_name, invite_code)
    values (auth.uid(), 'parent', p_name, upper(substr(md5(random()::text), 1, 6)))
    returning * into me;
    insert into parent_settings(parent_id) values (auth.uid());
  elsif p_role = 'student' then
    select id into par from profiles where invite_code = upper(trim(p_invite)) and role = 'parent';
    if par is null then raise exception 'Invite code not found. Ask your parent for their code.'; end if;
    insert into profiles(id, role, display_name, parent_id)
    values (auth.uid(), 'student', p_name, par) returning * into me;
  else
    raise exception 'Unknown role';
  end if;
  return me;
end $$;

create or replace function set_pin(p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_pin !~ '^[0-9]{4,8}$' then raise exception 'PIN must be 4–8 digits'; end if;
  update parent_settings set pin_hash = crypt(p_pin, gen_salt('bf')) where parent_id = auth.uid();
  if not found then raise exception 'Only a parent can set the PIN'; end if;
end $$;

create or replace function update_settings(p_rate int, p_min int, p_max numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  update parent_settings set points_per_euro = p_rate, min_exchange = p_min, monthly_max_eur = p_max
  where parent_id = auth.uid();
  if not found then raise exception 'Only a parent can change settings'; end if;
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

create or replace function set_require_pin(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update parent_settings set require_pin = p_on where parent_id = auth.uid();
  if not found then raise exception 'Only a parent can change this'; end if;
end $$;

-- ───────────────────────── Sessions ─────────────────────────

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

create or replace function norm_answer(a text) returns text language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(a,''))), '[\s−–]+', '', 'g');
$$;

create or replace function answer_matches(given text, accepted text) returns boolean
language plpgsql immutable as $$
declare opt text; g text := norm_answer(given); gn numeric; an numeric;
begin
  foreach opt in array string_to_array(accepted, '|') loop
    if g = norm_answer(opt) then return true; end if;
    begin  -- numeric / fraction comparison
      gn := case when g ~ '^-?[0-9.]+/[0-9.]+$' then split_part(g,'/',1)::numeric / split_part(g,'/',2)::numeric else g::numeric end;
      an := case when norm_answer(opt) ~ '^-?[0-9.]+/[0-9.]+$' then split_part(norm_answer(opt),'/',1)::numeric / split_part(norm_answer(opt),'/',2)::numeric else norm_answer(opt)::numeric end;
      if abs(gn - an) < 0.0001 then return true; end if;
    exception when others then null; end;
  end loop;
  return false;
end $$;

-- Marks one part of a question. Wrong answers lose points: −50% (4+ options or typed-in number),
-- −75% (3 options), −100% (2 options). Only the first attempt at each part counts.
create or replace function answer_part(p_session uuid, p_question bigint, p_part int, p_answer text)
returns json language plpgsql security definer set search_path = public as $$
declare s sessions; k question_keys; part jsonb; nopt int; ok boolean; pts int; pct numeric;
begin
  select * into s from sessions where id = p_session and student_id = auth.uid() and status = 'active';
  if s.id is null then raise exception 'Session is not active'; end if;
  if not (p_question = any(s.question_ids)) then raise exception 'Question not in this session'; end if;
  if exists (select 1 from question_times where session_id = s.id and question_id = p_question) then
    raise exception 'This question is already finished'; end if;
  select * into k from question_keys where question_id = p_question and part_no = p_part;
  select parts -> p_part into part from questions where id = p_question;
  if k.answer is null then raise exception 'This part is not auto-marked'; end if;
  ok := answer_matches(p_answer, k.answer);
  nopt := coalesce(jsonb_array_length(part -> 'options'), 0);
  pct := case when nopt = 0 then 0.5 when nopt >= 4 then 0.5 when nopt = 3 then 0.75 else 1.0 end;
  pts := case when ok then k.points
              when s.counted then -capped_loss(s.student_id, ceil(k.points * pct)::int)
              else -ceil(k.points * pct)::int end;
  insert into attempts(session_id, student_id, question_id, part_no, answer, correct, points)
  values (s.id, s.student_id, p_question, p_part, p_answer, ok, pts)
  on conflict (session_id, question_id, part_no) do nothing;
  if not found then  -- a retry: show the answer but score nothing
    return json_build_object('correct', ok, 'answer', split_part(k.answer,'|',1), 'points', 0, 'repeat', true);
  end if;
  if s.counted and pts <> 0 then
    insert into ledger(student_id, session_id, amount, reason)
    values (s.student_id, s.id, pts, case when ok then 'Correct answer' else 'Wrong answer' end);
  end if;
  return json_build_object('correct', ok, 'answer', split_part(k.answer,'|',1),
                           'points', case when s.counted then pts else 0 end, 'explain', part ->> 'explain');
end $$;

create or replace function submit_typed(p_session uuid, p_question bigint, p_part int, p_body text,
                                        p_dictated_words int, p_possibly boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s sessions; k question_keys; wc int;
begin
  select * into s from sessions where id = p_session and student_id = auth.uid() and status = 'active';
  if s.id is null then raise exception 'Session is not active'; end if;
  select * into k from question_keys where question_id = p_question and part_no = p_part;
  if k.question_id is null then raise exception 'Unknown question part'; end if;
  wc := coalesce(array_length(regexp_split_to_array(trim(p_body), '\s+'), 1), 0);
  insert into typed_answers(session_id, student_id, question_id, part_no, body, word_count,
                            dictated_words, possibly_dictated, max_points)
  values (s.id, s.student_id, p_question, p_part, p_body, wc, coalesce(p_dictated_words,0),
          coalesce(p_possibly,false), k.points)
  on conflict (session_id, question_id, part_no) do nothing;
end $$;

create or replace function finish_question(p_session uuid, p_question bigint, p_seconds int,
                                           p_forfeited boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare s sessions;
begin
  select * into s from sessions where id = p_session and student_id = auth.uid();
  if s.id is null then raise exception 'Unknown session'; end if;
  insert into question_times(session_id, student_id, question_id, seconds, forfeited)
  values (s.id, s.student_id, p_question, greatest(p_seconds,0), p_forfeited)
  on conflict (session_id, question_id) do nothing;
end $$;

-- Called when the app comes back after being hidden (another app, Home Screen, lock screen).
create or replace function record_breach(p_session uuid, p_seconds int) returns json
language plpgsql security definer set search_path = public as $$
declare s sessions; outcome text; lost int := 0; sess_pts int; life int; floor_pts int;
begin
  select * into s from sessions where id = p_session and student_id = auth.uid() and status = 'active' for update;
  if s.id is null then return json_build_object('outcome','none'); end if;
  if p_seconds < 5 and not s.warned then
    update sessions set warned = true where id = s.id; outcome := 'warning';
  elsif s.breaches = 0 then
    outcome := 'question_lost';
    select coalesce(sum(amount),0) into sess_pts from ledger where session_id = s.id and status = 'final';
    lost := capped_loss(s.student_id, ceil(greatest(sess_pts,0) * 0.10)::int);
    update sessions set breaches = 1 where id = s.id;
  else
    outcome := 'session_ended';
    select coalesce(sum(amount),0) into sess_pts from ledger where session_id = s.id and status = 'final';
    update ledger set status = 'void' where session_id = s.id and status = 'final';
    life := lifetime_points(s.student_id);
    floor_pts := level_start(level_of(life));
    lost := least(25, greatest(life - floor_pts, 0)) + greatest(sess_pts, 0);
    update sessions set breaches = breaches + 1, status = 'ended', ended_at = now() where id = s.id;
  end if;
  if s.counted and outcome <> 'warning'
     and (case when outcome = 'session_ended' then lost - greatest(sess_pts,0) else lost end) > 0 then
    -- for session_ended the voided session points are part of 'lost'; only the extra 25 is a new entry
    insert into ledger(student_id, session_id, amount, reason)
    values (s.student_id, null,
            -(case when outcome = 'session_ended' then lost - greatest(sess_pts,0) else lost end),
            case when outcome = 'session_ended' then 'Left the app twice: session ended' else 'Left the app: question lost' end);
  end if;
  insert into breaches(session_id, student_id, seconds, outcome, points_lost)
  values (s.id, s.student_id, p_seconds, outcome, case when s.counted then lost else 0 end);
  return json_build_object('outcome', outcome, 'points_lost', case when s.counted then lost else 0 end);
end $$;

create or replace function complete_session(p_session uuid) returns json
language plpgsql security definer set search_path = public as $$
declare s sessions; done int; bonus int := 0;
begin
  select * into s from sessions where id = p_session and student_id = auth.uid() for update;
  if s.id is null then raise exception 'Unknown session'; end if;
  if s.status = 'active' then
    select count(*) into done from question_times where session_id = s.id and not forfeited;
    if done >= s.size then
      bonus := case s.size when 3 then 10 when 5 then 25 when 10 then 60 when 20 then 150 else 0 end;
      if s.counted and bonus > 0 then
        insert into ledger(student_id, session_id, amount, reason) values (s.student_id, s.id, bonus, 'Completion bonus');
      end if;
    end if;
    update sessions set status = 'done', ended_at = now() where id = s.id;
  end if;
  return json_build_object('bonus', case when s.counted then bonus else 0 end);
end $$;

-- ───────────────────────── Parent actions ─────────────────────────

create or replace function review_typed(p_id bigint, p_band text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t typed_answers; f numeric; pts int; cnt boolean;
begin
  select * into t from typed_answers where id = p_id;
  if t.id is null or not is_parent_of(t.student_id) then raise exception 'Not allowed'; end if;
  if t.status <> 'pending' then raise exception 'Already reviewed'; end if;
  f := case p_band when 'H1' then 1.0 when 'H2' then .85 when 'H3' then .75 when 'H4' then .65
                   when 'H5' then .55 when 'H6' then .45 when 'H7' then .35 when 'H8' then .15 else null end;
  if f is null then raise exception 'Band must be H1–H8'; end if;
  pts := round(t.max_points * f);
  update typed_answers set status = 'approved', band = p_band, points = pts, note = p_note, reviewed_at = now() where id = p_id;
  select counted into cnt from sessions where id = t.session_id;
  if cnt then
    insert into ledger(student_id, session_id, amount, reason) values (t.student_id, t.session_id, pts, 'Typed answer ' || p_band);
  end if;
end $$;

create or replace function reverse_breach(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare b breaches;
begin
  select * into b from breaches where id = p_id;
  if b.id is null or not is_parent_of(b.student_id) then raise exception 'Not allowed'; end if;
  if b.reversed then return; end if;
  if b.outcome = 'session_ended' then
    update ledger set status = 'final' where session_id = b.session_id and status = 'void';
    insert into ledger(student_id, amount, reason) values (b.student_id, b.points_lost - (
      select coalesce(sum(amount),0) from ledger where session_id = b.session_id and status = 'final'), 'Breach reversed by parent');
  elsif b.points_lost > 0 then
    insert into ledger(student_id, amount, reason) values (b.student_id, b.points_lost, 'Breach reversed by parent');
  end if;
  update breaches set reversed = true where id = p_id;
end $$;

-- ───────────────────────── Points → money ─────────────────────────

create or replace function request_exchange(p_points int) returns exchanges
language plpgsql security definer set search_path = public as $$
declare me profiles; st parent_settings; avail int; month_eur numeric; e exchanges; eur numeric;
begin
  select * into me from profiles where id = auth.uid() and role = 'student';
  if me.id is null then raise exception 'Only students can exchange points'; end if;
  select * into st from parent_settings where parent_id = me.parent_id;
  avail := lifetime_points(me.id) - exchanged_points(me.id);
  if p_points > avail then raise exception 'You only have % points to exchange', avail; end if;
  if p_points < st.min_exchange then raise exception 'Minimum exchange is % points', st.min_exchange; end if;
  eur := round(p_points::numeric / st.points_per_euro, 2);
  select coalesce(sum(euro),0) into month_eur from exchanges
    where student_id = me.id and status in ('requested','approved','paid') and created_at >= date_trunc('month', now());
  if month_eur + eur > st.monthly_max_eur then
    raise exception 'That would go over the monthly limit of €%', st.monthly_max_eur; end if;
  insert into exchanges(student_id, points, euro) values (me.id, p_points, eur) returning * into e;
  return e;
end $$;

create or replace function decide_exchange(p_id bigint, p_approve boolean, p_points int default null) returns void
language plpgsql security definer set search_path = public as $$
declare e exchanges; st parent_settings;
begin
  select * into e from exchanges where id = p_id;
  if e.id is null or not is_parent_of(e.student_id) then raise exception 'Not allowed'; end if;
  if e.status <> 'requested' then raise exception 'Already decided'; end if;
  select * into st from parent_settings where parent_id = auth.uid();
  if p_approve then
    update exchanges set status = 'approved', decided_at = now(),
      points = coalesce(p_points, points),
      euro = round(coalesce(p_points, points)::numeric / st.points_per_euro, 2)
    where id = p_id;
  else
    update exchanges set status = 'declined', decided_at = now() where id = p_id;
  end if;
end $$;

create or replace function mark_paid(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare e exchanges;
begin
  select * into e from exchanges where id = p_id;
  if e.id is null or not is_parent_of(e.student_id) then raise exception 'Not allowed'; end if;
  update exchanges set status = 'paid', paid_at = now() where id = p_id and status = 'approved';
end $$;

-- Lock down: only signed-in users may call functions; anonymous visitors may not.
revoke execute on all functions in schema public from anon;

-- Signed-in users may read tables (row rules above decide which rows) and call the functions.
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
