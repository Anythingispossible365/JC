-- Reading texts for English questions, stored privately (only signed-in family accounts can see them).
-- Run once in Supabase → SQL Editor, after 01 and 02.

create table if not exists passages (
  id bigserial primary key,
  title text not null,
  images text[] not null default '{}',     -- paths in the private 'passages' storage bucket, in reading order
  created_at timestamptz not null default now()
);
alter table questions add column if not exists passage_id bigint references passages(id) on delete set null;

alter table passages enable row level security;
drop policy if exists p_passages on passages;
create policy p_passages on passages for select to authenticated using (true);

create or replace function is_parent() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'parent');
$$;

create or replace function set_passage_images(p_id bigint, p_images text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_parent() then raise exception 'Only a parent can change reading texts'; end if;
  update passages set images = coalesce(p_images, '{}') where id = p_id;
end $$;

-- Private storage bucket for the text images.
insert into storage.buckets (id, name, public) values ('passages', 'passages', false)
on conflict (id) do nothing;
drop policy if exists passages_read on storage.objects;
create policy passages_read on storage.objects for select to authenticated using (bucket_id = 'passages');
drop policy if exists passages_write on storage.objects;
create policy passages_write on storage.objects for insert to authenticated
  with check (bucket_id = 'passages' and public.is_parent());
drop policy if exists passages_delete on storage.objects;
create policy passages_delete on storage.objects for delete to authenticated
  using (bucket_id = 'passages' and public.is_parent());

-- Link the 2026 Text 1 questions to their text. Images in order: 0 = heading, 1 = page 1 left column, 2 = page 1 right, 3 = page 2 left, 4 = page 2 right.
do $$
declare pid bigint; qid bigint;
begin
  select id into pid from passages where title = '2026 Higher · Text 1 (Manchester)';
  if pid is null then
    insert into passages(title) values ('2026 Higher · Text 1 (Manchester)') returning id into pid;
  end if;
  update questions set passage_id = pid where source like '2026 Higher · Text 1%';
  -- Reading check: show the part of the text each question is about.
  select id into qid from questions where title = 'Reading check: Text 1 (Manchester)';
  if qid is not null then
    update questions set
      body = 'Read the text, then answer the questions.',
      parts = jsonb_set(jsonb_set(jsonb_set(parts, '{0,passage}', '3'), '{1,passage}', '2'), '{2,passage}', '4')
    where id = qid;
  end if;
end $$;

grant select on passages to authenticated;
grant execute on all functions in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
