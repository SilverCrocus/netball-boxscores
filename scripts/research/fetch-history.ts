import { harvest } from './history';
harvest().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
