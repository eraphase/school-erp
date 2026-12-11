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
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import { useAuth } from "../../../auth/AuthContext";

const colors = {
  blue: "#3737D9",
  ink: "#24243A",
  muted: "#85859A",
  line: "#E9E9F1",
  canvas: "#FFFFFF",
  white: "#FFFFFF",
};

export default function LoginScreen() {
  const { login, loading } = useAuth();
  const { height } = useWindowDimensions();
  const [page, setPage] = useState("welcome");
  const [schoolCode, setSchoolCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  async function handleLogin() {
    if (!schoolCode.trim() || !username.trim() || !password) {
      Alert.alert("Login Failed", "Enter your school code, user ID, and password.");
      return;
    }

    try {
      await login(schoolCode.trim().toUpperCase(), username.trim(), password);
    } catch (error) {
      Alert.alert("Login Failed", error.message);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: 22,
          }}
        >
          <View
            style={{
              height: Math.max(330, Math.min(height * 0.48, 410)),
              paddingTop: Platform.OS === "android" ? 48 : 64,
              paddingHorizontal: 28,
              backgroundColor: colors.canvas,
            }}
          >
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
                  backgroundColor: colors.white,
                  borderWidth: 1,
                  borderColor: colors.line,
                }}
              >
                <Ionicons name="arrow-back" size={22} color={colors.ink} />
              </TouchableOpacity>
            ) : (
              <View
                style={{
                  alignSelf: "flex-end",
                  paddingHorizontal: 13,
                  paddingVertical: 8,
                  borderRadius: 18,
                  backgroundColor: "#F8FAFC",
                  borderWidth: 1,
                  borderColor: colors.line,
                }}
              >
                <Text style={{ color: colors.ink, fontSize: 10, fontWeight: "800", letterSpacing: 1.4 }}>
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
                  backgroundColor: "#EFF6FF",
                  borderWidth: 1,
                  borderColor: "#DBEAFE",
                  transform: [{ rotate: "-5deg" }],
                }}
              >
                <Ionicons
                  name={page === "welcome" ? "school-outline" : "person-circle-outline"}
                  size={52}
                  color={colors.blue}
                />
              </View>
              <Text
                style={{
                  marginTop: 16,
                  color: colors.ink,
                  fontSize: 28,
                  fontWeight: "900",
                  letterSpacing: 1.2,
                }}
              >
                ERA PHASE
              </Text>
              <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700", letterSpacing: 3, marginTop: 5 }}>
                SCHOOL ERP
              </Text>
            </View>

            <Text
              style={{
                position: "absolute",
                bottom: 82,
                alignSelf: "center",
                color: colors.muted,
                fontSize: 17,
                fontWeight: "800",
                letterSpacing: 0.2,
              }}
            >
              {page === "welcome" ? "Learning starts here" : "Your school, in sync"}
            </Text>
          </View>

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
                schoolCode={schoolCode}
                setSchoolCode={setSchoolCode}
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
  schoolCode,
  setSchoolCode,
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
        label="School Code"
        icon="school-outline"
        placeholder="Enter your school code"
        value={schoolCode}
        onChangeText={(value) => setSchoolCode(value.toUpperCase())}
        autoCapitalize="characters"
        returnKeyType="next"
      />
      <InputField
        label="User ID"
        icon="person-outline"
        placeholder="Enter your user ID"
        value={username}
        onChangeText={(value) => setUsername(value.toUpperCase())}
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
        Sign in with your school code and ERP account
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
          placeholderTextColor="#64748B"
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
