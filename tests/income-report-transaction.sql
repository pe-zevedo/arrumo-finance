begin;
do $$
declare
  owner_id constant uuid := '00000000-0000-0000-0000-000000000000';
  test_week constant date := '2099-12-27';
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  commit_id uuid := gen_random_uuid();
  normal jsonb;
  rescan jsonb;
  retry jsonb;
  entries jsonb;
begin
  if exists(select 1 from income_reports where user_id=owner_id and week_start=test_week)
    or exists(select 1 from rescan_income_reports where user_id=owner_id and week_start=test_week) then raise exception 'Test date in use'; end if;
  entries := jsonb_build_array(jsonb_build_object('id',first_id,'name','Transaction test','titheCents',1000,'faithPromiseCents',2000,'firstfruitsCents',3000,'paymentType','Espécie'));
  normal := save_income_report(owner_id,false,test_week,entries,400,'Treasurer','Presbyter',null,commit_id,'test.xlsx','test/normal.xlsx');
  rescan := save_income_report(owner_id,true,test_week,entries,800,'Rescan treasurer','Rescan presbyter',null,gen_random_uuid(),'test.xlsx','test/rescan.xlsx');
  if normal->>'id' = rescan->>'id' then raise exception 'Modes share report IDs'; end if;
  retry := save_income_report(owner_id,false,test_week,entries,400,'Treasurer','Presbyter',null,commit_id,'test.xlsx','test/normal.xlsx');
  if retry->>'revision' <> normal->>'revision' then raise exception 'Retry duplicated the commit'; end if;
  if (normal->>'deposit_cash_cents')::bigint <> 6400 then raise exception 'Initial deposit baseline incorrect'; end if;
  update income_reports set sync_pending=false where id=(normal->>'id')::uuid;
  insert into income_evidence(user_id,week_start,month_key,contributor_name,file_name,onedrive_item_id,onedrive_path,entry_id)
    values(owner_id,test_week,'2099-12','Transaction test','test.jpg','test-file','2099-12/test.jpg',first_id);
  entries := jsonb_build_array(jsonb_build_object('id',second_id,'name','Manual addition','titheCents',1200,'faithPromiseCents',0,'firstfruitsCents',100,'paymentType','Mbway'));
  normal := save_income_report(owner_id,false,test_week,entries,500,'New treasurer','Presbyter',1,gen_random_uuid(),'test.xlsx','test/normal-2.xlsx');
  if (normal->>'deposit_cash_cents')::bigint <> 6400 then raise exception 'Edit changed expected deposit'; end if;
  if not exists(select 1 from income_evidence where user_id=owner_id and entry_id=first_id and pending_delete) then raise exception 'Photo deletion not queued'; end if;
  if not exists(select 1 from rescan_income_entries where user_id=owner_id and id=first_id and amount_cents=6000) then raise exception 'Normal edit modified Re-scan'; end if;
  begin
    perform save_income_report(owner_id,false,test_week,entries,500,'','',1,gen_random_uuid(),'test.xlsx','test/conflict.xlsx');
    raise exception 'Stale edit was accepted';
  exception when others then
    if sqlerrm = 'Stale edit was accepted' then raise; end if;
  end;
end $$;
rollback;
