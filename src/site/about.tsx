import { ArrowUpRight } from 'lucide-react';
import { editionTitle, isResult } from '../lib/sport/data';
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
          Choose a competition and season before browsing. Each match shows its own source and available detail.
        </p>
        <div className="coverage">
          {d.editions.map((e) => {
            const games = d.matches.filter((m) => m.edition === e.id);
            const finished = games.filter(isResult);
            const boxes = finished.filter((m) => m.caps.PLAYER_BOX_SCORE);
            const summary = [
              finished.length ? finished.length + ' results' : null,
              boxes.length ? boxes.length + ' player box scores' : null,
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
          Netball and the international series. Glasgow has results, pools and squad lists. A squad place alone
          doesn’t prove that a player took the court. We leave a position blank when we can’t verify it. For the
          late change to England’s squad, see{' '}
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
          We check final scores against team points, player points and the scoring sequence where those reports
          are available. Corrections can change historic results. On match day, live figures are provisional and
          can lag behind the venue.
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
              A player needs recorded minutes to count as having played. Per-match stats use those appearances.
              Per 60 converts a total to an hour of court time.
            </dd>
          </div>
          <div>
            <dt>Rankings</dt>
            <dd>
              Rankings include published final results and finals. Tied figures share a rank. The Super Netball
              ladder uses regular-season points, and pool standings use pool matches only.
            </dd>
          </div>
          <div>
            <dt>Coverage</dt>
            <dd>
              A dash means the figure is missing or can’t be calculated. Career and all-season queries cover the
              editions listed here. Each competition can support different stats.
            </dd>
          </div>
          <div>
            <dt>Net Points</dt>
            <dd>Champion Data supplies this performance measure. Negative scores are possible.</dd>
          </div>
          <div>
            <dt>CentrePass Impact</dt>
            <dd>
              We compare a player’s per-60 contributions with others in the same position group. Shooting,
              midcourt and defensive roles have different weights. Small samples move closer to the average of
              50. Ratings need at least 30 minutes.
            </dd>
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
      <section className="card">
        <h2>How answers work</h2>
        <p>
          Ask about a player, team, match or competition. Add a year, a quarter, an opponent or a window such as
          the last three games. If you leave out the competition, we start with the one you’re browsing.
        </p>
        <p>
          CentrePass looks up known names and statistics first. If the wording is unfamiliar, an AI model may
          suggest a matching stat. The app checks that suggestion against the available columns and calculates
          results from the reports. If a question has multiple meanings, check the stat, competition and filters
          above the answer.
        </p>
        <a className="solid" href={link('explore')}>
          Ask CentrePass <ArrowUpRight size={18} />
        </a>
      </section>
      <section className="card" tabIndex={-1} id="privacy">
        <h2>Privacy and reminders</h2>
        <p>
          You can browse and ask questions without an account. If you sign up, CentrePass stores your email,
          optional name, password hash and saved selections in Supabase. A secure session cookie keeps you
          signed in for up to 30 days. Sign out on shared devices.
        </p>
        <p>
          Cloudflare serves the site and limits repeated requests. For unfamiliar questions, we replace
          recognised player and team names with generic labels before sending the wording to Cloudflare Workers
          AI. Keep private information out of questions. A shared answer link includes the question itself.
        </p>
        <p>
          Reminders are saved to your account. Download the calendar event for a timed alert from your calendar
          app. Check the fixture again if the schedule changes.
        </p>
        <p>
          Club marks and player images belong to their respective owners. Images may load from Netball
          Australia, TheSportsDB or Wikimedia. Where supplied, individual credits and licences appear on player
          profiles.
        </p>
      </section>
    </div>
  );
}
