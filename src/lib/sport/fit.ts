// Small positive-definite normal equations. A diagonal prior keeps role
// mixtures and players who share all their minutes identifiable as a group.
export function solve(matrix: number[][], rhs: number[]) {
  const n = rhs.length;
  const l = matrix.map((row) => row.slice());
  const result = rhs.slice();
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let v = l[i][j];
      for (let k = 0; k < j; k++) v -= l[i][k] * l[j][k];
      l[i][j] = i === j ? Math.sqrt(v) : v / l[j][j];
    }
    for (let j = 0; j < i; j++) result[i] -= l[i][j] * result[j];
    result[i] /= l[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) result[i] -= l[j][i] * result[j];
    result[i] /= l[i][i];
  }
  if (!result.every(Number.isFinite)) throw new Error('Ill-conditioned performance model');
  return result;
}
export function dot(a: readonly number[], b: readonly number[]) {
  return a.reduce((v, x, i) => v + x * b[i], 0);
}
export function square(n: number, prior = 0) {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? prior : 0)));
}
