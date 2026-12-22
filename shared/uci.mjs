// UCI 评分行解析，供 Node 原生引擎与手机端 WASM 引擎共用。
export function parseInfoLine(line) {
  if (!line.startsWith('info ') || !/\bscore (cp|mate) -?\d+\b/.test(line)) return null;
  const depth = /\bdepth (\d+)\b/.exec(line);
  const score = /\bscore (cp|mate) (-?\d+)\b/.exec(line);
  const pv = /\bpv (.+)$/.exec(line);
  if (!depth || !score || !pv) return null;
  const moves = pv[1].trim().split(/\s+/).filter(Boolean);
  if (moves.length === 0) return null;
  const multipv = /\bmultipv (\d+)\b/.exec(line);
  const seldepth = /\bseldepth (\d+)\b/.exec(line);
  const nodes = /\bnodes (\d+)\b/.exec(line);
  const nps = /\bnps (\d+)\b/.exec(line);
  const time = /\btime (\d+)\b/.exec(line);
  return {
    multipv: multipv ? Number(multipv[1]) : 1,
    depth: Number(depth[1]),
    seldepth: seldepth ? Number(seldepth[1]) : null,
    move: moves[0],
    score: { type: score[1], value: Number(score[2]) },
    nodes: nodes ? Number(nodes[1]) : null,
    nps: nps ? Number(nps[1]) : null,
    timeMs: time ? Number(time[1]) : null,
    pv: moves,
  };
}
