import type { ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";
import { LiquidSegmentedControl } from "./LiquidSegmentedControl";
import { colors } from "../theme";

export type EventSectionOption<T extends string> = {
  value: T;
  label: string;
  icon: ComponentProps<typeof Ionicons>["name"];
};
/** Shared by drinking events and outings so navigation stays visually identical. */
export function EventSectionTabs<T extends string>({
  options,
  value,
  onChange,
  fromValue,
}: {
  options: readonly EventSectionOption<T>[];
  value: T;
  onChange: (value: T) => void;
  fromValue?: T;
}) {
  return (
    <LiquidSegmentedControl
      accessibilityLabel="Event sections"
      options={options}
      value={value}
      fromValue={fromValue}
      onChange={onChange}
      height={51}
      radius={18}
      inset={4}
      fontSize={7}
      iconSize={14}
      vertical
      thumbColor={colors.canvas}
      activeColor={colors.ink}
      inactiveColor={colors.faint}
      style={{ marginHorizontal: 20 }}
    />
  );
}
