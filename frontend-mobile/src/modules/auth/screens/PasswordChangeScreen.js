import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useAuth } from "../../../auth/AuthContext";

const colors = {
  ink: "#24243A",
  muted: "#85859A",
  line: "#E9E9F1",
  blue: "#3737D9",
  white: "#FFFFFF",
};

export default function PasswordChangeScreen() {
  const { completePasswordChange, logout } = useAuth();
  const [values, setValues] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = (key, value) => setValues((current) => ({ ...current, [key]: value }));

  async function submit() {
    setError("");
    if (!values.currentPassword || !values.newPassword || !values.confirmPassword) {
      setError("Enter your current password and choose a new password.");
      return;
    }
    if (values.newPassword.length < 6) {
      setError("Your new password must contain at least 6 characters.");
      return;
    }
    if (values.newPassword !== values.confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }

    setSaving(true);
    try {
      await completePasswordChange(values);
    } catch (requestError) {
      setError(requestError?.message || "Could not update your password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#FFFFFF" }}
    >
      <View style={{ padding: 24, borderRadius: 24, backgroundColor: colors.white }}>
        <Text style={{ color: colors.ink, fontSize: 24, fontWeight: "900" }}>Change your password</Text>
        <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 20 }}>
          Set a private password before opening any school modules.
        </Text>
        {[
          ["currentPassword", "Current password"],
          ["newPassword", "New password"],
          ["confirmPassword", "Confirm new password"],
        ].map(([key, label]) => (
          <View key={key} style={{ marginBottom: 14 }}>
            <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "800", marginBottom: 7 }}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              value={values[key]}
              onChangeText={(value) => update(key, value)}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={label}
              placeholderTextColor={colors.muted}
              style={{
                minHeight: 50,
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 12,
                paddingHorizontal: 13,
                color: colors.ink,
              }}
            />
          </View>
        ))}
        {!!error && <Text accessibilityRole="alert" style={{ color: "#B42318", marginBottom: 14 }}>{error}</Text>}
        <TouchableOpacity
          accessibilityRole="button"
          disabled={saving}
          onPress={submit}
          style={{
            height: 52,
            borderRadius: 13,
            backgroundColor: colors.blue,
            alignItems: "center",
            justifyContent: "center",
            opacity: saving ? 0.7 : 1,
          }}
        >
          <Text style={{ color: colors.white, fontSize: 15, fontWeight: "800" }}>
            {saving ? "Updating..." : "Update password"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" onPress={logout} style={{ alignItems: "center", padding: 14 }}>
          <Text style={{ color: colors.muted, fontWeight: "700" }}>Sign out</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
