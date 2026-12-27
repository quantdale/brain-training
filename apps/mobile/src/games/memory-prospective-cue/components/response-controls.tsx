import { StyleSheet, View, type GestureResponderEvent } from "react-native";

import { testId } from "@/sdk";
import { Spacing } from "@/constants/theme";

import { GameButton } from "./button";
import { GAME_ID } from "../types";

export interface ResponseControlsProps {
  disabled?: boolean;
  onRespond: (kind: "go" | "signal", event?: GestureResponderEvent) => void;
}

export function ResponseControls({ disabled = false, onRespond }: ResponseControlsProps) {
  return (
    <View style={styles.row}>
      <GameButton
        testID={testId(GAME_ID, "go")}
        label="GO"
        variant="secondary"
        disabled={disabled}
        hint="Normal symbol — respond Go."
        onPress={(event?: GestureResponderEvent) => onRespond("go", event)}
      />
      <GameButton
        testID={testId(GAME_ID, "signal")}
        label="SIGNAL!"
        disabled={disabled}
        hint="One of your memorized signals appeared — respond Signal."
        onPress={(event?: GestureResponderEvent) => onRespond("signal", event)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.three,
    justifyContent: "center",
  },
});
