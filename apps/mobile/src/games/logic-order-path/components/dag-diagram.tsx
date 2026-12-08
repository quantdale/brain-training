/**
 * DagDiagram — interactive SVG directed acyclic graph (DAG) for Order Path.
 *
 * Arranges nodes on a circle in neutral `items` order (never `solution` order)
 * with crisp directed arrows for every precedence edge. Placed nodes highlight
 * in success tone and their outgoing edges mute/dash as satisfied. Tapping any
 * unplaced node directly places it, complementing the action buttons below.
 */
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';

import { testId } from '@/sdk';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';

export interface DagDiagramProps {
  items: readonly string[];
  edges: readonly (readonly [string, string])[];
  placedItems: readonly string[];
  disabled?: boolean;
  onSelectItem?: (item: string) => void;
}

const SIZE = 220;
const CENTER = SIZE / 2;
const RADIUS = 76;
const NODE_R = 19;

export const DagDiagram = memo(function DagDiagram({
  items,
  edges,
  placedItems,
  disabled = false,
  onSelectItem,
}: DagDiagramProps) {
  const theme = useTheme();
  const placedSet = new Set(placedItems);

  const coords = new Map<string, { x: number; y: number }>();
  items.forEach((item, index) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(1, items.length);
    coords.set(item, {
      x: CENTER + RADIUS * Math.cos(angle),
      y: CENTER + RADIUS * Math.sin(angle),
    });
  });

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
      testID={testId(GAME_ID, 'dag-diagram')}
      accessibilityLabel={`Precedence graph with ${items.length} items and ${edges.length} links`}>
      <View style={styles.canvas}>
        <Svg
          width={SIZE}
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          accessible={false}
          importantForAccessibility="no-hide-descendants">
          {edges.map(([from, to], idx) => {
            const p1 = coords.get(from);
            const p2 = coords.get(to);
            if (!p1 || !p2) return null;
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            const startX = p1.x + ux * (NODE_R + 2);
            const startY = p1.y + uy * (NODE_R + 2);
            const endX = p2.x - ux * (NODE_R + 6);
            const endY = p2.y - uy * (NODE_R + 6);
            const satisfied = placedSet.has(from);
            const stroke = satisfied ? theme.border : theme.logic;

            return (
              <Line
                key={`line-${idx}`}
                x1={startX}
                y1={startY}
                x2={endX}
                y2={endY}
                stroke={stroke}
                strokeWidth={satisfied ? 1.25 : 2}
                strokeDasharray={satisfied ? '3 3' : undefined}
              />
            );
          })}
          {edges.map(([from, to], idx) => {
            const p1 = coords.get(from);
            const p2 = coords.get(to);
            if (!p1 || !p2) return null;
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            const satisfied = placedSet.has(from);
            const fill = satisfied ? theme.border : theme.logic;
            const tipX = p2.x - ux * (NODE_R + 2);
            const tipY = p2.y - uy * (NODE_R + 2);
            const perpX = -uy * 4.5;
            const perpY = ux * 4.5;
            const baseX = tipX - ux * 8;
            const baseY = tipY - uy * 8;
            const arrowPoints = `${tipX},${tipY} ${baseX + perpX},${baseY + perpY} ${baseX - perpX},${baseY - perpY}`;
            return <Polygon key={`arrow-${idx}`} points={arrowPoints} fill={fill} />;
          })}

          {items.map((item) => {
            const pt = coords.get(item);
            if (!pt) return null;
            const placed = placedSet.has(item);
            return (
              <Circle
                key={`circle-${item}`}
                cx={pt.x}
                cy={pt.y}
                r={NODE_R}
                fill={placed ? theme.successSoft : theme.background}
                stroke={placed ? theme.success : theme.logic}
                strokeWidth={2}
              />
            );
          })}
          {items.map((item) => {
            const pt = coords.get(item);
            if (!pt) return null;
            const placed = placedSet.has(item);
            return (
              <SvgText
                key={`label-${item}`}
                x={pt.x}
                y={pt.y + 5}
                fontSize="14"
                fontWeight="700"
                fill={placed ? theme.successText : theme.text}
                textAnchor="middle">
                {item}
              </SvgText>
            );
          })}
        </Svg>

        {/* Accessible 44dp interactive hit targets aligned to each DAG node. */}
        {items.map((item) => {
          const pt = coords.get(item);
          if (!pt) return null;
          const placed = placedSet.has(item);
          const nodeDisabled = disabled || placed || !onSelectItem;
          return (
            <Pressable
              key={`hit-${item}`}
              testID={testId(GAME_ID, 'dag-node', item)}
              accessibilityRole="button"
              accessibilityLabel={`Graph node ${item}${placed ? ', placed' : ''}`}
              accessibilityState={{ disabled: nodeDisabled }}
              disabled={nodeDisabled}
              onPress={onSelectItem ? () => onSelectItem(item) : undefined}
              style={[
                styles.hitTarget,
                {
                  left: pt.x - 22,
                  top: pt.y - 22,
                },
              ]}
            />
          );
        })}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.medium,
    borderWidth: 1,
    padding: Spacing.two,
  },
  canvas: {
    width: SIZE,
    height: SIZE,
    position: 'relative',
  },
  hitTarget: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
});
