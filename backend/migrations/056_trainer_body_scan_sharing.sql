create table trainer_body_scan_shares (
  client_user_id uuid not null references users(id) on delete cascade,
  trainer_id uuid not null references trainers(id) on delete cascade,
  scan_id uuid primary key references body_composition_scans(id) on delete cascade
);

create index trainer_body_scan_shares_client_idx on trainer_body_scan_shares (client_user_id);
create index trainer_body_scan_shares_trainer_idx on trainer_body_scan_shares (trainer_id);

create function revoke_body_scan_share_on_assignment_change() returns trigger
language plpgsql as $$
begin
  delete from trainer_body_scan_shares where client_user_id = new.id;
  return new;
end;
$$;

create trigger revoke_body_scan_share_on_assignment_change
after update of assigned_trainer_id, status, primary_role on users
for each row
when (old.assigned_trainer_id is distinct from new.assigned_trainer_id
  or new.status is distinct from old.status
  or new.primary_role is distinct from old.primary_role)
execute function revoke_body_scan_share_on_assignment_change();
