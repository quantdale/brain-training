/**
 * Board — PRISM Rose-Quartz Optical Matrix for Memory Grid Recall.
 *
 * Dark glass recessed stage with subtle hairline rim and a whisper-thin rose
 * quartz optical sheen along the upper lip. The grid is always square
 * (`gridSize` cells, side = sqrt(gridSize)).
 */
import { memo } from "react";
import { StyleSheet, View, type GestureResponderEvent } from "react-native";

import { Colors } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { PRISM_DARK, PRISM_LIGHT, hexAlpha } from "@/prism/theme";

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

const ROSE_QUARTZ = "#FF7EA8";

export const Board = memo(function Board({
  gridSize,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
}: BoardProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const side = Math.round(Math.sqrt(gridSize));

  return (
    <View
      style={[
        styles.boardFrame,
        {
          backgroundColor: p.dark ? "#07080D" : "#0B0C11",
          borderColor: p.dark ? "rgba(255, 255, 255, 0.10)" : "rgba(12, 13, 17, 0.16)",
        },
      ]}
      testID={testID}
      accessibilityLabel="Grid Recall board"
    >
      {/* Whisper-subtle rose-quartz optical glass glint along the top edge */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.topGlint,
          { backgroundColor: hexAlpha(ROSE_QUARTZ, 0.42) },
        ]}
      />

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
  );
});

const styles = StyleSheet.create({
  boardFrame: {
    position: "relative",
    width: "100%",
    maxWidth: 320,
    alignSelf: "center",
    borderRadius: 26,
    borderWidth: 1,
    padding: 10,
    overflow: "hidden",
  },
  topGlint: {
    position: "absolute",
    top: 0,
    left: 36,
    right: 36,
    height: 1.5,
    borderRadius: 1,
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
