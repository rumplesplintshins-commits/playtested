-- Reduce routine maintenance-job execution/log volume.
-- Availability and invitation expiry already run on five-minute cadence.
-- Keep the operational settings reproducible after database rebuilds.
do $$
declare
  v_job record;
begin
  for v_job in
    select jobid
    from cron.job
    where jobname in (
      'merge26-tester-availability',
      'playtested-feedback-appeals-expiry',
      'playtested-launch-scheduled-campaigns',
      'playtested-enrol-returning-testers'
    )
  loop
    perform cron.alter_job(v_job.jobid, schedule => '*/5 * * * *');
  end loop;
end;
$$;
