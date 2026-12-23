-- Starts the GitHub workflow "Daily NAV Refresh" at 12:30 am IST every day.
-- Run it in Supabase's SQL Editor. Running it again replaces the timer, it never adds a second one.
-- It needs a GitHub token in Vault, called github_nav_refresh_token. The README says how to make it.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'nav-refresh',
  '0 19 * * *', -- 19:00 UTC = 12:30 am IST
  $job$
  select net.http_post(
    url := 'https://api.github.com/repos/YashRohan01/Portfolio-Analyser/actions/workflows/daily-nav-refresh.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_nav_refresh_token'),
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'User-Agent', 'kosh-nav-refresh',
      'X-GitHub-Api-Version', '2022-11-28'
    ),
    timeout_milliseconds := 30000
  )
  $job$
);

-- To try it at once:
--   do $$ begin execute (select command from cron.job where jobname = 'nav-refresh'); end $$;
-- A few seconds later this shows GitHub's answer. A status in the 200s means the workflow has started:
--   select created, status_code, error_msg, content from net._http_response order by created desc limit 1;
-- To stop the timer:
--   select cron.unschedule('nav-refresh');
