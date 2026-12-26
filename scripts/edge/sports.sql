-- Installed atomically by provision.ts. All objects are private to this service.
-- Mirror the publication fence in edition-publication-readiness.ts, including the
-- applied import receipt. A suspended, draft or malformed draw must disappear
-- from matches, player lookups, search, timelines and saved items at once.
create or replace view centrepass_web.editions with (security_barrier=true) as
select c.id, s.slug series, s.name, c.slug, c.season, c.label,
       c."sourceTimezone" zone, r."superShotsEnabled" doubles, s.kind
from public."Competition" c join public."CompetitionSeries" s on c."seriesId"=s.id
left join public."Ruleset" r on r.id=c."rulesetId"
where c."publicationStatus"='PUBLISHED' and nullif(c.slug,'') is not null and s.slug<>''
  and (select count(*) from public."EditionEntry" x where x."competitionId"=c.id and x.status='ACTIVE')>=2
  and exists(select 1 from public."Match" m left join public."Stage" st on st.id=m."stageId"
    where m."competitionId"=c.id and not m."isSimulation" and (st."isPublished" or m."stageId" is null))
  and ((s.slug,c.slug)<>('commonwealth-games-netball','glasgow-2026') or (
    (select count(*) from public."EditionEntry" x where x."competitionId"=c.id and x.status='ACTIVE')=12
    and (select count(*) from public."Match" m where m."competitionId"=c.id and not m."isSimulation")=38
    and (select count(*) from public."MatchSlot" slot join public."Match" m on m.id=slot."matchId"
         where m."competitionId"=c.id and not m."isSimulation")=76
    and (select count(*) from public."Stage" st where st."competitionId"=c.id)=4
    and (select count(*) from public."Stage" st where st."competitionId"=c.id and st."isPublished"
       and (st.slug, st.type::text, st.sequence,
           (select count(*) from public."StageGroup" g where g."stageId"=st.id),
           (select count(*) from public."Match" m where m."stageId"=st.id and not m."isSimulation"))
       in (('pool-stage','POOL',1,2,30), ('classification','CLASSIFICATION',2,0,4),
           ('semi-finals','SEMI_FINALS',3,0,2), ('medal-matches','MEDAL_MATCHES',4,0,2)))=4
    and exists(select 1 from public."ImportRun" i join public."SourceSystem" p on p.id=i."sourceSystemId"
        where i."competitionId"=c.id and p.key='glasgow-2026-public-data'
        and i.status='SUCCEEDED' and not i."dryRun" and i."issueCount"=0)
  ));

create or replace view centrepass_web.fixtures with (security_barrier=true) as
select m.id, e.id edition, m."homeTeamId" home, m."awayTeamId" away,
    m."scheduledAt" at time zone 'UTC' as start, m.status, m."resultQuality" as quality,
    m."currentQuarter" as period, m."currentTime" as clock, m.venue, m.round, m."roundLabel" as label,
    m."finalCode" as final, st.name as stage, st.type as phase, g.name as pool,
    case when m.status in ('LIVE','COMPLETED','DELAYED') and caps ? 'FINAL_SCORE' then m."homeScore" end as hs,
    case when m.status in ('LIVE','COMPLETED','DELAYED') and caps ? 'FINAL_SCORE' then m."awayScore" end as aws,
    m."updatedAt" at time zone 'UTC' as updated, cap.caps,
    coalesce(m."sourceCompetitionId",c."championDataId") feed, m."championDataMatchId" game, cap.edition_partial as "editionPartial"
