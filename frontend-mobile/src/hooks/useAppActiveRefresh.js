import { useEffect, useRef } from "react";
import { AppState } from "react-native";

export function useAppActiveRefresh(callback) {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    let previousState = AppState.currentState;
    let refreshTimer = null;

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (previousState !== "active" && nextState === "active") {
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => callbackRef.current?.(), 0);
      }
      previousState = nextState;
    });

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      subscription.remove();
    };
  }, []);
}
