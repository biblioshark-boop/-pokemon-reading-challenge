-- Apply after delibird-winter-surprise.sql. Preserve all other reward logic.
-- 500: 44%, 1000: 30%, 5000: 15%, shiny: 6%, 10000: 3%, ticket: 2%.
do $migration$
declare
  definition text := pg_get_functiondef('public.rf_delibird_event(text,jsonb)'::regprocedure);
  old_odds text := $odds$category:=case when roll<40 then '500' when roll<70 then '1000' when roll<85 then '5000' when roll<95 then 'shiny' when roll<98 then '10000' else 'ticket' end;$odds$;
  new_odds text := $odds$category:=case when roll<44 then '500' when roll<74 then '1000' when roll<89 then '5000' when roll<95 then 'shiny' when roll<98 then '10000' else 'ticket' end;$odds$;
begin
  if strpos(definition,new_odds)>0 then return; end if;
  if length(definition)-length(replace(definition,old_odds,''))<>length(old_odds) then
    raise exception 'Unexpected Delibird reward definition; refusing to change it';
  end if;
  execute replace(definition,old_odds,new_odds);
end
$migration$;
