-- Save the reviewed weekly template alongside the existing Zoe programme.
alter table zoe_beginner_programmes add column if not exists adaptive_plan jsonb;
