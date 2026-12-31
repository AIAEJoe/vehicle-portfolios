-- NSB Chevrolet's Lifetime Limited Powertrain Warranty: who qualifies (per the dealership, Dec 31 2026).
-- Model year 2018 or newer, under 100,000 miles, any brand except European ones. Keeps every other term as it is.
update public.dealerships set bg_program = bg_program || jsonb_build_object(
  'min_model_year', 2018,
  'max_miles', 100000,
  'excluded_makes', jsonb_build_array('Alfa Romeo', 'Aston Martin', 'Audi', 'Bentley', 'BMW', 'Bugatti', 'Ferrari', 'Fiat', 'Jaguar', 'Lamborghini',
    'Land Rover', 'Lotus', 'Maserati', 'Maybach', 'McLaren', 'Mercedes-Benz', 'MINI', 'Peugeot', 'Polestar', 'Porsche', 'Rolls-Royce', 'Saab',
    'smart', 'Volkswagen', 'Volvo'))
where slug = 'nsbchevy' and bg_program is not null and bg_program->>'name' ilike '%lifetime%';
