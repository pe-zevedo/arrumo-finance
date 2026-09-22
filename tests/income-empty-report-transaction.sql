begin;
do $$
declare
  owner_id constant uuid := '00000000-0000-0000-0000-000000000000';
  mode boolean;
  offering bigint;
  week date;
  prefix text;
  saved jsonb;
  retried jsonb;
  commit_id uuid;
  row_count bigint;
begin
  foreach mode in array array[false, true] loop
    prefix := case when mode then 'rescan_income_' else 'income_' end;
    foreach offering in array array[0::bigint, 1250::bigint] loop
      week := case when offering = 0 then date '2099-12-13' else date '2099-12-20' end;
      execute format('select count(*) from %I where user_id=$1 and week_start=$2', prefix || 'reports')
        into row_count using owner_id, week;
      if row_count <> 0 then raise exception 'Test date in use'; end if;
      commit_id := gen_random_uuid();
      saved := save_income_report(owner_id, mode, week, '[]', offering,
        'Empty report treasurer', 'Empty report presbyter', null, commit_id, 'test.xlsx', 'test/empty.xlsx');
      if saved->'entries_snapshot' <> '[]'::jsonb then raise exception 'Empty entries were changed'; end if;
      if (saved->>'offering_cents')::bigint <> offering then raise exception 'Alcadas value was changed'; end if;
      if (saved->>'deposit_cash_cents')::bigint <> offering then raise exception 'Empty report deposit incorrect'; end if;
      if saved->>'treasurer_name' <> 'Empty report treasurer' or saved->>'presbyter_name' <> 'Empty report presbyter' then
        raise exception 'Responsible names not retained';
      end if;
      execute format('select count(*) from %I where user_id=$1 and week_start=$2', prefix || 'entries')
        into row_count using owner_id, week;
      if row_count <> 0 then raise exception 'Empty report created contribution entries'; end if;
      execute format('select count(*) from %I where user_id=$1 and week_start=$2', prefix || 'evidence')
        into row_count using owner_id, week;
      if row_count <> 0 then raise exception 'Empty report created photo records'; end if;
      retried := save_income_report(owner_id, mode, week, '[]', offering,
        'Empty report treasurer', 'Empty report presbyter', null, commit_id, 'test.xlsx', 'test/empty.xlsx');
      if retried <> saved then raise exception 'Retry did not reuse the saved report'; end if;
    end loop;
  end loop;
end $$;
rollback;
