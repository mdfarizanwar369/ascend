create table owner_barcode_labels (
  user_id uuid not null references users(id) on delete cascade,
  barcode text not null check (barcode ~ '^[0-9]{14}$'),
  name text not null check (char_length(btrim(name)) between 1 and 180),
  basis_amount numeric(8, 3) not null check (basis_amount between 0.1 and 2000),
  basis_unit text not null check (basis_unit in ('g', 'ml', 'serving')),
  calories numeric(9, 3) not null check (calories between 0 and 20000),
  protein_g numeric(8, 3) not null check (protein_g between 0 and 2000),
  carbs_g numeric(8, 3) not null check (carbs_g between 0 and 2000),
  fat_g numeric(8, 3) not null check (fat_g between 0 and 2000),
  updated_at timestamptz not null default now(),
  primary key (user_id, barcode),
  check (basis_unit != 'serving' or basis_amount = 1)
);
