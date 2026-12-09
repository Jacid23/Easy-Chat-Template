export interface DiffLine {
  kind: "same" | "add" | "remove" | "skip";
  text: string;
  oldLine?: number;
  newLine?: number;
}

/** Line diff tuned for small edits in big files: trims the shared start/end, then LCS on the middle. */
export function lineDiff(a: string, b: string, context = 3): DiffLine[] {
  const A = a.split("\n");
  const B = b.split("\n");
  let pre = 0;
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++;
  let suf = 0;
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++;
  const am = A.slice(pre, A.length - suf);
  const bm = B.slice(pre, B.length - suf);

  const middle: DiffLine[] = [];
  if (am.length * bm.length > 4_000_000) {
    am.forEach((t, i) => middle.push({ kind: "remove", text: t, oldLine: pre + i + 1 }));
    bm.forEach((t, i) => middle.push({ kind: "add", text: t, newLine: pre + i + 1 }));
  } else {
    const n = am.length;
    const m = bm.length;
    const dp = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * (m + 1) + j] = am[i] === bm[j] ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && am[i] === bm[j]) {
        middle.push({ kind: "same", text: am[i], oldLine: pre + i + 1, newLine: pre + j + 1 });
        i++;
        j++;
      } else if (i < n && (j >= m || dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + j + 1])) {
        middle.push({ kind: "remove", text: am[i], oldLine: pre + i + 1 });
        i++;
      } else {
        middle.push({ kind: "add", text: bm[j], newLine: pre + j + 1 });
        j++;
      }
    }
  }

  const full: DiffLine[] = [
    ...A.slice(0, pre).map((t, i) => ({ kind: "same" as const, text: t, oldLine: i + 1, newLine: i + 1 })),
    ...middle,
    ...A.slice(A.length - suf).map((t, i) => ({
      kind: "same" as const,
      text: t,
      oldLine: A.length - suf + i + 1,
      newLine: B.length - suf + i + 1,
    })),
  ];

  // Collapse unchanged runs to `context` lines around changes.
  const keep = new Array(full.length).fill(false);
  full.forEach((l, idx) => {
    if (l.kind !== "same") for (let k = Math.max(0, idx - context); k <= Math.min(full.length - 1, idx + context); k++) keep[k] = true;
  });
  const out: DiffLine[] = [];
  let skipped = 0;
  full.forEach((l, idx) => {
    if (keep[idx]) {
      if (skipped) out.push({ kind: "skip", text: `${skipped} unchanged line${skipped > 1 ? "s" : ""}` });
      skipped = 0;
      out.push(l);
    } else skipped++;
  });
  if (skipped) out.push({ kind: "skip", text: `${skipped} unchanged line${skipped > 1 ? "s" : ""}` });
  return out;
}
