-- Named, parameter-only endpoints. The login has no direct table privileges.
-- The browser's random bearer token never reaches Postgres. Only its digest does.
create or replace function centrepass_web.register(email_address text, display_name text, pass text)
returns void language plpgsql security definer set search_path='' as $fn$
begin
  if email_address is null or email_address<>lower(trim(email_address)) or length(email_address)>254
     or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or length(display_name)>100 or display_name ~ '[[:cntrl:]]'
     or pass is null or length(pass)<8 or octet_length(pass)>72 then
    raise exception 'Invalid registration' using errcode='22023';
  end if;
  insert into public."User"(id,email,name,"passwordHash")
  values (gen_random_uuid()::text,email_address,nullif(trim(display_name),''),
          extensions.crypt(pass,extensions.gen_salt('bf',12)))
  on conflict(email) do nothing;
end $fn$;

-- Called only by the definer functions below. Never grant this to the Worker.
create or replace function centrepass_web.start_session(account_id text, handle text)
returns void language sql set search_path='' as $fn$
  delete from public."Session" where "userId"=account_id and expires<now() and "sessionToken" like 'cp2:%';
  insert into public."Session"(id,"userId","sessionToken",expires)
    values(gen_random_uuid()::text,account_id,'cp2:'||handle,now()+interval '30 days');
$fn$;

