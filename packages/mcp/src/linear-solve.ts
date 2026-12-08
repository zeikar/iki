/**
 * Solve the square system held in the augmented rows `[A | B]` (A `size` x
 * `size`, B any number of columns) by Gauss-Jordan elimination with partial
 * pivoting, in place: returns X with A X = B, one row per unknown. A must
 * be non-singular; the callers' normal equations are (a ridge, or enough
 * distinct points).
 */
export function solveAugmented(m: number[][], size: number): number[][] {
  for (let col = 0; col < size; col++) {
    let pivot = col;
    for (let r = col + 1; r < size; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < size; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let k = col; k < m[r].length; k++) m[r][k] -= f * m[col][k];
    }
  }
  return m.map((row, j) => row.slice(size).map((b) => b / row[j]));
}
