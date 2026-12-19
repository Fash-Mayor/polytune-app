import type { MaterialCommunityIcons } from "@expo/vector-icons";

export type AppAlertButtonStyle = "default" | "cancel" | "destructive";

export type AppAlertButton = {
  text: string;
  onPress?: () => void;
  style?: AppAlertButtonStyle;
};

export type AppAlertTone = "default" | "success" | "warning" | "error" | "encore";

export type AppAlertIconName = keyof typeof MaterialCommunityIcons.glyphMap;

export type AppAlertOptions = {
  tone?: AppAlertTone;
  icon?: AppAlertIconName;
  cancelable?: boolean;
};

export type AppAlertRequest = {
  id: number;
  title: string;
  message?: string;
  buttons: AppAlertButton[];
  tone: AppAlertTone;
  icon: AppAlertIconName;
  cancelable: boolean;
};

type AppAlertListener = (current: AppAlertRequest | null) => void;

let nextAlertId = 1;
const queue: AppAlertRequest[] = [];
const listeners = new Set<AppAlertListener>();

function inferToneAndIcon(
  title: string,
  buttons: AppAlertButton[],
): { tone: AppAlertTone; icon: AppAlertIconName } {
  if (buttons.some((b) => b.style === "destructive")) {
    return { tone: "error", icon: "trash-can-outline" };
  }
  if (/welcome to the encore/i.test(title)) {
    return { tone: "encore", icon: "crown" };
  }
  if (buttons.some((b) => /unlock encore/i.test(b.text))) {
    return { tone: "encore", icon: "crown-outline" };
  }
  if (/restored|theme updated|account deleted/i.test(title)) {
    return { tone: "success", icon: "check-circle-outline" };
  }
  if (/notifications disabled/i.test(title)) {
    return { tone: "warning", icon: "bell-off-outline" };
  }
  if (/microphone/i.test(title)) {
    return { tone: "warning", icon: "microphone-off" };
  }
  if (/switch to/i.test(title)) {
    return { tone: "default", icon: "stairs-up" };
  }
  if (/high demand/i.test(title)) {
    return { tone: "warning", icon: "clock-outline" };
  }
  if (/limit|cap|paused|layout|no active|nothing to restore|unavailable/i.test(title)) {
    return { tone: "warning", icon: "alert-circle-outline" };
  }
  if (/failed|could not|error/i.test(title)) {
    return { tone: "error", icon: "alert-circle-outline" };
  }
  return { tone: "default", icon: "information-outline" };
}

function notifyListeners() {
  const head = queue[0] ?? null;
  for (const listener of listeners) {
    listener(head);
  }
}

export function showAppAlert(
  title: string,
  message?: string,
  buttons?: AppAlertButton[],
  options?: AppAlertOptions,
): void {
  const resolvedButtons: AppAlertButton[] =
    buttons && buttons.length > 0
      ? buttons
      : [{ text: "OK", style: "default" }];

  const inferred = inferToneAndIcon(title, resolvedButtons);
  const request: AppAlertRequest = {
    id: nextAlertId++,
    title,
    message,
    buttons: resolvedButtons,
    tone: options?.tone ?? inferred.tone,
    icon: options?.icon ?? inferred.icon,
    cancelable: options?.cancelable ?? true,
  };

  queue.push(request);
  notifyListeners();
}

export function subscribeAppAlerts(listener: AppAlertListener): () => void {
  listeners.add(listener);
  listener(queue[0] ?? null);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissCurrentAppAlert(id?: number): void {
  if (queue.length === 0) return;
  if (typeof id === "number" && queue[0]?.id !== id) {
    return;
  }
  queue.shift();
  notifyListeners();
}