create or replace function centrepass_web.login(email_address text, pass text, handle text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare account_id text; digest text; actual text;
begin
  if handle is null or handle !~ '^[a-f0-9]{64}$' or pass is null or length(pass) not between 1 and 128 then return false; end if;
  select u.id,u."passwordHash" into account_id,digest from public."User" u where u.email=email_address;
  -- pgcrypto emits 2a, current bcryptjs uses the compatible 2b prefix.
  if left(digest,4)='$2b$' then digest := '$2a$'||substr(digest,5); end if;
  actual := extensions.crypt(pass,coalesce(digest,extensions.gen_salt('bf',12)));
  if digest is null or actual is distinct from digest then return false; end if;
  perform centrepass_web.start_session(account_id,handle);
  return true;
end $fn$;

-- The Worker validates Google's ID token first. A matching email alone never
-- grants access to a password account, even if Google verified the address.
create or replace function centrepass_web.google_login(subject_id text, email_address text, handle text, connect boolean)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare account_id text;
begin
  if handle is null or handle !~ '^[a-f0-9]{64}$' or connect is null
     or subject_id is null or subject_id !~ '^[!-~]{1,255}$'
     or email_address is null or email_address<>lower(trim(email_address)) or length(email_address)>254
     or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Invalid Google sign-in' using errcode='22023';
  end if;
  if connect then
    -- Only the signed-in owner can add a method. Lock the user to serialize
    -- competing link attempts, and never move an existing Google identity.
    select u.id into account_id from public."Session" s join public."User" u on u.id=s."userId"
      where s."sessionToken"='cp2:'||handle and s.expires>now() and lower(u.email)=email_address
        and u."passwordHash" is not null for update of u,s;
    if account_id is null or exists(select from public."Account" where "userId"=account_id and provider='google')
      then return false; end if;
    insert into public."Account"(id,"userId",type,provider,"providerAccountId")
      values(gen_random_uuid()::text,account_id,'oauth','google',subject_id) on conflict do nothing;
    return found;
  end if;

  select "userId" into account_id from public."Account"
    where provider='google' and "providerAccountId"=subject_id;
  if account_id is null then
    if exists(select from public."User" where lower(email)=email_address) then return false; end if;
    insert into public."User"(id,email) values(gen_random_uuid()::text,email_address)
      on conflict(email) do nothing returning id into account_id;
    if account_id is null then return false; end if;
    insert into public."Account"(id,"userId",type,provider,"providerAccountId")
      values(gen_random_uuid()::text,account_id,'oauth','google',subject_id);
  end if;
  perform centrepass_web.start_session(account_id,handle);
  return true;
end $fn$;

-- Edition supplements may contain a match or club without an existing Prisma
-- key. Store just the public provider ID, keeping the original FK tables intact.
create table if not exists centrepass_web.saves(
  account_id text not null references public."User"(id) on delete cascade,
  category text not null check (category in ('favorites','reminders','teams')),
  subject_id text not null check (subject_id ~ '^(cd|squad)-[0-9]{1,12}$'),
  primary key(account_id,category,subject_id)
);
alter table centrepass_web.saves enable row level security;
create or replace function centrepass_web.account(handle text, action text default 'read',
  subject text default null, active boolean default null)
returns json language plpgsql security definer set search_path='' as $fn$
declare uid text; token text;
begin
  if handle is null or handle !~ '^[a-f0-9]{64}$' then return null; end if;
  token := 'cp2:'||handle;
  select "userId" into uid from public."Session" where "sessionToken"=token and expires>now() for update;
  if uid is null then return null; end if;
  if action='logout' then
    delete from public."Session" where "sessionToken"=token;
    return null;
  elsif action<>'read' then
    if subject is null or active is null then raise exception 'Missing preference' using errcode='22023'; end if;
    if (action='teams' and subject ~ '^squad-[0-9]{1,12}$')
      or (action in ('reminders','favorites') and subject ~ '^cd-[0-9]{1,12}$') then
      if active then
        insert into centrepass_web.saves(account_id,category,subject_id) values(uid,action,subject)
          on conflict do nothing;
      else
        delete from centrepass_web.saves where account_id=uid and category=action and subject_id=subject;
      end if;
    elsif action='teams' then
      if active then
        if not exists(select from public."EditionEntry" x join centrepass_web.editions e on e.id=x."competitionId"
                      where x."teamId"=subject and x.status='ACTIVE') then
          raise exception 'Unknown team' using errcode='22023';
        end if;
        insert into public."UserTeam"("userId","teamId") values(uid,subject) on conflict do nothing;
      else delete from public."UserTeam" where "userId"=uid and "teamId"=subject; end if;
    elsif action in ('favorites','reminders') then
      if active and not exists(select from centrepass_web.fixtures m where m.id=subject
            and (action='favorites' or (m.status='SCHEDULED' and m.start>now()))) then
        raise exception 'Unavailable match' using errcode='22023';
      end if;
      if action='favorites' then
        if active then insert into public."UserFavorite"("userId","matchId") values(uid,subject) on conflict do nothing;
        else delete from public."UserFavorite" where "userId"=uid and "matchId"=subject; end if;
      else
        if active then insert into public."UserReminder"("userId","matchId") values(uid,subject) on conflict do nothing;
        else delete from public."UserReminder" where "userId"=uid and "matchId"=subject; end if;
      end if;
    else raise exception 'Unknown action' using errcode='22023'; end if;
  end if;
  return (select json_build_object('id',u.id,'name',u.name,'email',u.email,
    'googleLinked',exists(select from public."Account" where "userId"=u.id and provider='google'),
    'teams',array(select distinct t."teamId" from public."UserTeam" t
        join public."EditionEntry" x on x."teamId"=t."teamId" and x.status='ACTIVE'
        join centrepass_web.editions e on e.id=x."competitionId" where t."userId"=uid
        union select subject_id from centrepass_web.saves where account_id=uid and category='teams'),
    'favorites',array(select f."matchId" from public."UserFavorite" f
        join centrepass_web.fixtures m on m.id=f."matchId" where f."userId"=uid
        union select subject_id from centrepass_web.saves where account_id=uid and category='favorites'),
    'reminders',array(select r."matchId" from public."UserReminder" r
        join centrepass_web.fixtures m on m.id=r."matchId" where r."userId"=uid and m.start>now()
        union select subject_id from centrepass_web.saves where account_id=uid and category='reminders'))
    from public."User" u where u.id=uid);
end $fn$;

-- A single UTC counter caps fallback inference across ALL Cloudflare locations.
-- No question, session, email or IP address is stored here.
create table if not exists centrepass_web.allowance(
  singleton boolean primary key default true check (singleton),
  day date not null, used integer not null
);
alter table centrepass_web.allowance enable row level security;
create or replace function centrepass_web.take_inference()
returns boolean language sql security definer set search_path='' as $fn$
  with spent as (
    insert into centrepass_web.allowance as a(singleton,day,used)
      values(true, (now() at time zone 'UTC')::date,1)
    on conflict(singleton) do update set day=excluded.day,
      used=case when a.day=excluded.day then a.used+1 else 1 end
    where a.day<>excluded.day or a.used<200
    returning 1
  ) select exists(select from spent)
$fn$;