from public."Match" m join centrepass_web.editions e on e.id=m."competitionId"
join public."Competition" c on c.id=e.id
left join public."Stage" st on st.id=m."stageId" and st."competitionId"=e.id
left join public."StageGroup" g on g.id=m."stageGroupId" and g."stageId"=st.id
cross join lateral (
  select coalesce(jsonb_object_agg(k.capability,k.state) filter(where k.state in ('PARTIAL','AVAILABLE')), '{}') caps,
    jsonb_agg(k.capability order by k.capability) filter(where k.state='PARTIAL' and k."matchId" is null) edition_partial
    from (select distinct on (d.capability) d.capability,d.state,d."matchId" from public."DataCoverage" d
          where d."competitionId"=m."competitionId" and (d."matchId"=m.id or d."matchId" is null)
          order by d.capability, d."matchId" nulls last, d."observedAt" desc, d.id) k
) cap
where not m."isSimulation" and (m."stageId" is null or st."isPublished")
  and (m."homeTeamId" is null or exists (select 1 from public."EditionEntry" x where x."competitionId"=e.id and x."teamId"=m."homeTeamId" and x.status='ACTIVE'))
  and (m."awayTeamId" is null or exists (select 1 from public."EditionEntry" x where x."competitionId"=e.id and x."teamId"=m."awayTeamId" and x.status='ACTIVE'));

-- One read, one consistent snapshot. No provider credentials or ingestion payloads.
create or replace function centrepass_web.directory() returns json
language sql stable security definer set search_path='' as $fn$
with editions as materialized (select * from centrepass_web.editions),
entries as materialized (
  select x.id,x."competitionId" edition,x."teamId" team,g.name pool,x."displayName" label
  from public."EditionEntry" x join editions e on x."competitionId"=e.id
  left join public."StageGroup" g on g.id=x."primaryGroupId"
  where x.status='ACTIVE'
), fixtures as materialized (select * from centrepass_web.fixtures),
teams as (
  select t.id,t.name,t.slug,t.abbreviation,t."logoUrl",t."primaryColor" color,t."championDataTeamId" as "providerId",
    array(select distinct a.alias from public."TeamAlias" a where a."teamId"=t.id and a.alias<>t.name) aliases
  from public."Team" t where t.id in (select team from entries)
), squad as (
  select x.edition,x.team,p.id,p.name,coalesce(r."designatedPosition",p.position) position,
     p."championDataPlayerId" as "providerId",p."photoUrl",p."photoLicense",p."photoCredit",p."photoSourceUrl",p.nationality,p.height,r."isCaptain" captain,
     array(select distinct a.alias from public."PlayerAlias" a where a."playerId"=p.id and a.alias<>p.name) aliases
  from public."RosterMembership" r join entries x on x.id=r."editionEntryId"
  join public."Player" p on p.id=r."playerId" where r.status='ACTIVE'
), standings as (
  select x.edition,x.team, g.name pool, s.rank,s.played,s.wins,s.losses,s.draws,
         s."goalsFor" gf,s."goalsAgainst" ga,s."goalPercentage" pct,s.points
  from public."StageStanding" s join entries x on x.id=s."editionEntryId"
  join public."Stage" st on st.id=s."stageId" and st."competitionId"=x.edition and st."isPublished"
  left join public."StageGroup" g on g.id=s."stageGroupId"
  where st.type in ('REGULAR_SEASON','POOL')
  union all
  select x.edition,x.team, null,s.rank,s.played,s.wins,s.losses,s.draws,
         s."goalsFor",s."goalsAgainst",s."goalPercentage",s.points
  from public."Standing" s join entries x on s."competitionId"=x.edition and s."teamId"=x.team
  where not exists(select 1 from public."StageStanding" a where a."editionEntryId"=x.id)
)
select json_build_object(
  'editions',coalesce((select json_agg(e order by e.season desc, e.kind,e.series) from editions e),'[]'),
  'teams',coalesce((select json_agg(t order by t.name) from teams t),'[]'),
  'entries',coalesce((select json_agg(x order by x.team) from entries x),'[]'),
  'players',coalesce((select json_agg(json_strip_nulls(row_to_json(p)) order by p.name,p.id) from squad p),'[]'),
  'standings',coalesce((select json_agg(s order by s.pool,s.rank) from standings s),'[]'),
  'matches',coalesce((select json_agg(m order by m.start desc,m.id) from fixtures m),'[]')
)
$fn$;

