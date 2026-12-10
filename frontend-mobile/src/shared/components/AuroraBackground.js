import React from "react";
import { View, StyleSheet } from "react-native";

/**
 * Full-screen plain white page backdrop.
 */
export default function AuroraBackground() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.background]} pointerEvents="none" />
  );
}

const styles = StyleSheet.create({
  background: { backgroundColor: "#FFFFFF" },
});
