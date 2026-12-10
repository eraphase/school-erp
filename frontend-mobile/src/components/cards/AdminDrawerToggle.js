// From Uiverse.io by talhabangyal - https://uiverse.io/talhabangyal/horrible-squid-21
// MIT License, Copyright (c) JulanDeAlb (JulanDeAlb), talhabangyal (Talha Abdullah Bangyal)
import React, { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

const AnimatedPath = Animated.createAnimatedComponent(Path);

export default function AdminDrawerToggle({ checked, onPress, color = "#000" }) {
  const [progress] = useState(() => new Animated.Value(checked ? 1 : 0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: checked ? 1 : 0,
      duration: 600,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: false,
    }).start();
  }, [checked, progress]);

  const rotation = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "-45deg"],
  });
  const strokeDashoffset = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -32.42],
  });
  const uncheckedOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const checkedOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={checked ? "Close admin navigation menu" : "Open admin navigation menu"}
      accessibilityState={{ checked }}
      hitSlop={8}
      onPress={onPress}
      style={styles.button}
    >
      <Animated.View style={{ transform: [{ rotate: rotation }] }}>
        <Svg width={44} height={44} viewBox="0 0 32 32">
          <AnimatedPath
            d="M27 10 13 10C10.8 10 9 8.2 9 6 9 3.5 10.8 2 13 2 15.2 2 17 3.8 17 6L17 26C17 28.2 18.8 30 21 30 23.2 30 25 28.2 25 26 25 23.8 23.2 22 21 22L7 22"
            fill="none"
            stroke={color}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3}
            strokeDasharray="12 63"
            strokeOpacity={uncheckedOpacity}
          />
          <AnimatedPath
            d="M27 10 13 10C10.8 10 9 8.2 9 6 9 3.5 10.8 2 13 2 15.2 2 17 3.8 17 6L17 26C17 28.2 18.8 30 21 30 23.2 30 25 28.2 25 26 25 23.8 23.2 22 21 22L7 22"
            fill="none"
            stroke={color}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3}
            strokeDasharray="20 300"
            strokeDashoffset={strokeDashoffset}
            strokeOpacity={checkedOpacity}
          />
          <Path
            d="M7 16 27 16"
            fill="none"
            stroke={color}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3}
          />
        </Svg>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
});
