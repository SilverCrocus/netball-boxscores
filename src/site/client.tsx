import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './app';
import type { Directory } from '../lib/sport/data';
import './site.css';
import './details.css';
import './people.css';
import './match.css';

const root = document.getElementById('app')!;
const seed = document.getElementById('score-data');
if (seed) {
  const data = JSON.parse(seed.textContent!) as Directory;
  seed.remove();
  hydrateRoot(
    root,
    <App
      initial={data}
      path={location.pathname + location.search}
      googleEnabled={root.hasAttribute('data-google')}
    />,
  );
} else {
  const ui = createRoot(root);
  fetch('/api/directory')
    .then((r) => {
      if (!r.ok) throw new Error();
      return r.json();
    })
    .then((d) => ui.render(<App initial={d} path={location.pathname + location.search} />))
    .catch(() =>
      ui.render(
        <main className="shell">
          <h1>Scores temporarily unavailable</h1>
          <a className="outline" href="/">
            Try again
          </a>
        </main>,
      ),
    );
}
