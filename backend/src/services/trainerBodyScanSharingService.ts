import { isAscendNativeUserAgent, supportsAscendIosCycle, type TrainerBodyScanSharing, type TrainerBodyScanSummary } from "@ascend/shared";
import type { Request } from "express";
import { env } from "../config/env";
import { query } from "../db/pool";
import { isIosNativeRequest } from "./appEdition";

export function worksheetBodyScanSharingAvailable(req: Pick<Request, "get">) {
  const userAgent = req.get("User-Agent") ?? "";
  const native = isIosNativeRequest(req) || isAscendNativeUserAgent(userAgent);
  return env.TRAINER_SESSION_CAPTURE_V1 && (!native || (env.BODY_SCAN_WORKSHEET_IOS_V1 && supportsAscendIosCycle(userAgent)));
}

export async function getTrainerBodyScanSharing(clientId: string): Promise<TrainerBodyScanSharing> {
  const { rows } = await query<{
    trainer_id: string;
    trainer_name: string;
    scan_id: string | null;
    scan_date: string | null;
    shared: boolean;
  }>(`
    select t.id as trainer_id, trainer.full_name as trainer_name,
      scan.id as scan_id, scan.scan_date::text, share.scan_id is not null as shared
    from users client
    join trainers t on t.id = client.assigned_trainer_id and t.status = 'active'
    join users trainer on trainer.id = t.user_id and trainer.status = 'active'
    left join body_composition_scans scan on scan.user_id = client.id and scan.user_confirmed
      and num_nonnulls(scan.weight_kg, scan.body_fat_percent, scan.skeletal_muscle_mass_kg) > 0
    left join trainer_body_scan_shares share on share.scan_id = scan.id and share.client_user_id = client.id and share.trainer_id = t.id
    where client.id = $1 and client.primary_role = 'client' and client.status = 'active'
    order by scan.scan_date desc nulls last, scan.created_at desc, scan.id desc
  `, [clientId]);
  const trainer = rows[0];
  return {
    trainer: trainer ? { id: trainer.trainer_id, name: trainer.trainer_name } : null,
    scans: rows.flatMap(({ scan_id, scan_date, shared }) => scan_id && scan_date ? [{ id: scan_id, date: scan_date, shared }] : [])
  };
}

export async function shareBodyScanWithTrainer(clientId: string, scanId: string, trainerId: string) {
  // Assignment changes take the same client lock and revoke the previous grant.
  const { rows } = await query<{ scan_id: string }>(`
    with approved_scan as (
      select client.id as client_id, scan.id
      from users client
      join trainers t on t.id = client.assigned_trainer_id and t.status = 'active'
      join users trainer on trainer.id = t.user_id and trainer.status = 'active'
      join body_composition_scans scan on scan.id = $2 and scan.user_id = client.id and scan.user_confirmed
      where client.id = $1 and client.assigned_trainer_id = $3
        and client.primary_role = 'client' and client.status = 'active'
        and num_nonnulls(scan.weight_kg, scan.body_fat_percent, scan.skeletal_muscle_mass_kg) > 0
      for update of client
    )
    insert into trainer_body_scan_shares (client_user_id, scan_id, trainer_id)
    select client_id, id, $3 from approved_scan
    on conflict (scan_id) do update set trainer_id = excluded.trainer_id
    where trainer_body_scan_shares.client_user_id = excluded.client_user_id
    returning scan_id
  `, [clientId, scanId, trainerId]);
  return rows.length > 0;
}

export async function stopSharingBodyScan(clientId: string, scanId: string) {
  await query("delete from trainer_body_scan_shares where client_user_id = $1 and scan_id = $2", [clientId, scanId]);
}

export async function getWorksheetBodyScanSummaries(clientId: string, trainerUserId: string): Promise<TrainerBodyScanSummary[]> {
  const { rows } = await query<TrainerBodyScanSummary>(`
    select scan.scan_date::text as "scanDate", scan.weight_kg::float8 as "weightKg",
      scan.body_fat_percent::float8 as "bodyFatPercent", scan.skeletal_muscle_mass_kg::float8 as "skeletalMuscleMassKg"
    from trainer_body_scan_shares share
    join users client on client.id = share.client_user_id and client.assigned_trainer_id = share.trainer_id
      and client.primary_role = 'client' and client.status = 'active'
    join trainers t on t.id = share.trainer_id and t.user_id = $2 and t.status = 'active'
    join users trainer on trainer.id = t.user_id and trainer.status = 'active'
    join body_composition_scans scan on scan.id = share.scan_id and scan.user_id = client.id and scan.user_confirmed
    where client.id = $1
    order by scan.scan_date desc, scan.created_at desc, scan.id desc
    limit 2
  `, [clientId, trainerUserId]);
  return rows;
}
