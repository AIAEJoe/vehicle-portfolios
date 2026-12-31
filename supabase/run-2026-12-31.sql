-- Warranty program eligibility (Dec 2026): the dealership sets who qualifies — oldest model year, a mileage the car
-- must be under, and brands that aren't covered — and applying the program skips cars that don't qualify, so a
-- Buyers Guide can't promise a warranty the dealership doesn't offer on that car. Safe to run more than once.
--
-- bg_program gains: "min_model_year": 2018, "max_miles": 100000, "excluded_makes": ["Audi", "BMW", ...]

create or replace function public.vp_make_key(m text) returns text
language sql immutable set search_path = public as $$
  select case k when 'mercedes' then 'mercedesbenz' when 'benz' then 'mercedesbenz' when 'mercedesamg' then 'mercedesbenz'
    when 'vw' then 'volkswagen' when 'rangerover' then 'landrover' else k end
  from (select regexp_replace(lower(coalesce(m, '')), '[^a-z0-9]', '', 'g') as k) x $$;

/** Does this car qualify under the program's rules? True when the program has no rules. */
create or replace function public.vp_program_eligible(p jsonb, v_year int, v_mileage int, v_make text) returns boolean
language sql immutable set search_path = public as $$
  select (p->'min_model_year' is null or jsonb_typeof(p->'min_model_year') = 'null' or (v_year is not null and v_year >= (p->>'min_model_year')::int))
     and (p->'max_miles' is null or jsonb_typeof(p->'max_miles') = 'null' or (v_mileage is not null and v_mileage < (p->>'max_miles')::int))
     and not exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(p->'excluded_makes') = 'array' then p->'excluded_makes' else '[]'::jsonb end) e
                     where public.vp_make_key(e) = public.vp_make_key(v_make)) $$;

create or replace function public.vp_bg_program_validate() returns trigger
language plpgsql as $$
declare
  p jsonb := new.bg_program;
  s jsonb;
begin
  if p is null or (tg_op = 'UPDATE' and p is not distinct from old.bg_program) then return new; end if;
  if auth.uid() is not null and not public.vp_is_admin(new.id) then
    raise exception 'Only dealership admins can change the warranty program';
  end if;
  if coalesce(btrim(p->>'name'), '') = '' then raise exception 'Name the warranty program'; end if;
  if coalesce(btrim(p->>'match'), '') = '' then raise exception 'Enter the words to look for in vehicle descriptions'; end if;
  if jsonb_typeof(p->'labor_pct') is distinct from 'number' or jsonb_typeof(p->'parts_pct') is distinct from 'number'
     or (p->>'labor_pct')::numeric not between 0 and 100 or (p->>'parts_pct')::numeric not between 0 and 100 then
    raise exception 'Enter the %% of labor and parts the dealer pays (0 to 100)';
  end if;
  if jsonb_typeof(p->'systems') is distinct from 'array' or jsonb_array_length(p->'systems') = 0 then
    raise exception 'List at least one covered system';
  end if;
  for s in select * from jsonb_array_elements(p->'systems') loop
    if coalesce(btrim(s->>'system'), '') = '' or coalesce(btrim(s->>'duration'), '') = '' then
      raise exception 'Every covered system needs a name and a duration';
    end if;
    if public.vp_bg_shorthand(s->>'system') then
      raise exception 'Name each covered system specifically. Shorthand like "drive train" or "power train" is not allowed (16 CFR 455.2)';
    end if;
  end loop;
  if coalesce(jsonb_typeof(p->'min_model_year'), 'null') not in ('null', 'number') or (p->>'min_model_year')::numeric not between 1980 and 2100 then
    raise exception 'Enter the oldest model year covered as a year, like 2018';
  end if;
  if coalesce(jsonb_typeof(p->'max_miles'), 'null') not in ('null', 'number') or (p->>'max_miles')::numeric <= 0 then
    raise exception 'Enter the mileage limit as a number, like 100000';
  end if;
  if coalesce(jsonb_typeof(p->'excluded_makes'), 'null') not in ('null', 'array') then
    raise exception 'List the brands that aren''t covered';
  end if;
  return new;
end $$;

create or replace function public.vp_apply_bg_program(p_vehicle_ids uuid[])
returns int
language plpgsql security invoker set search_path = public as $$
declare
  d uuid;
  p jsonb;
  n int;
begin
  select v.dealership_id into d from public.vehicles v where v.id = any(p_vehicle_ids) limit 1;
  if d is null then return 0; end if;
  if (select count(distinct v.dealership_id) from public.vehicles v where v.id = any(p_vehicle_ids)) > 1 then
    raise exception 'Apply the program one dealership at a time';
  end if;
  if not public.vp_is_admin(d) then raise exception 'Only dealership admins can apply a warranty program'; end if;
  select bg_program into p from public.dealerships where id = d;
  if p is null then raise exception 'Set up the warranty program in Settings first'; end if;
  update public.vehicles v set
    bg_warranty = 'dealer_warranty', bg_warranty_type = 'limited',
    bg_labor_pct = (p->>'labor_pct')::int, bg_parts_pct = (p->>'parts_pct')::int,
    bg_deductible = nullif(btrim(p->>'deductible'), ''), bg_systems = p->'systems',
    bg_program = p->>'name'
  where v.id = any(p_vehicle_ids) and v.dealership_id = d and v.condition in ('used', 'certified')
    and public.vp_program_eligible(p, v.year, v.mileage, v.make);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.vp_apply_bg_program(uuid[]) from public, anon;
grant execute on function public.vp_apply_bg_program(uuid[]) to authenticated;

-- NSB Chevrolet's Lifetime Limited Powertrain Warranty: who qualifies (per the dealership, Dec 31 2026).
-- Model year 2018 or newer, under 100,000 miles, any brand except European ones. Keeps every other term as it is.
update public.dealerships set bg_program = bg_program || jsonb_build_object(
  'min_model_year', 2018,
  'max_miles', 100000,
  'excluded_makes', jsonb_build_array('Alfa Romeo', 'Aston Martin', 'Audi', 'Bentley', 'BMW', 'Bugatti', 'Ferrari', 'Fiat', 'Jaguar', 'Lamborghini',
    'Land Rover', 'Lotus', 'Maserati', 'Maybach', 'McLaren', 'Mercedes-Benz', 'MINI', 'Peugeot', 'Polestar', 'Porsche', 'Rolls-Royce', 'Saab',
    'smart', 'Volkswagen', 'Volvo'))
where slug = 'nsbchevy' and bg_program is not null and bg_program->>'name' ilike '%lifetime%';