-- The order of these numeric values is the wire contract in sport/data.ts.
-- Preserve all unavailable fields as null. Only official box scores enter totals.
create or replace function centrepass_web.lines(edition_id text default null) returns json
language sql stable security definer set search_path='' as $fn$
with games as materialized (
   select id,caps from centrepass_web.fixtures
    where (edition_id is null or edition=edition_id) and status='COMPLETED'
    and quality in ('OFFICIAL_FINAL','CORRECTED')
), stats as (
  select m.id,
    json_build_array(m.id,f.team_id,p."playerId",p.goals,p.attempts,p.points,
      case when m.caps ? 'SUPER_SHOTS' then p.goal2 end,case when m.caps ? 'SUPER_SHOTS' then p.attempt2 end,
      p."goalAssists",p.intercepts,p.deflections,p.rebounds,p.penalties,p.feeds,p."centrePassReceives",
      p.turnovers,p.gain,p.pickups,case when m.caps ? 'NET_POINTS' then p."netPoints" end,
      p.blocks,p."goalMisses",p."feedWithAttempt",p."contactPenalties",p."obstructionPenalties",
      p."possessionChanges",p."tossUpWin",p."minutesPlayed",p."quartersPlayed",p."secondPhaseReceive",
      p."unforcedTurnovers",p."interceptPassThrown") payload
  from games m join analytics.player_match_fact f on f.match_id=m.id
    join public."PlayerMatchStats" p on p."matchId"=m.id and p."playerId"=f.player_id
  where f.team_id is not null and m.caps ? 'PLAYER_BOX_SCORE'
  union all
  select m.id, json_build_array(m.id,t."teamId",null,t.goals,t."goalAttempts",t.points,
      case when m.caps ? 'SUPER_SHOTS' then t.goal2 end,case when m.caps ? 'SUPER_SHOTS' then t.attempt2 end,
      t."goalAssists",t.intercepts,t.deflections,t.rebounds,t.penalties,t.feeds,t."centrePassReceives",
      t.turnovers,t.gain,t.pickups,case when m.caps ? 'NET_POINTS' then t."netPoints" end,
      t.blocks,t."goalMisses",t."feedWithAttempt",t."contactPenalties",t."obstructionPenalties",
      t."possessionChanges",t."tossUpWin",null,null,null,null,null,
      t."timeInPossession",t."goalsFromCentrePass",t."goalsFromGain",t.timeout)
  from games m join public."TeamMatchStats" t on t."matchId"=m.id where m.caps ? 'TEAM_BOX_SCORE'
)
select coalesce(json_agg(payload order by id),'[]') from stats
$fn$;

create or replace function centrepass_web.timeline(fixture_id text) returns json
language sql stable security definer set search_path='' as $fn$
select json_build_object(
 'quarters',case when m.caps ? 'PERIOD_SCORES' then
    (select json_agg(json_build_array(q.quarter,q."homeScore",q."awayScore") order by q.quarter)
     from public."MatchQuarter" q where q."matchId"=m.id) end,
 'flow',case when m.caps ? 'SCORE_FLOW' then
    (select json_agg(json_build_array(s.period,s."periodSeconds",s."homeScore",s."awayScore",
            s."scorePoints",s."scorerPlayerId",s."scoringTeamId")
       order by s.period,s."periodSeconds",s."homeScore"+s."awayScore")
     from public."ScoreFlow" s where s."matchId"=m.id) end,
 'events',case when m.caps ? 'MATCH_EVENTS' then
    (select json_agg(json_build_array(ev.period,ev."periodSeconds",ev.type,ev."playerId",ev."teamId")
      order by ev.period,ev."periodSeconds",ev.id)
     from public."MatchEvent" ev where ev."matchId"=m.id) end
) from centrepass_web.fixtures m where m.id=fixture_id and m.status in ('LIVE','COMPLETED')
$fn$;
