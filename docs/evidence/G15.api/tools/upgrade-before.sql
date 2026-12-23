-- The state AI-3 leaves behind: two accounts, a test-list entry and analyses in each allowance state. Synthetic rows only.
insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at) values
 ('aaaaaaaa-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','upgrade-tester@example.test',now()),
 ('aaaaaaaa-0000-4000-8000-000000000002','00000000-0000-0000-0000-000000000000','authenticated','authenticated','upgrade-other@example.test',now());
insert into public.profiles(id,display_name,date_of_birth,status,terms_version,privacy_version) values
 ('aaaaaaaa-0000-4000-8000-000000000001','Upgrade tester','1990-01-01','active','1','1'),
 ('aaaaaaaa-0000-4000-8000-000000000002','Upgrade other','1990-01-01','active','1','1');
insert into private.ai_testers(user_id) values('aaaaaaaa-0000-4000-8000-000000000001');
-- The jobs behind the analyses are not what is migrated, so their foreign key is skipped.
set session_replication_role=replica;
insert into private.ai_analyses(id,owner_id,job_id,operation_id,request_hash,kind,meal_date,category,timezone,status,usage_day,
  dispatch_id,dispatched_at,allowance,deadline)
select ('bbbbbbbb-0000-4000-8000-00000000000'||n)::uuid,'aaaaaaaa-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),
  'h',kind,current_date,'lunch','UTC',status,(now() at time zone 'utc')::date-back,gen_random_uuid(),
  case when sent then now() end,allowance,now()+interval '1 hour'
from (values
  (1,'text','queued',0,false,'reserved'),
  (2,'text','processing',0,true,'consumed'),
  (3,'photo','ready',1,true,'consumed'),
  (4,'text','failed',0,true,'released'),
  (5,'text','cancelled',0,false,'released')) v(n,kind,status,back,sent,allowance);
