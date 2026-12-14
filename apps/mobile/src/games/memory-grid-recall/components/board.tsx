/**
 * Board — BRIO 3D Physical Memory Pad Board for Memory Grid Recall.
 *
 * Crisp rounded tactile tray in Daylight Studio (luminous pastel-slate well)
 * and Midnight Arcade (velvety twilight-indigo deck) with a sturdy 3D bottom
 * bevel and berry-coral Memory domain accent notch. The grid is always square
 * (`gridSize` cells, side = sqrt(gridSize)).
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

const BERRY_CORAL = "#FF4D6D";

export const Board = memo(function Board({
  gridSize,
  testID,
  visualFor,
  disabled = false,
  onPressCell,
}: BoardProps) {
  const t = useBrioTheme();
  const side = Math.round(Math.sqrt(gridSize));

  const trayBg = t.dark ? "#161C33" : "#EAEFF9";
  const trayBorder = t.dark ? "#2E3A64" : "#D5DFF2";
  const trayLip = t.dark ? "#0A0E1E" : "#C1CEE6";
  const innerWellBg = t.dark ? "#11162A" : "#E1E8F6";
  const innerWellBorder = t.dark ? "rgba(165, 180, 252, 0.12)" : "rgba(255, 255, 255, 0.85)";
  const accentColor = t.dark ? t.domains.memory.accent : BERRY_CORAL;

  return (
    <View
      style={[
        styles.boardFrame,
        {
          backgroundColor: trayBg,
          borderColor: trayBorder,
          borderBottomColor: trayLip,
        },
      ]}
      testID={testID}
      accessibilityLabel="Grid Recall board"
    >
      {/* Tactile Berry-Coral Memory Pad Accent Notch */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={styles.accentRow}
      >
        <View
          style={[
            styles.accentPill,
            {
              backgroundColor: accentColor,
              shadowColor: accentColor,
            },
          ]}
        />
        <View
          style={[
            styles.accentDot,
            { backgroundColor: hexAlpha(accentColor, t.dark ? 0.55 : 0.45) },
          ]}
        />
      </View>

      {/* Recessed matte pad well holding the 3D keycap tiles */}
      <View
        style={[
          styles.padWell,
          {
            backgroundColor: innerWellBg,
            borderColor: innerWellBorder,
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
    borderRadius: 28,
    borderWidth: 2,
    borderBottomWidth: 6,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 8,
  },
  accentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  accentPill: {
    width: 34,
    height: 5,
    borderRadius: 99,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 2,
  },
  accentDot: {
    width: 5,
    height: 5,
    borderRadius: 99,
  },
  padWell: {
    borderRadius: 20,
    borderWidth: 1.5,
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
