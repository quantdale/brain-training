import { useCallback, useEffect, useRef, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";

import { Button, type ButtonVariant } from "@/components/ui";

const CONFIRM_ARM_MS = 4000;

type ArmTimer = ReturnType<typeof setTimeout>;

type Variant = "accent" | "neutral" | "danger";

interface ConfirmButtonProps {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
  variant?: Variant;
  testID: string;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  size?: "regular" | "small";
  fullWidth?: boolean;
}

const VARIANT_BUTTON: Record<Variant, ButtonVariant> = {
  accent: "secondary",
  neutral: "ghost",
  danger: "danger",
};

export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled = false,
  variant = "neutral",
  testID,
  accessibilityLabel,
  style,
  size = "regular",
  fullWidth = false,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const timerRef = useRef<ArmTimer | null>(null);

  // SAFETY: Disarm destructive confirmation synchronously when disabled and after CONFIRM_ARM_MS/unmount so a stale tap can never trigger a destructive action.
  const [prevDisabled, setPrevDisabled] = useState(disabled);
  if (disabled !== prevDisabled) {
    setPrevDisabled(disabled);
    if (disabled && armed) {
      setArmed(false);
    }
  }

  const disarm = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmed(false);
  }, []);

  useEffect(() => disarm, [disarm]);

  const onPress = useCallback(() => {
    if (disabled) {
      return;
    }
    if (!armed) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      setArmed(true);
      timerRef.current = setTimeout(disarm, CONFIRM_ARM_MS);
      return;
    }
    disarm();
    onConfirm();
  }, [armed, disabled, disarm, onConfirm]);

  return (
    <Button
      label={armed ? confirmLabel : label}
      onPress={onPress}
      variant={armed ? "danger" : VARIANT_BUTTON[variant]}
      size={size === "small" ? "sm" : "md"}
      fullWidth={fullWidth}
      disabled={disabled}
      testID={testID}
      accessibilityLabel={
        armed ? `${confirmLabel}. ${accessibilityLabel}` : accessibilityLabel
      }
      accessibilityHint={
        armed
          ? "Confirmation armed. Tap again to confirm."
          : "Requires a confirming second tap."
      }
      accessibilityState={{ disabled }}
      style={style}
    />
  );
}
