import { ArrowUpRight } from 'lucide-react';
import { impactTest } from '../lib/sport/impact-evidence';
import { editionTitle, isResult } from '../lib/sport/data';
import { priorMinutes, ratingMinimum } from '../lib/sport/performance';
import { useSite } from './context';
import { EditionMark } from './common';

export function About() {
  const { d, link } = useSite();
  return (
    <div className="stack about">
      <div className="page-heading">
        <h1>About CentrePass</h1>
        <p>An independent guide to netball scores, players and match stats.</p>
      </div>
      <section className="card">
        <h2>What’s covered</h2>
        <p>
          Choose a competition and season before browsing. Each match shows its own source and available
          detail.
        </p>
        <div className="coverage">
          {d.editions.map((e) => {
            const games = d.matches.filter((m) => m.edition === e.id);
            const finished = games.filter(isResult);
            const boxes = finished.filter((m) => m.caps.PLAYER_BOX_SCORE === 'AVAILABLE');
            const leaders = finished.filter((m) => m.caps.PLAYER_BOX_SCORE === 'PARTIAL');
            const totals = d.players.filter((p) => p.edition === e.id && p.nsl?.totals.length);
            const summary = [
              finished.length ? finished.length + ' results' : null,
              boxes.length ? boxes.length + ' player box scores' : null,
              leaders.length ? leaders.length + ' team box scores with match leaders' : null,
              totals.length ? totals.length + ' players with season stats' : null,
              boxes.length
                ? boxes.filter((m) => m.caps.PLUS_MINUS === 'AVAILABLE').length + ' with verified court time'
                : null,
              games.length > finished.length ? games.length - finished.length + ' other fixtures' : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div key={e.id}>
                <a href={link('matches', e)}>
                  <EditionMark e={e} />
                  <span>
                    {editionTitle(e)}
                    <small>{summary}</small>
                  </span>
                </a>
                {e.source && (
                  <a href={e.source} className="more-link" target="_blank" rel="noreferrer">
                    Source
                    <ArrowUpRight size={16} />
                  </a>
                )}
              </div>
            );
          })}
        </div>
        <p>
          Scores and player reports come from published competition data, including Champion Data for Super
          Netball, the ANZ Premiership and international series.
        </p>
        <p>
          The UK{' '}
          <a href="https://www.netballsl.com/fixtures-and-results/?round=2026-round-1&season=2026">
            Netball Super League
          </a>{' '}
          publishes 2026 results, team box scores and match leaders for one-point goals and rebounds. Its{' '}
          <a href="https://www.netballsl.com/statistics/?team=all&position=all&season=2026">player totals</a>{' '}
          cover the regular season. Match pages link to league and club reports, World Netball, the Trinidad
          Guardian, Netball Junkie and Centre Pass Media. Where we checked public broadcasts for scoring, team
          sheets or other figures, timestamps link to the footage. Some replacements appear only in match
          reports.
        </p>
        <p>
          An asterisk marks a figure calculated from published totals when only one answer fits. A dash means
          the figure is unavailable. We show how many points we can trace to individual shooters in each
          match. Even when every point is accounted for, attempts and defensive stats can be incomplete. We
          keep partial match figures separate from season and career totals. UK start times come from{' '}
          <a href="https://www.flashscore.co.uk/netball/united-kingdom/superleague-2026/results/">
            Flashscore
          </a>{' '}
          and club listings.
        </p>
        <p>
          The UK 2027 draw comes from Sky Sports with additional checks against club and venue listings. Times
          marked TBC have conflicting listings and can’t be added to your calendar until confirmed. Scores
          reported only by Sky Sports are provisional and don’t count towards standings or records.
        </p>
        <p>
          Glasgow has results, pools and squad lists. A squad place alone doesn’t prove that a player took the
          court. We leave a position blank when we can’t verify it. For the late change to England’s squad,
          see{' '}
          <a
            href="https://teamengland.org/news/clark-ready-to-seize-her-commonwealth-chance"
            rel="noreferrer"
            target="_blank"
          >
            Team England’s announcement
          </a>
          .
        </p>
        <p>
          We check final scores against team points, player points and the scoring sequence where those
          reports are available. Corrections can change historic results. On match day, live figures are
          provisional and can lag behind the venue.
        </p>
      </section>
      <section className="card">
        <h2>How we count stats</h2>
        <dl className="definitions">
          <div>
            <dt>Goals and points</dt>
            <dd>
              A successful shot counts as one goal. A Super Shot earns two points. The scoreboard and quarter
              totals use points.
            </dd>
          </div>
          <div>
            <dt>Match clock</dt>
            <dd>
              The Power Five covers the last five minutes of each regulation quarter. Ask for the last five
              minutes of a match to see Q4. Timed shooting results use the published clock and count a player
              only when they took an attempt in the selected interval.
            </dd>
          </div>
          <div>
            <dt>Streaks</dt>
            <dd>
              Streaks count consecutive qualifying matches in the selection. A player’s streak uses their
              appearances. A new season starts a new streak.
            </dd>
          </div>
          <div>
            <dt>Accuracy</dt>
            <dd>
              Goals divided by attempts across the selected matches. Accuracy leaderboards usually require ten
              attempts. The active filter shows the minimum.
            </dd>
          </div>
          <div>
            <dt>Appearances</dt>
            <dd>
              A player needs recorded minutes to count as having played. Per-match stats use those
              appearances. Per 60 converts a total to an hour of court time.
            </dd>
          </div>
          <div>
            <dt>Rankings</dt>
            <dd>
              Rankings include published final results and finals. Tied figures share a rank. The Super
              Netball ladder uses regular-season points, and pool standings use pool matches only.
            </dd>
          </div>
          <div>
            <dt>Coverage</dt>
            <dd>
              A dash means the figure is missing or can’t be calculated. Career and all-season queries cover
              the editions listed here. Each competition can support different stats.
            </dd>
          </div>
          <div>
            <dt>Net Points</dt>
            <dd>Champion Data supplies this performance measure. Negative scores are possible.</dd>
          </div>
          <div>
            <dt>Power ratings</dt>
            <dd>
              Teams start each edition at 1,500. The rating changes after each match based on the opponent,
              result and winning margin. League games include a home adjustment. International series and
              tournaments use neutral settings.
            </dd>
          </div>
        </dl>
      </section>
      <PerformanceMethod />
      <section className="card">
        <h2>How answers work</h2>
        <p>
          Ask about a player, team, match or competition. Add a year, a quarter, an opponent or a window such
          as the last three games. If you leave out the competition, we start with the one you’re browsing.
        </p>
        <p>
          CentrePass looks up known names and statistics first. If the wording is unfamiliar, an AI model may
          suggest a matching stat. The app checks that suggestion against the available columns and calculates
          results from the reports. If a question has multiple meanings, check the stat, competition and
          filters above the answer.
        </p>
        <a className="solid" href={link('explore')}>
          Ask CentrePass <ArrowUpRight size={18} />
        </a>
      </section>
      <section className="card" tabIndex={-1} id="privacy">
        <h2>Privacy and reminders</h2>
        <p>
          You can browse and ask questions without an account. If you sign up, CentrePass stores your email,
          optional name and saved selections in Supabase. For password sign-in, we store a password hash.
          If you choose Google, we use your verified email and Google account ID. We don’t keep Google
          access tokens. A secure session cookie keeps you signed in for up to 30 days. Sign out on shared
          devices.
        </p>
        <p>
          Cloudflare serves the site and limits repeated requests. For unfamiliar questions, we replace
          recognised player and team names with generic labels before sending the wording to Cloudflare
          Workers AI. Keep private information out of questions. A shared answer link includes the question
          itself.
        </p>
        <p>
          Reminders are saved to your account. Download the calendar event for a timed alert from your
          calendar app. Check the fixture again if the schedule changes.
        </p>
        <p>
          Club marks and player images belong to their respective owners. Images may load from Netball
          Australia, TheSportsDB or Wikimedia. Where supplied, individual credits and licences appear on
          player profiles.
        </p>
      </section>
    </div>
  );
}

