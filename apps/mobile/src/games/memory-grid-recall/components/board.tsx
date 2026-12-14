/**
 * Board — "Luminous Vault Matrix" responsive square grid hosting `Cell`s.
 *
 * Framed inside a recessed nocturnal architectural vault plate (`p.stage`)
 * with corner registration ticks and crisp padding. The grid is always square
 * (`gridSize` cells, side = sqrt(gridSize)); cell padding keeps the
 * aspect-ratio 3D tiles flush without overflowing the row.
 */
import { memo } from "react";
import { StyleSheet, View, type GestureResponderEvent } from "react-native";

import { useCortexTheme } from "@/reboot/theme";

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

export const Board = memo(function Board({
  gridSize,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
}: BoardProps) {
  const p = useCortexTheme();
  const side = Math.round(Math.sqrt(gridSize));
  const tickColor = p.phosphor;

  return (
    <View
      style={[
        styles.vaultPlate,
        {
          backgroundColor: p.stage,
          borderColor: p.stageBorder,
        },
      ]}
      testID={testID}
      accessibilityLabel="Grid Recall board"
    >
      {/* Architectural corner registration ticks */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTL, { borderColor: tickColor }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTR, { borderColor: tickColor }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBL, { borderColor: tickColor }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBR, { borderColor: tickColor }]}
      />

      <View style={styles.grid}>
        {Array.from({ length: gridSize }, (_, index) => (
          <View key={index} style={[styles.cell, { width: `${100 / side}%` }]}>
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
  );
});

const TICK_SIZE = 10;
const TICK_INSET = 7;

const styles = StyleSheet.create({
  vaultPlate: {
    position: "relative",
    width: "100%",
    maxWidth: 316,
    alignSelf: "center",
    borderRadius: 22,
    borderWidth: 1.5,
    padding: 10,
    borderBottomWidth: 4,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignSelf: "stretch",
  },
  cell: {
    padding: 3.5,
  },
  tick: {
    position: "absolute",
    width: TICK_SIZE,
    height: TICK_SIZE,
    opacity: 0.5,
  },
  tickTL: {
    top: TICK_INSET,
    left: TICK_INSET,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 3,
  },
  tickTR: {
    top: TICK_INSET,
    right: TICK_INSET,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 3,
  },
  tickBL: {
    bottom: TICK_INSET,
    left: TICK_INSET,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 3,
  },
  tickBR: {
    bottom: TICK_INSET,
    right: TICK_INSET,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 3,
  },
});
