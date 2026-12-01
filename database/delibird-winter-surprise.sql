-- Delibird's Winter Surprise. Deploy before the matching frontend; inactive by default.
begin;
alter table public.user_gym_member_progress add column book_date_read date;
alter table public.user_gym_member_progress add constraint rf_gym_book_date_not_future check (book_date_read is null or book_date_read <= (statement_timestamp() at time zone 'America/Chicago')::date);
create table public.rf_delibird_settings (
  singleton boolean primary key default true check(singleton),
  starts_on date not null default '2026-12-01', ends_on date not null default '2027-02-28',
  active boolean not null default false, fallback_points integer not null default 1000 check(fallback_points > 0),
  check(starts_on <= ends_on)
);
insert into public.rf_delibird_settings default values;
create table public.rf_delibird_pool (
  catalog_slug text primary key references public.pokemon_catalog(slug),
  pokedex_key text not null unique
);
insert into public.rf_delibird_pool(catalog_slug,pokedex_key)
select slug,public.rf_leaf_shiny_pokedex_key(dex_number,form_name,slug,category)
from public.pokemon_catalog where is_active and slug in (
'data-0027-alolan-sandshrew','data-0028-alolan-sandslash','data-0037-alolan-vulpix','data-0038-alolan-ninetales','data-0087-dewgong','data-0091-cloyster','data-0122-galarian-mr-mime','data-0124-jynx','data-0131-lapras','data-0144-articuno',
'data-0215-sneasel','data-0220-swinub','data-0221-piloswine','data-0225-delibird','data-0238-smoochum',
'data-0351-castform-snowy-form','data-0361-snorunt','data-0362-glalie','data-0363-spheal','data-0364-sealeo','data-0365-walrein','data-0378-regice',
'data-0459-snover','data-0460-abomasnow','data-0461-weavile','data-0471-glaceon','data-0473-mamoswine','data-0478-froslass','data-0479-rotom-frost',
'data-0554-galarian-darumaka','data-0555-galarian-darmanitan-standard','data-0555-galarian-darmanitan-zen-mode','data-0582-vanillite','data-0583-vanillish','data-0584-vanilluxe','data-0585-deerling-winter','data-0586-sawsbuck-winter','data-0613-cubchoo','data-0614-beartic','data-0615-cryogonal','data-0646-kyurem','data-0646-kyurem-white','data-0646-kyurem-black',
'data-0666-vivillon-polar-pattern','data-0666-vivillon-tundra-pattern','data-0698-amaura','data-0699-aurorus','data-0712-bergmite','data-0713-avalugg','data-0713-hisuian-avalugg','data-0740-crabominable',
'data-0866-mr-rime','data-0872-snom','data-0873-frosmoth','data-0875-eiscue-ice-face','data-0875-eiscue-noice-face','data-0881-arctozolt','data-0883-arctovish','data-0896-glastrier','data-0898-calyrex-ice-rider',
'data-0974-cetoddle','data-0975-cetitan','data-0991-iron-bundle','data-0996-frigibax','data-0997-arctibax','data-0998-baxcalibur','data-1002-chien-pao');
do $$ begin if (select count(*) from public.rf_delibird_pool) <> 67 then raise exception 'Winter pool does not contain exactly 67 catalog forms'; end if; end $$;

