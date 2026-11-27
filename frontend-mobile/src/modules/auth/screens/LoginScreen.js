import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "../../../auth/AuthContext";

const colors = {
  blue: "#3737D9",
  blueDark: "#2525B8",
  violet: "#7777ED",
  ink: "#24243A",
  muted: "#85859A",
  line: "#E9E9F1",
  canvas: "#F0F1FB",
  white: "#FFFFFF",
};

export default function LoginScreen() {
  const { login, loading } = useAuth();
  const { height } = useWindowDimensions();
  const [page, setPage] = useState("welcome");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  async function handleLogin() {
    try {
      await login(username.trim(), password);
    } catch (error) {
      Alert.alert("Login Failed", error.message);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <StatusBar style="light" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: 22,
          }}
        >
          <LinearGradient
            colors={[colors.blue, colors.blueDark, colors.violet]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              height: Math.max(330, Math.min(height * 0.48, 410)),
              paddingTop: Platform.OS === "android" ? 48 : 64,
              paddingHorizontal: 28,
              borderBottomLeftRadius: 38,
              borderBottomRightRadius: 38,
              overflow: "hidden",
            }}
          >
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                width: 250,
                height: 250,
                borderRadius: 125,
                top: -105,
                right: -80,
                backgroundColor: "rgba(255,255,255,0.09)",
              }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                width: 190,
                height: 190,
                borderRadius: 95,
                bottom: -95,
                left: -68,
                backgroundColor: "rgba(255,255,255,0.07)",
              }}
            />

            {page === "login" ? (
              <TouchableOpacity
                onPress={() => setPage("welcome")}
                accessibilityRole="button"
                accessibilityLabel="Back to get started"
                hitSlop={12}
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 15,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "rgba(255,255,255,0.15)",
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.2)",
                }}
              >
                <Ionicons name="arrow-back" size={22} color={colors.white} />
              </TouchableOpacity>
            ) : (
              <View
                style={{
                  alignSelf: "flex-end",
                  paddingHorizontal: 13,
                  paddingVertical: 8,
                  borderRadius: 18,
                  backgroundColor: "rgba(255,255,255,0.15)",
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.18)",
                }}
              >
                <Text style={{ color: colors.white, fontSize: 10, fontWeight: "800", letterSpacing: 1.4 }}>
                  SCHOOL PORTAL
                </Text>
              </View>
            )}

            <View style={{ alignItems: "center", marginTop: page === "login" ? 30 : 22 }}>
              <View
                style={{
                  width: 94,
                  height: 94,
                  borderRadius: 32,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "rgba(255,255,255,0.16)",
                  borderWidth: 1,
                  borderColor: "rgba(255,255,255,0.3)",
                  transform: [{ rotate: "-5deg" }],
                }}
              >
                <Ionicons
                  name={page === "welcome" ? "school-outline" : "person-circle-outline"}
                  size={52}
                  color={colors.white}
                />
              </View>
              <Text
                style={{
                  marginTop: 16,
                  color: colors.white,
                  fontSize: 28,
                  fontWeight: "900",
                  letterSpacing: 1.2,
                }}
              >
                ERA PHASE
              </Text>
              <Text style={{ color: "rgba(255,255,255,0.78)", fontSize: 11, fontWeight: "700", letterSpacing: 3, marginTop: 5 }}>
                SCHOOL ERP
              </Text>
            </View>

            <Text
              style={{
                position: "absolute",
                bottom: 82,
                alignSelf: "center",
                color: "rgba(255,255,255,0.96)",
                fontSize: 17,
                fontWeight: "800",
                letterSpacing: 0.2,
              }}
            >
              {page === "welcome" ? "Learning starts here" : "Your school, in sync"}
            </Text>
          </LinearGradient>

          <View
            style={{
              marginTop: -54,
              marginHorizontal: 20,
              paddingHorizontal: 23,
              paddingTop: 26,
              paddingBottom: 24,
              minHeight: page === "welcome" ? 310 : 330,
              borderRadius: 28,
              backgroundColor: colors.white,
              borderWidth: 1,
              borderColor: "rgba(225,226,240,0.8)",
              shadowColor: "#25255D",
              shadowOpacity: 0.12,
              shadowRadius: 22,
              shadowOffset: { width: 0, height: 9 },
              elevation: 6,
            }}
          >
            {page === "welcome" ? (
              <WelcomePage onGetStarted={() => setPage("login")} />
            ) : (
              <LoginPage
                username={username}
                setUsername={setUsername}
                password={password}
                setPassword={setPassword}
                showPassword={showPassword}
                setShowPassword={setShowPassword}
                loading={loading}
                onLogin={handleLogin}
              />
            )}
          </View>

          <Text
            style={{
              marginTop: 18,
              textAlign: "center",
              color: colors.muted,
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 1.1,
            }}
          >
            ERA PHASE  ·  SCHOOL ERP
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function WelcomePage({ onGetStarted }) {
  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          width: 94,
          height: 72,
          marginTop: -2,
          marginBottom: 18,
          borderRadius: 23,
          backgroundColor: "#F1F1FF",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            position: "absolute",
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: "#E2E4FF",
          }}
        />
        <Ionicons name="book-outline" size={33} color={colors.blue} />
        <View
          style={{
            position: "absolute",
            right: 12,
            bottom: 9,
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: colors.blue,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 2,
            borderColor: colors.white,
          }}
        >
          <Ionicons name="checkmark" size={13} color={colors.white} />
        </View>
      </View>

      <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 1.5 }}>
        WELCOME TO
      </Text>
      <Text style={{ color: colors.ink, fontSize: 25, fontWeight: "900", marginTop: 6 }}>
        ERA PHASE
      </Text>
      <Text
        style={{
          color: colors.muted,
          fontSize: 14,
          lineHeight: 21,
          textAlign: "center",
          marginTop: 10,
          maxWidth: 280,
        }}
      >
        School updates, learning, and everyday tasks — all in one place.
      </Text>

      <TouchableOpacity
        onPress={onGetStarted}
        activeOpacity={0.85}
        accessibilityRole="button"
        style={{
          alignSelf: "stretch",
          height: 54,
          marginTop: 24,
          borderRadius: 15,
          backgroundColor: colors.blue,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          shadowColor: colors.blue,
          shadowOpacity: 0.22,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 6 },
          elevation: 4,
        }}
      >
        <Text style={{ color: colors.white, fontSize: 15, fontWeight: "800", marginRight: 9 }}>
          Get Started
        </Text>
        <Ionicons name="arrow-forward" size={18} color={colors.white} />
      </TouchableOpacity>
      <Text style={{ color: "#A0A0B1", fontSize: 11, marginTop: 13 }}>
        Sign in with your school account
      </Text>
    </View>
  );
}