export function PerformanceMethod({ question = false }: { question?: boolean }) {
  return (
    <section className="card performance-guide" id="performance" tabIndex={-1}>
      {question ? <h1>How CentrePass Performance works</h1> : <h2>CentrePass Performance</h2>}
      <p>
        How did a player perform for the positions they played? The benchmark is 50. A higher score means
        stronger recorded contributions for that mix of positions in the same competition.
      </p>
      <p id="impact">
        We renamed the individual rating from CentrePass Impact to CentrePass Performance. The scores are
        unchanged. We’re testing a separate measure of team impact. How much would a club’s scoring margin
        change if a teammate covered the player’s minutes?
      </p>
      <p>
        {impactTest} We used earlier results to forecast games in rounds 5–14 of 2023–26 and checked who
        missed each game afterwards. We’ll keep individual Impact scores private until the model reliably
        improves those forecasts.
      </p>
      <dl className="definitions">
        <div>
          <dt>Time on court</dt>
          <dd>
            We follow starting bibs, substitutions and position switches to the second, including extra time.
            If lineups, times or scoring disagree, the whole match drops out of these calculations. Official
            box scores still show rounded minutes.
          </dd>
        </div>
        <div>
          <dt>Short appearances</dt>
          <dd>
            Players need {ratingMinimum} verified minutes to enter the rankings or set the benchmark. We
            multiply each player’s difference from 50 by minutes ÷ (minutes + {priorMinutes}). At 30 minutes,
            about 11% of the difference counts. At 60 minutes, 20% counts. At {priorMinutes} minutes, half
            counts.
          </dd>
        </div>
        <div>
          <dt>Attack and defence</dt>
          <dd>
            Attack credits points, assists, other feeds and centre pass receives. Misses and turnovers reduce
            it. Defence credits gains and pickups and deducts penalties. Rebounds are split by shooting and
            non-shooting time. We count an intercept within gains and a Super Shot as two points. Zero
            attempts carry no shooting accuracy penalty.
          </dd>
        </div>
        <div>
          <dt>Overall rating</dt>
          <dd>
            We combine the weighted actions before comparing a player’s per-60 rate with the rates expected
            for their time in all seven positions. The comparison is weighted by court time. Each rating is
            capped at three standard deviations either side of the benchmark before the minutes adjustment.
          </dd>
        </div>
        <div>
          <dt>Raw plus-minus</dt>
          <dd>
            Team points scored minus points conceded while on court. A five-minute spell in which the
            opponents score eight unanswered points gives −8. It stays −8 in the match log and never goes into
            the individual rating.
          </dd>
        </div>
        <div>
          <dt>Adjusted plus-minus</dt>
          <dd>
            This experimental estimate measures the scoring margin associated with a player per 60 minutes,
            accounting for clubs, teammates, opponents and home court. Short spells carry less weight. Players
            need 120 verified minutes in at least three matches of a completed league with at least 20
            verified games and four clubs. Lineups that rarely change make individual contributions hard to
            separate.
          </dd>
        </div>
      </dl>
      <p>
        Version 2 uses action weights fitted to 2025 Super Netball quarters and checked against 2026. We chose{' '}
        {priorMinutes} minutes by comparing earlier ratings with later individual performances in 2025. The
        same weights apply to shorter series, where there is less evidence. Neither plus-minus figure changes
        the individual rating. Off-ball work can go unrecorded. Ratings describe past performances and cannot
        tell us what would have happened if someone else had played.
      </p>
    </section>
  );
}
