import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";
import { getEventDivision } from "../lib/outings";
import { LoadFailure } from "./LoadFailure";
import { colors } from "../theme";
export function EventDivisionGate({
  eventId,
  drinks,
  outing,
  onBack,
}: {
  eventId: string;
  drinks: ReactNode;
  outing: ReactNode;
  onBack: () => void;
}) {
  const [division, setDivision] = useState<"drinks" | "outings" | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setDivision(null);
    setFailed(false);
    void getEventDivision(eventId)
      .then((value) => {
        if (active) setDivision(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [eventId, attempt]);
  if (failed)
    return (
      <LoadFailure
        onBack={onBack}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    );
  if (!division)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: colors.canvas,
        }}
      >
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  return division === "outings" ? outing : drinks;
}
