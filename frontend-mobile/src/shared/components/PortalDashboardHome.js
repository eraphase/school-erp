import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../theme/ThemeContext";

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 16) return "Good afternoon";
  return "Good evening";
};

const getInitials = (value = "") =>
  String(value)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "U";

export default function PortalDashboardHome({
  roleLabel,
  name,
  details,
  icon = "person-outline",
  summary,
  loading,
  error,
  fallbackStats = [],
  action,
  modules = [],
  onModulePress,
}) {
  const { palette } = useTheme();
  const stats = summary?.stats?.length ? summary.stats : fallbackStats;
  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <View style={{ marginTop: 24, paddingBottom: 24 }}>
      <View
        style={{
          minHeight: 150,
          padding: 18,
          borderRadius: 22,
          backgroundColor: "#111827",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#93C5FD", fontSize: 10, fontWeight: "900", letterSpacing: 1.4 }}>
            {roleLabel.toUpperCase()} OVERVIEW
          </Text>
          <Text numberOfLines={2} style={{ color: "#FFFFFF", fontSize: 23, fontWeight: "900", marginTop: 10 }}>
            {getGreeting()}, {name}
          </Text>
          {!!details && (
            <Text numberOfLines={2} style={{ color: "#CBD5E1", fontSize: 12, marginTop: 7 }}>
              {details}
            </Text>
          )}
          <Text style={{ color: "#94A3B8", fontSize: 11, marginTop: 5 }}>{today}</Text>
        </View>
        <View
          style={{
            width: 58,
            height: 58,
            borderRadius: 29,
            borderWidth: 2,
            borderColor: "#60A5FA",
            backgroundColor: "#FFFFFF",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: palette.accentDeep, fontSize: 17, fontWeight: "900" }}>
            {getInitials(name)}
          </Text>
        </View>
      </View>

      {!!error && (
        <View
          accessibilityRole="alert"
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: "#BFDBFE",
            backgroundColor: "#EFF6FF",
          }}
        >
          <Text style={{ color: "#1E40AF", fontSize: 12, fontWeight: "700" }}>{error}</Text>
        </View>
      )}

      {!!stats.length && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 9, marginTop: 13 }}>
          {stats.slice(0, 4).map((stat) => (
            <View
              key={stat.title}
              style={{
                width: "48%",
                minHeight: 86,
                padding: 12,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: palette.cardBorder,
                backgroundColor: palette.card,
              }}
            >
              <Text numberOfLines={1} style={{ color: palette.inkSoft, fontSize: 11, fontWeight: "800" }}>
                {stat.title}
              </Text>
              <Text style={{ color: palette.accentDeep, fontSize: 22, fontWeight: "900", marginTop: 7 }}>
                {loading ? "…" : stat.value}
              </Text>
              {!!stat.subtitle && (
                <Text numberOfLines={1} style={{ color: palette.inkFaint, fontSize: 10, marginTop: 2 }}>
                  {stat.subtitle}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}

      {action && (
        <View
          style={{
            marginTop: 13,
            padding: 15,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: palette.cardBorder,
            backgroundColor: palette.card,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
          }}
        >
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 13,
              backgroundColor: palette.tile,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name={action.icon || icon} size={22} color={palette.accentDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.inkSoft, fontSize: 11, fontWeight: "800" }}>
              {action.label}
            </Text>
            <Text numberOfLines={1} style={{ color: palette.ink, fontSize: 16, fontWeight: "900", marginTop: 3 }}>
              {action.title}
            </Text>
            {!!action.subtitle && (
              <Text numberOfLines={2} style={{ color: palette.inkSoft, fontSize: 11, marginTop: 3 }}>
                {action.subtitle}
              </Text>
            )}
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={action.onPress}
            style={{
              paddingVertical: 10,
              paddingHorizontal: 12,
              borderRadius: 11,
              backgroundColor: palette.accentDeep,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "900" }}>{action.button}</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={{ marginTop: 20, marginBottom: 10 }}>
        <Text style={{ color: palette.ink, fontSize: 17, fontWeight: "900" }}>Quick access</Text>
        <Text style={{ color: palette.inkSoft, fontSize: 11, marginTop: 3 }}>Your portal tools and daily tasks</Text>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
        {modules.map((module) => (
          <TouchableOpacity
            key={module.title}
            accessibilityRole="button"
            onPress={() => onModulePress(module)}
            style={{
              width: "48%",
              minHeight: 64,
              marginBottom: 9,
              paddingHorizontal: 11,
              borderRadius: 15,
              borderWidth: 1,
              borderColor: palette.cardBorder,
              backgroundColor: palette.card,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <View
              style={{
                width: 35,
                height: 35,
                borderRadius: 11,
                backgroundColor: palette.tile,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Ionicons name={module.icon} size={19} color={palette.accentDeep} />
            </View>
            <Text numberOfLines={2} style={{ flex: 1, color: palette.ink, fontSize: 11, fontWeight: "800" }}>
              {module.title}
            </Text>
            <Ionicons name="chevron-forward" size={15} color={palette.inkFaint} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