create table public.rf_delibird_readings (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
 is_test boolean not null, title text not null, author text not null, finished_on date not null,
 identity_key text not null, standalone boolean not null default false, created_at timestamptz not null default statement_timestamp(),
 unique(user_id,is_test,identity_key,finished_on)
);
create table public.rf_delibird_sources (
 user_id uuid not null references public.profiles(id) on delete cascade, source_id text not null,
 reading_id uuid not null references public.rf_delibird_readings(id) on delete cascade, present boolean not null default true,
 primary key(user_id,source_id)
);
create table public.rf_delibird_gifts (
 reading_id uuid primary key references public.rf_delibird_readings(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade, is_test boolean not null,
 reward jsonb not null, redeemed_at timestamptz not null default statement_timestamp()
);
alter table public.rf_delibird_settings enable row level security;
alter table public.rf_delibird_pool enable row level security;
alter table public.rf_delibird_readings enable row level security;
alter table public.rf_delibird_sources enable row level security;
alter table public.rf_delibird_gifts enable row level security;
revoke all on public.rf_delibird_settings,public.rf_delibird_pool,public.rf_delibird_readings,public.rf_delibird_sources,public.rf_delibird_gifts from public,anon,authenticated;

create function public.rf_delibird_event(p_action text default 'state',p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); owner boolean; cfg public.rf_delibird_settings%rowtype;
 today date:=(statement_timestamp() at time zone 'America/Chicago')::date;
 sim boolean; visible boolean; saved jsonb; item record; b jsonb; title text; author text; identity text; d date; source text;
 rid uuid; gift public.rf_delibird_readings%rowtype; reward jsonb; category text; amount integer; roll integer; bytes bytea;
 mon record; current_entry jsonb; is_caught boolean; ticket uuid; thread uuid; owner_id uuid; hist jsonb; available jsonb;
begin
 if u is null or not exists(select 1 from public.profiles where id=u) then raise exception 'Regular member sign-in required'; end if;
 owner:=public.is_app_admin();
 perform pg_advisory_xact_lock(hashtext(u::text));
 select * into cfg from public.rf_delibird_settings where singleton;
 if p_action='configure' then
   if not owner then raise exception 'Owner only'; end if;
   update public.rf_delibird_settings set active=coalesce((p_payload->>'active')::boolean,active), starts_on=coalesce((p_payload->>'starts_on')::date,starts_on), ends_on=coalesce((p_payload->>'ends_on')::date,ends_on), fallback_points=coalesce((p_payload->>'fallback_points')::integer,fallback_points) where singleton returning * into cfg;
 elsif p_action not in ('state','book','open','reset') then raise exception 'Unknown event action'; end if;
 sim:=owner and (not cfg.active or coalesce((p_payload->>'test')::boolean,false));
 visible:=owner or (cfg.active and today between cfg.starts_on and cfg.ends_on);
 if not visible then return jsonb_build_object('visible',false); end if;
 if not sim and not (cfg.active and today between cfg.starts_on and cfg.ends_on) then return jsonb_build_object('visible',false); end if;
 if p_action='reset' then
   if not sim then raise exception 'Owner simulation only'; end if;
   delete from public.rf_delibird_readings where user_id=u and is_test;
 end if;
 if not sim then
   select data into saved from public.challenge_saves where user_id=u and challenge_key='pokemon-reading-challenge' for update;
   if not found then raise exception 'Pokémon Challenge save required'; end if;
   update public.rf_delibird_sources set present=false where user_id=u and present;
   -- Import dated entries from the authoritative saved challenge; never infer dates.
   for item in select e.key, v.value, v.ordinality from jsonb_each(coalesce(saved->'challengeData','{}')) e cross join lateral jsonb_array_elements(case when jsonb_typeof(e.value->'books')='array' then e.value->'books' else '[]'::jsonb end) with ordinality v loop
     b:=item.value; title:=btrim(coalesce(b->>'title','')); author:=btrim(coalesce(b->>'author',''));
     if title='' or coalesce(b->>'dateRead','') !~ '^\d{4}-\d{2}-\d{2}$' then continue; end if;
     begin d:=(b->>'dateRead')::date; exception when others then continue; end;
     if d not between cfg.starts_on and cfg.ends_on or d>today then continue; end if;
     identity:=lower(regexp_replace(title,'\s+',' ','g'))||' '||chr(31)||lower(regexp_replace(author,'\s+',' ','g'));
     source:=case when nullif(b->>'winterReadingId','') is not null then b->>'winterReadingId' else 'legacy:'||item.key||':'||identity||':'||d::text end;
     if exists(select 1 from public.rf_delibird_sources s join public.rf_delibird_gifts g on g.reading_id=s.reading_id where s.user_id=u and s.source_id=source) then continue; end if;
     insert into public.rf_delibird_readings(user_id,is_test,title,author,finished_on,identity_key) values(u,false,title,author,d,identity) on conflict(user_id,is_test,identity_key,finished_on) do update set identity_key=excluded.identity_key returning id into rid;
     insert into public.rf_delibird_sources(user_id,source_id,reading_id,present) values(u,source,rid,true) on conflict(user_id,source_id) do update set reading_id=excluded.reading_id,present=true;
   end loop;
   for item in select gym_team_member_id,book_title,book_author,book_date_read from public.user_gym_member_progress where user_id=u and completed and book_date_read between cfg.starts_on and least(cfg.ends_on,today) loop
     title:=btrim(coalesce(item.book_title,'')); author:=btrim(coalesce(item.book_author,'')); d:=item.book_date_read;
     if title='' then continue; end if;
     identity:=lower(regexp_replace(title,'\s+',' ','g'))||' '||chr(31)||lower(regexp_replace(author,'\s+',' ','g'));
     source:='gym:'||item.gym_team_member_id::text||':'||identity;
     if exists(select 1 from public.rf_delibird_sources s join public.rf_delibird_gifts g on g.reading_id=s.reading_id where s.user_id=u and s.source_id=source) then continue; end if;
     insert into public.rf_delibird_readings(user_id,is_test,title,author,finished_on,identity_key) values(u,false,title,author,d,identity) on conflict(user_id,is_test,identity_key,finished_on) do update set identity_key=excluded.identity_key returning id into rid;
     insert into public.rf_delibird_sources(user_id,source_id,reading_id,present) values(u,source,rid,true) on conflict(user_id,source_id) do update set reading_id=excluded.reading_id,present=true;
   end loop;
 end if;
 if p_action='book' then
   title:=btrim(coalesce(p_payload->>'title','')); author:=btrim(coalesce(p_payload->>'author','')); d:=(p_payload->>'date')::date;
   if title='' or author='' or length(title)>500 or length(author)>500 or d is null then raise exception 'Title, author and actual date finished are required'; end if;
   if d not between cfg.starts_on and cfg.ends_on or d>today then raise exception 'This completion date is not eligible'; end if;
   identity:=lower(regexp_replace(title,'\s+',' ','g'))||' '||chr(31)||lower(regexp_replace(author,'\s+',' ','g'));
   insert into public.rf_delibird_readings(user_id,is_test,title,author,finished_on,identity_key,standalone) values(u,sim,title,author,d,identity,true) on conflict(user_id,is_test,identity_key,finished_on) do update set standalone=true;
 end if;
 if p_action='open' then
   select * into gift from public.rf_delibird_readings where id=(p_payload->>'gift_id')::uuid and user_id=u and is_test=sim for update;
   if not found then raise exception 'Gift unavailable'; end if;
   select g.reward into reward from public.rf_delibird_gifts g where reading_id=gift.id;
   if not found then
     if gift.finished_on not between cfg.starts_on and cfg.ends_on or gift.finished_on>today or (not gift.standalone and not exists(select 1 from public.rf_delibird_sources s where s.reading_id=gift.id and s.present)) then raise exception 'Gift not eligible'; end if;
     -- Rejection sampling from cryptographic bytes, without modulo bias.
     loop bytes:=extensions.gen_random_bytes(1); roll:=get_byte(bytes,0); exit when roll<200; end loop;
     roll:=roll%100;
     category:=case when roll<40 then '500' when roll<70 then '1000' when roll<85 then '5000' when roll<95 then 'shiny' when roll<98 then '10000' else 'ticket' end;
     if sim and p_payload->>'force' in ('500','1000','5000','10000','ticket','shiny-caught','shiny-saved') then category:=p_payload->>'force'; end if;
     if category in ('shiny','shiny-caught','shiny-saved') then
       select p.pokedex_key,c.* into mon from public.rf_delibird_pool p join public.pokemon_catalog c on c.slug=p.catalog_slug where c.is_active and (sim or (
         not coalesce((saved->'challengeData'->p.pokedex_key->>'shinyCaught')::boolean,false) and not coalesce((saved->'challengeData'->p.pokedex_key->>'shinySaved')::boolean,false)
         and not coalesce((saved->'challengeData'->('form-'||c.slug)->>'shinyCaught')::boolean,false) and not coalesce((saved->'challengeData'->('form-'||c.slug)->>'shinySaved')::boolean,false))) order by random() limit 1;
       if not found then category:=cfg.fallback_points::text;
       else
         current_entry:=coalesce(saved->'challengeData'->mon.pokedex_key,'{}'::jsonb);
         is_caught:=case when sim then category='shiny-caught' else coalesce((current_entry->>'caught')::boolean,false) end;
         reward:=jsonb_build_object('kind','shiny','key',mon.pokedex_key,'name',case when mon.form_name in ('Alolan','Galarian','Hisuian','Paldean') then mon.form_name||' '||mon.name else coalesce(mon.form_name,mon.name) end,'art',mon.shiny_image_url,'caught',is_caught);
         if not sim then
           update public.challenge_saves set data=jsonb_set(saved,array['challengeData'],coalesce(saved->'challengeData','{}')||jsonb_build_object(mon.pokedex_key,(current_entry-'missedShiny'-'missedShinyAt')||jsonb_build_object('shinySaved',true,'shinyCaught',is_caught,'shinySavedAt',statement_timestamp()::text,'shinyView','shiny'))),updated_at=clock_timestamp() where user_id=u and challenge_key='pokemon-reading-challenge';
         end if;
       end if;
     end if;
     if category='ticket' then
       reward:=jsonb_build_object('kind','ticket');
       if not sim then
         select user_id into strict owner_id from public.app_admins;
         -- Use the existing ticket and owner-mail fulfillment workflow, without a purchase or charge.
         insert into public.rf_shiny_tickets(id,user_id,event_key,admin_notes) values(gift.id,u,'shop-shiny-ticket','Awarded by Delibird’s Winter Surprise') returning id into ticket;
         insert into public.rf_mail_threads(member_id,subject,source,assigned_staff_id,member_read_at) values(u,'Your Delibird Shiny Ticket','reward',owner_id,null) returning id into thread;
         insert into public.rf_mail_messages(thread_id,sender_id,sender_kind,body) values(thread,null,'system','Delibird delivered a Shiny Ticket! Reply with the Pokémon and exact form you would like. Staff will add your shiny to the Pokémon Challenge.');
         update public.rf_shiny_tickets set shop_mail_thread_id=thread where id=ticket;
         insert into public.rf_special_event_member_notifications(event_key,user_id,notification_type,title,detail,shiny_ticket_id) values('shop-shiny-ticket',u,'shiny_ticket','Delibird Shiny Ticket','Winter Surprise reward. Fulfill via the owner inbox.',ticket);
       end if;
     elsif category not in ('shiny','shiny-caught','shiny-saved') then
       amount:=category::integer; reward:=jsonb_build_object('kind','points','amount',amount);
       if not sim then insert into public.rf_point_transactions(user_id,amount,reason,source_key) values(u,amount,'Delibird’s Winter Surprise','delibird:'||gift.id); end if;
     end if;
     insert into public.rf_delibird_gifts(reading_id,user_id,is_test,reward) values(gift.id,u,sim,reward);
   end if;
 end if;
 select coalesce(jsonb_agg(r.id order by r.created_at,r.id),'[]') into available from public.rf_delibird_readings r where r.user_id=u and r.is_test=sim and r.finished_on between cfg.starts_on and least(cfg.ends_on,today) and (r.standalone or exists(select 1 from public.rf_delibird_sources s where s.reading_id=r.id and s.present)) and not exists(select 1 from public.rf_delibird_gifts g where g.reading_id=r.id);
 select coalesce(jsonb_agg(g.reward||jsonb_build_object('redeemed_at',g.redeemed_at) order by g.redeemed_at desc),'[]') into hist from public.rf_delibird_gifts g where g.user_id=u and g.is_test=sim;
 return jsonb_build_object('visible',true,'test',sim,'owner',owner,'active',cfg.active,'starts_on',cfg.starts_on,'ends_on',cfg.ends_on,'today',today,'fallback_points',cfg.fallback_points,'available',available,'history',hist,'reward',reward);
end $$;
revoke all on function public.rf_delibird_event(text,jsonb) from public,anon;
grant execute on function public.rf_delibird_event(text,jsonb) to authenticated;

-- Protect event shinies even if an older client directly replaces its save.
create function public.rf_delibird_preserve_shinies() returns trigger language plpgsql security definer set search_path='' as $$
declare r record; e jsonb; old_entry jsonb; k text; b jsonb; finished date;
begin
 if new.challenge_key <> 'pokemon-reading-challenge' then return new; end if;
 -- Reject newly introduced future completion dates without breaking legacy saves.
 for r in select x.key,x.value from jsonb_each(coalesce(new.data->'challengeData','{}')) x loop
   old_entry:=coalesce(old.data->'challengeData'->r.key,'{}');
   if r.value->'books' is not distinct from old_entry->'books' then continue; end if;
   for b in select value from jsonb_array_elements(case when jsonb_typeof(r.value->'books')='array' then r.value->'books' else '[]'::jsonb end) loop
     if coalesce(b->>'dateRead','') !~ '^\d{4}-\d{2}-\d{2}$' then continue; end if;
     begin finished:=(b->>'dateRead')::date; exception when others then continue; end;
     if finished>(statement_timestamp() at time zone 'America/Chicago')::date and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(old_entry->'books')='array' then old_entry->'books' else '[]'::jsonb end) o where o.value=b) then raise exception 'Date Read cannot be in the future'; end if;
   end loop;
 end loop;
 for r in select reward from public.rf_delibird_gifts where user_id=new.user_id and not is_test and reward->>'kind'='shiny' loop
   k:=r.reward->>'key'; e:=coalesce(new.data->'challengeData'->k,'{}'); old_entry:=coalesce(old.data->'challengeData'->k,'{}');
   if not coalesce((e->>'shinySaved')::boolean,false) or (coalesce((old_entry->>'shinyCaught')::boolean,false) and not coalesce((e->>'shinyCaught')::boolean,false)) then
     e:=e||jsonb_build_object('shinySaved',true,'shinyCaught',coalesce((r.reward->>'caught')::boolean,false) or coalesce((old_entry->>'shinyCaught')::boolean,false) or coalesce((e->>'shinyCaught')::boolean,false),'shinySavedAt',coalesce(old_entry->>'shinySavedAt',statement_timestamp()::text),'shinyView',coalesce(e->>'shinyView','shiny'));
     new.data:=jsonb_set(new.data,array['challengeData'],coalesce(new.data->'challengeData','{}')||jsonb_build_object(k,e));
   end if;
 end loop;
 return new;
end $$;
revoke all on function public.rf_delibird_preserve_shinies() from public,anon,authenticated;
create trigger rf_delibird_preserve_shinies before insert or update of data on public.challenge_saves for each row execute function public.rf_delibird_preserve_shinies();
commit;
