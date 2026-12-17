import { Capacitor } from "@capacitor/core";

/** A subtle Android touch acknowledgement; unsupported devices simply skip it. */
export const lightTapFeedback = () => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;
  try {
    navigator.vibrate?.(8);
  } catch {
    // Haptics are optional and must never interrupt the action itself.
  }
};
