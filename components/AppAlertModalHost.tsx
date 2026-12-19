import { useCallback, useEffect, useRef, useState } from "react";
import { AppAlertModal } from "./AppAlertModal";
import {
  dismissCurrentAppAlert,
  subscribeAppAlerts,
  type AppAlertButton,
  type AppAlertRequest,
} from "../utils/appAlert";

/**
 * Mounted inside `<SafeAreaProvider>` (below `<ThemeProvider>`) in
 * `app/_layout.tsx` so every `showAppAlert(...)` call renders as a themed
 * PolyTune pop-up modal matching the user's active accent color.
 */
export function AppAlertModalHost() {
  const [current, setCurrent] = useState<AppAlertRequest | null>(null);
  const currentRef = useRef<AppAlertRequest | null>(null);
  const handledIdRef = useRef<number | null>(null);

  useEffect(() => {
    return subscribeAppAlerts((next) => {
      currentRef.current = next;
      setCurrent(next);
    });
  }, []);

  const handlePressButton = useCallback((button?: AppAlertButton) => {
    const active = currentRef.current;
    if (!active || handledIdRef.current === active.id) return;
    handledIdRef.current = active.id;

    dismissCurrentAppAlert(active.id);

    if (button?.onPress) {
      const callback = button.onPress;
      // Allow the alert Modal to close before presenting another Modal or native screen.
      setTimeout(() => {
        callback();
      }, 120);
    }
  }, []);

  const handleBackdropDismiss = useCallback(() => {
    const active = currentRef.current;
    if (!active || active.cancelable === false) return;
    const cancelButton = active.buttons.find((b) => b.style === "cancel");
    handlePressButton(cancelButton);
  }, [handlePressButton]);

  return (
    <AppAlertModal
      request={current}
      onPressButton={handlePressButton}
      onBackdropDismiss={handleBackdropDismiss}
    />
  );
}
