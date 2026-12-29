import { BoardCell, isObstacle } from './levels';

export type ObstacleRect = {
  left: number; top: number; width: number; height: number;
  borderTopLeftRadius: number; borderTopRightRadius: number;
  borderBottomLeftRadius: number; borderBottomRightRadius: number;
};

const rect = (left: number, top: number, width: number, height: number, [tl, tr, bl, br] = [0, 0, 0, 0]): ObstacleRect => ({
  left, top, width, height,
  borderTopLeftRadius: tl, borderTopRightRadius: tr, borderBottomLeftRadius: bl, borderBottomRightRadius: br,
});

// Obstacle cells as normal inset tiles plus bridges filling the gaps between orthogonal neighbours,
// so clusters fuse into one solid block. Corners round only where both adjacent sides are exposed.
export function obstacleRects(board: BoardCell[][], cellSize: number, inset: number, radius: number): ObstacleRect[] {
  const at = (r: number, c: number) => { const cell = board[r]?.[c]; return cell != null && isObstacle(cell); };
  const pad = inset / 2;
  const tile = cellSize - inset;
  const rects: ObstacleRect[] = [];
  board.forEach((row, r) => row.forEach((_, c) => {
    if (!at(r, c)) return;
    const [up, down, left, right] = [at(r - 1, c), at(r + 1, c), at(r, c - 1), at(r, c + 1)];
    const round = (a: boolean, b: boolean) => (a || b ? 0 : radius);
    const x = c * cellSize + pad, y = r * cellSize + pad;
    rects.push(rect(x, y, tile, tile, [round(up, left), round(up, right), round(down, left), round(down, right)]));
    if (right) rects.push(rect(x + tile, y, inset, tile));
    if (down) rects.push(rect(x, y + tile, tile, inset));
    if (right && down && at(r + 1, c + 1)) rects.push(rect(x + tile, y + tile, inset, inset));
  }));
  return rects;
}
