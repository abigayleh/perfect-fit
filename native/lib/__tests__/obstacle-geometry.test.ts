import { createBoard, placePiece, Piece } from '../levels';
import { obstacleRects } from '../obstacle-geometry';

// cellSize 40, inset 6 → tiles are 34px with a 3px margin; bridges are 6px strips.
const rects = (obs: Array<[number, number]>, board = createBoard(4, obs)) => obstacleRects(board, 40, 6, 11);
const radii = (r: ReturnType<typeof rects>[number]) =>
  [r.borderTopLeftRadius, r.borderTopRightRadius, r.borderBottomLeftRadius, r.borderBottomRightRadius];

test('isolated cell is one fully rounded inset tile', () => {
  const [t, ...rest] = rects([[1, 1]]);
  expect(t).toMatchObject({ left: 43, top: 43, width: 34, height: 34 });
  expect(radii(t)).toEqual([11, 11, 11, 11]);
  expect(rest).toHaveLength(0);
});

test('horizontal pair is bridged across the gap with inner corners squared', () => {
  const [a, bridge, b] = rects([[0, 0], [0, 1]]);
  expect(bridge).toMatchObject({ left: 37, top: 3, width: 6, height: 34 });
  expect(radii(a)).toEqual([11, 0, 11, 0]);
  expect(radii(b)).toEqual([0, 11, 0, 11]);
});

test('L-shape leaves its concave corner open (no notch)', () => {
  const out = rects([[0, 0], [1, 0], [1, 1]]);
  // tiles + one vertical and one horizontal bridge, no centre patch since (0,1) is free
  expect(out).toHaveLength(5);
  const covers = (x: number, y: number) => out.some(r => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height);
  expect(covers(38, 41)).toBe(false); // the gap square at the inner corner stays empty
});

test('2x2 block gets a centre patch', () => {
  const out = rects([[0, 0], [0, 1], [1, 0], [1, 1]]);
  expect(out).toContainEqual(expect.objectContaining({ left: 37, top: 37, width: 6, height: 6 }));
});

test('diagonal neighbours and placed pieces do not fuse', () => {
  const piece = { id: 'p', color: 'x', shape: { cells: [[0, 0]] } } as unknown as Piece;
  const board = placePiece(createBoard(4, [[1, 1], [2, 2]]), piece, 1, 2);
  const out = rects([], board);
  expect(out).toHaveLength(2);
  out.forEach(r => expect(radii(r)).toEqual([11, 11, 11, 11]));
});