function LoginPage({
  username,
  setUsername,
  password,
  setPassword,
  showPassword,
  setShowPassword,
  loading,
  onLogin,
}) {
  return (
    <View>
      <View style={{ alignItems: "center", marginBottom: 23 }}>
        <Text style={{ color: colors.ink, fontSize: 25, fontWeight: "900" }}>
          Welcome Back
        </Text>
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 6 }}>
          Enter your details below
        </Text>
      </View>

      <InputField
        label="Username"
        icon="person-outline"
        placeholder="Enter your username"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="characters"
        returnKeyType="next"
      />
      <InputField
        label="Password"
        icon="lock-closed-outline"
        placeholder="Enter your password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!showPassword}
        returnKeyType="go"
        onSubmitEditing={onLogin}
        rightIcon={
          <TouchableOpacity
            onPress={() => setShowPassword((visible) => !visible)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? "Hide password" : "Show password"}
            hitSlop={10}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={colors.muted}
            />
          </TouchableOpacity>
        }
      />

      <TouchableOpacity
        onPress={onLogin}
        activeOpacity={0.85}
        disabled={loading}
        accessibilityRole="button"
        style={{
          height: 54,
          borderRadius: 15,
          backgroundColor: colors.blue,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          marginTop: 4,
        }}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <>
            <Text style={{ color: colors.white, fontSize: 15, fontWeight: "800", marginRight: 9 }}>
              Sign in
            </Text>
            <Ionicons name="arrow-forward" size={18} color={colors.white} />
          </>
        )}
      </TouchableOpacity>
      <Text style={{ color: colors.muted, fontSize: 11, textAlign: "center", marginTop: 17 }}>
        Sign in with your ERA PHASE school account
      </Text>
    </View>
  );
}

function InputField({
  label,
  icon,
  placeholder,
  value,
  onChangeText,
  autoCapitalize = "none",
  secureTextEntry = false,
  returnKeyType = "done",
  onSubmitEditing,
  rightIcon,
}) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={{ marginBottom: 15 }}>
      <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "800", marginBottom: 7 }}>
        {label}
      </Text>
      <View
        style={{
          minHeight: 53,
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: colors.white,
          borderRadius: 13,
          borderWidth: 1,
          borderColor: focused ? colors.blue : colors.line,
          paddingHorizontal: 13,
        }}
      >
        <Ionicons
          name={icon}
          size={19}
          color={focused ? colors.blue : colors.muted}
          style={{ marginRight: 10 }}
        />
        <TextInput
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColor="#A0A0B1"
          value={value}
          onChangeText={onChangeText}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          secureTextEntry={secureTextEntry}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            flex: 1,
            minHeight: 51,
            color: colors.ink,
            fontSize: 14,
            fontWeight: "600",
            paddingVertical: 0,
          }}
        />
        {rightIcon}
      </View>
    </View>
  );
}
