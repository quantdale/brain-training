/**
 * Board — Calm Matte Memory Pad Board for Memory Grid Recall.
 *
 * Crisp 1px hairline-bordered neutral tray with a subtle dusty-rose Memory
 * accent bar and recessed tile well. The grid is always square (`gridSize`
 * cells, side = sqrt(gridSize)).
 */
import { memo } from "react";
import { StyleSheet, View, type GestureResponderEvent } from "react-native";

import { hexAlpha, useBrioTheme } from "@/brio/theme";

import { Cell } from "./cell";
import type { CellVisualState } from "./cell";

export interface BoardProps {
  gridSize: number;
  /** Semantic testID of the board container. */
  testID: string;
  visualFor: (index: number) => CellVisualState;
  disabled?: boolean;
  onPressCell: (index: number, event?: GestureResponderEvent) => void;
}

const DUSTY_ROSE = "#B85A68";

export const Board = memo(function Board({
  gridSize,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
}: BoardProps) {
  const t = useBrioTheme();
  const side = Math.round(Math.sqrt(gridSize));

  const accentColor = t.dark ? t.domains.memory.accent : DUSTY_ROSE;

  return (
    <View
      style={[
        styles.boardFrame,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}
      testID={testID}
      accessibilityLabel="Grid Recall board"
    >
      {/* Subtle Dusty-Rose Memory Pad Accent */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.accentRow, { pointerEvents: "none" }]}
      >
        <View
          style={[
            styles.accentPill,
            { backgroundColor: accentColor },
          ]}
        />
        <View
          style={[
            styles.accentDot,
            { backgroundColor: hexAlpha(accentColor, t.dark ? 0.5 : 0.4) },
          ]}
        />
      </View>

      {/* Recessed matte pad well holding the crisp tiles */}
      <View
        style={[
          styles.padWell,
          {
            backgroundColor: t.surfaceAlt,
            borderColor: t.border,
          },
        ]}
      >
        <View style={styles.grid}>
          {Array.from({ length: gridSize }, (_, index) => (
            <View key={index} style={[styles.cellWrap, { width: `${100 / side}%` }]}>
              <Cell
                index={index}
                visual={visualFor(index)}
                disabled={disabled}
                onPressCell={onPressCell}
              />
            </View>
          ))}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  boardFrame: {
    position: "relative",
    width: "100%",
    maxWidth: 332,
    alignSelf: "center",
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  accentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  accentPill: {
    width: 28,
    height: 4,
    borderRadius: 99,
  },
  accentDot: {
    width: 4,
    height: 4,
    borderRadius: 99,
  },
  padWell: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 6,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignSelf: "stretch",
  },
  cellWrap: {
    padding: 4,
  },
});
