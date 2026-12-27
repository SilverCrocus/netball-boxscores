import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { bibs, sumTimes } from '../lib/sport/court';
import { elapsed } from '../lib/sport/game';
import {
  priorMinutes,
  ratingMinimum,
  teamMinimum,
  teamGames,
  type PerformanceResult,
} from '../lib/sport/performance';
import { positionWords } from '../lib/sport/language';
import { show } from '../lib/sport/metrics';
import { useSite } from './context';

function duration(seconds: number) {
  const s = seconds % 60;
  return Math.floor(seconds / 60) + ' min' + (s ? ' ' + s + ' sec' : '');
}
export function signed(n: number | null | undefined) {
  return n == null ? '–' : (n > 0 ? '+' : '') + show(n, undefined, 2);
}
export function ScoreLine({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  const start = Math.min(50, value);
  return (
    <div className={'performance-score' + (highlight ? ' primary-score' : '')}>
      <span>{label}</span>
      <span className="performance-track" aria-hidden="true">
        <i style={{ left: (start - 20) / 0.6 + '%', width: Math.abs(value - 50) / 0.6 + '%' }} />
      </span>
      <b>{value.toFixed(2)}</b>
    </div>
  );
}
export function PerformancePanel({
  result,
  appearances,
}: {
  result?: PerformanceResult;
  appearances: number;
}) {
  const { link, e } = useSite();
  const rated = result?.performance != null;
  const seconds = result ? sumTimes(result.seconds) : 0;
  const breakdown = (result?.seconds ?? [])
    .map((n, i) => ({ bib: bibs[i], n }))
    .filter((b) => b.n)
    .sort((a, b) => b.n - a.n);
  const small = result && result.minutes < teamMinimum;
  return (
    <section className="card performance-panel" aria-label="CentrePass Performance">
      <div className="toolbar">
        <h2>CentrePass Performance</h2>
        <a className="more-link" href={link('rankings') + '?stat=performance'}>
          Rankings <ArrowUpRight size={17} />
        </a>
      </div>
      {!result ? (
        <p className="caption">
          No verified court time for these appearances. Other match stats are still available.
        </p>
      ) : (
        <>
          <div className="performance-columns">
            <div>
              {rated ? (
                <div className="performance-scores">
                  <ScoreLine label="Overall" value={result.performance!} highlight />
                  <ScoreLine label="Attack" value={result.attackRating!} />
                  <ScoreLine label="Defence" value={result.defenceRating!} />
                  <p className="performance-hint">
                    #{result.rank} of {result.eligible} overall · 50 is the position benchmark
                  </p>
                </div>
              ) : (
                <>
                  <h3>Building a rating</h3>
                  <p className="performance-empty">
                    {elapsed(seconds)} <small>of {ratingMinimum} min</small>
                  </p>
                  <progress
                    aria-label="Court time towards a rating"
                    max={ratingMinimum * 60}
                    value={seconds}
                  />
                  <p className="performance-hint">
                    {duration(ratingMinimum * 60 - seconds)} more verified play needed.
                  </p>
                </>
              )}
            </div>
            <div className="performance-time">
              <h3>Time by position</h3>
              <div className="bib-bar" aria-hidden="true">
                {breakdown.map(({ bib, n }) => (
                  <i key={bib} style={{ width: (n / seconds) * 100 + '%' }} />
                ))}
              </div>
              <dl className="bib-key">
                {breakdown.map(({ bib, n }) => (
                  <div key={bib}>
                    <dt title={positionWords[bib]}>{bib}</dt>
                    <dd>{elapsed(n)}</dd>
                  </div>
                ))}
              </dl>
              <p className="performance-hint">
                {duration(seconds)} · {result.games}
                {result.games < appearances ? ' of ' + appearances : ''}{' '}
                {appearances === 1 ? 'match' : 'matches'}
                {small ? ' · Small sample' : ''}
              </p>
            </div>
            <div className="performance-team">
              <h3>Team scoring</h3>
              <dl>
                <div>
                  <dt>Raw +/−</dt>
                  <dd>{signed(result.raw)}</dd>
                </div>
                <div>
                  <dt>Adjusted / 60</dt>
                  <dd>{signed(result.adjusted)}</dd>
                </div>
              </dl>
              <p className="performance-hint">
                {result.adjusted != null
                  ? 'Adjusted for teammates and opponents. Experimental estimate.'
                  : e.kind !== 'LEAGUE'
                    ? 'Adjusted estimates need a longer competition.'
                    : result.minutes < teamMinimum || result.games < teamGames
                      ? 'An estimate needs ' + teamMinimum + ' minutes and ' + teamGames + ' matches.'
                      : 'No adjusted estimate for this season yet.'}
              </p>
            </div>
          </div>
          <details className="performance-explainer">
            <summary>
              How court time affects this rating <ChevronDown size={16} />
            </summary>
            <p>
              {rated
                ? 'After ' +
                  duration(seconds) +
                  ' on court, ' +
                  Math.round(result.weight * 100) +
                  '% of the difference from the position benchmark counts towards this rating.'
                : 'We wait for ' + ratingMinimum + ' minutes of verified play before ranking a player.'}{' '}
              Each position counts in proportion to time played there. At {priorMinutes} minutes, half the
              difference counts.
            </p>
            {rated && result.gap != null && (
              <p>
                Before adjusting for court time, this player’s overall score was{' '}
                {(50 + result.gap).toFixed(2)}. Moving it towards 50 gives{' '}
                <strong>{result.performance!.toFixed(2)}</strong>.
              </p>
            )}
            <p>
              Raw plus-minus counts the team’s points scored minus points conceded while on court. A short
              scoring run can change it quickly. Neither plus-minus figure goes into the individual rating.
              {result.games < appearances
                ? ' Matches with incomplete or inconsistent lineup data are excluded from this panel.'
                : ''}{' '}
              <a className="text-link" href="/about#performance">
                Full method
              </a>
            </p>
          </details>
        </>
      )}
    </section>
  );
}
