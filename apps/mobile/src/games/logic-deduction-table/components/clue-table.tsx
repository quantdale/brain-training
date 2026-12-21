/**
 * ClueTable — interactive entity × attribute-value pencil grid for Deduction Table.
 *
 * Players can switch between attributes via pill tabs and tap any cell to cycle
 * `blank → ✗ (eliminated) → ✓ (confirmed)`. Marks are purely scratchpad aids
 * and carry full accessible state labels without ever leaking answers.
 */
import { memo, useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { GAME_ID } from "../types";
import type { LogicDeductionRound } from "../types";

export type PencilMark = "blank" | "eliminated" | "confirmed";

const NEXT_MARK: Readonly<Record<PencilMark, PencilMark>> = {
  blank: "eliminated",
  eliminated: "confirmed",
  confirmed: "blank",
};

const MARK_GLYPH: Readonly<Record<PencilMark, string>> = {
  blank: "",
  eliminated: "✗",
  confirmed: "✓",
};

export interface ClueTableProps {
  round: LogicDeductionRound;
  /** Semantic testID of the table container. */
  testID: string;
  /** When true (e.g. during roundResult), cells are read-only. */
  disabled?: boolean;
}

export const ClueTable = memo(function ClueTable({
  round,
  testID,
  disabled = false,
}: ClueTableProps) {
  const theme = useTheme();
  const [selectedAttrId, setSelectedAttrId] = useState<string>(
    round.question.attribute,
  );
  const [marks, setMarks] = useState<Record<string, PencilMark>>({});

  const activeAttr =
    round.attributes.find((a) => a.id === selectedAttrId) ?? round.attributes[0];

  const cycleCell = useCallback((key: string) => {
    setMarks((prev) => {
      const current = prev[key] ?? "blank";
      const next = NEXT_MARK[current];
      return { ...prev, [key]: next };
    });
  }, []);

  if (activeAttr === undefined) {
    return null;
  }

  return (
    <View
      style={styles.wrapper}
      testID={testID}
      accessibilityLabel={`Deduction grid: ${round.entityCount} entities by ${round.attributes.length} attributes`}
    >
      {round.attributes.length > 1 ? (
        <View style={styles.tabs} testID={testId(GAME_ID, "grid-tabs")}>
          {round.attributes.map((attr) => {
            const selected = attr.id === activeAttr.id;
            return (
              <Pressable
                key={attr.id}
                testID={testId(GAME_ID, "grid-tab", attr.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${attr.label} grid`}
                hitSlop={6}
                onPress={() => setSelectedAttrId(attr.id)}
                style={[
                  styles.tab,
                  {
                    backgroundColor: selected ? theme.logicSoft : theme.surface,
                    borderColor: selected ? theme.logic : theme.border,
                  },
                ]}
              >
                <ThemedText
                  type="caption"
                  themeColor={selected ? "accentText" : "textSecondary"}
                >
                  {attr.label}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <View style={styles.table}>
        <View style={styles.row}>
          <View style={[styles.corner, { borderColor: theme.border }]} />
          {activeAttr.values.map((val) => (
            <View
              key={val}
              style={[styles.headerCell, { borderColor: theme.border }]}
            >
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                numberOfLines={1}
              >
                {val}
              </ThemedText>
            </View>
          ))}
        </View>

        {round.entities.map((entity) => (
          <View key={entity} style={styles.row}>
            <View
              style={[styles.entityCell, { borderColor: theme.border }]}
              testID={testId(GAME_ID, "entity", entity)}
            >
              <ThemedText type="smallBold">{entity}</ThemedText>
            </View>
            {activeAttr.values.map((val) => {
              const cellKey = `${activeAttr.id}:${entity}:${val}`;
              const mark: PencilMark = marks[cellKey] ?? "blank";
              const bg =
                mark === "confirmed"
                  ? theme.successSoft
                  : mark === "eliminated"
                    ? theme.dangerSoft
                    : theme.surface;
              const textTone =
                mark === "confirmed"
                  ? "successText"
                  : mark === "eliminated"
                    ? "dangerText"
                    : "textSecondary";

              return (
                <Pressable
                  key={val}
                  disabled={disabled}
                  hitSlop={{ top: 5, bottom: 5, left: 4, right: 4 }}
                  onPress={() => cycleCell(cellKey)}
                  testID={testId(
                    GAME_ID,
                    "grid-cell",
                    `${activeAttr.id}-${entity}-${val}`,
                  )}
                  accessibilityRole="button"
                  accessibilityLabel={`${entity} ${activeAttr.label} ${val}: ${mark}`}
                  accessibilityState={{ disabled }}
                  style={[
                    styles.cell,
                    { borderColor: theme.border, backgroundColor: bg },
                  ]}
                >
                  <ThemedText type="smallBold" themeColor={textTone}>
                    {MARK_GLYPH[mark]}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: "stretch",
    gap: Spacing.one,
  },
  tabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.one,
  },
  tab: {
    minHeight: 34,
    minWidth: MIN_TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  table: {
    alignSelf: "stretch",
  },
  row: {
    flexDirection: "row",
  },
  corner: {
    width: 32,
    borderWidth: 1,
    borderTopLeftRadius: Radii.small,
  },
  headerCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 3,
    paddingHorizontal: Spacing.half,
    borderWidth: 1,
  },
  entityCell: {
    width: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 3,
    borderWidth: 1,
  },
  cell: {
    flex: 1,
    minHeight: 34,
    minWidth: 34,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
});
