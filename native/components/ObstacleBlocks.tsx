import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';
import { BoardCell } from '../lib/levels';
import { obstacleRects } from '../lib/obstacle-geometry';
import { COLORS } from '../lib/theme';

type Props = { board: BoardCell[][]; cellSize: number; inset: number; radius: number };

const DROP_SHADOW = '0px 7px 13px rgba(70,40,16,0.32)';

// Pre-placed cells drawn as fused solid wood (like the completion merge) so they read as fixed.
// Shadows go in their own pass beneath every fill so one rect's shadow never lands on a neighbour.
export default function ObstacleBlocks({ board, cellSize, inset, radius }: Props) {
  const boardPx = cellSize * board.length;
  const rects = obstacleRects(board, cellSize, inset, radius);
  if (!rects.length) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {rects.map((r, i) => <View key={`s${i}`} style={[styles.rect, r, { boxShadow: DROP_SHADOW }]} />)}
      {rects.map((r, i) => (
        <View key={i} style={[styles.rect, r, styles.clip]}>
          {/* One board-sized gradient per rect, offset so it flows seamlessly across the cluster */}
          <LinearGradient
            colors={COLORS.tile}
            start={{ x: 0.12, y: 0 }} end={{ x: 0.88, y: 1 }}
            style={{ position: 'absolute', left: -r.left, top: -r.top, width: boardPx, height: boardPx }}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rect: { position: 'absolute', backgroundColor: COLORS.tileBottom },
  clip: { overflow: 'hidden' },
});
