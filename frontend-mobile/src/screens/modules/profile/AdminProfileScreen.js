import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";

import { apiRequest } from "../../../api/apiClient";
import { useAuth } from "../../../auth/AuthContext";
import PageHeader from "../../../components/cards/PageHeader";

const PHOTO_SIZES = [
  { label: "Small", pixels: 320 },
  { label: "Medium", pixels: 640 },
  { label: "Large", pixels: 1024 },
];

const cleanName = (user) =>
  String(user?.displayName || user?.name || user?.adminProfile?.name || "").trim();

export default function AdminProfileScreen({ user }) {
  const { applySessionUpdate } = useAuth();
  const [name, setName] = useState(() => cleanName(user));
  const [namePassword, setNamePassword] = useState("");
  const [usernameSuffix, setUsernameSuffix] = useState(() =>
    String(user?.username || "").replace(/^ADM-/i, "")
  );
  const [usernamePassword, setUsernamePassword] = useState("");
  const [schoolCode, setSchoolCode] = useState(() => String(user?.schoolCode || "").toUpperCase());
  const [schoolCodePassword, setSchoolCodePassword] = useState("");
  const [codeStatus, setCodeStatus] = useState(null);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [editor, setEditor] = useState(null);
  const [photoSaving, setPhotoSaving] = useState(false);

  const displayName = cleanName(user) || "Administrator";
  const initials = useMemo(
    () => displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
    [displayName]
  );
  const joiningDate = user?.joiningDate
    ? new Date(user.joiningDate).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })
    : "Not available";

  function clearFeedback() {
    setError("");
    setSuccess("");
  }

  async function updateName() {
    clearFeedback();
    setSaving("name");
    try {
      const session = await apiRequest("/auth/profile/name", {
        method: "PATCH",
        body: JSON.stringify({ displayName: name.trim(), currentPassword: namePassword }),
      });
      await applySessionUpdate(session);
      setName(String(session.displayName || name.trim()));
      setNamePassword("");
      setSuccess("Admin name updated.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving("");
    }
  }

  async function updateUsername() {
    clearFeedback();
    setSaving("username");
    try {
      const session = await apiRequest("/auth/profile/username", {
        method: "PATCH",
        body: JSON.stringify({ username: usernameSuffix, currentPassword: usernamePassword }),
      });
      await applySessionUpdate(session);
      setUsernameSuffix(String(session.username || "").replace(/^ADM-/i, ""));
      setUsernamePassword("");
      setSuccess("Username updated. Use the new username next time you sign in.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving("");
    }
  }

  async function checkSchoolCode() {
    clearFeedback();
    setCodeStatus({ type: "checking", message: "" });
    try {
      const result = await apiRequest(
        `/auth/profile/school-code-availability?code=${encodeURIComponent(schoolCode.trim())}`
      );
      if (result.isCurrent) {
        setCodeStatus({ type: "current", message: "This is already your current school code." });
      } else if (result.available) {
        setCodeStatus({ type: "available", message: "This school code is available." });
      } else {
        setCodeStatus({ type: "taken", message: "This school code is already in use." });
      }
    } catch (requestError) {
      setCodeStatus({ type: "error", message: requestError.message });
    }
  }

  async function updateSchoolCode() {
    clearFeedback();
    setSaving("schoolCode");
    try {
      const session = await apiRequest("/auth/profile/school-code", {
        method: "PATCH",
        body: JSON.stringify({ schoolCode: schoolCode.trim(), currentPassword: schoolCodePassword }),
      });
      await applySessionUpdate(session);
      setSchoolCode(String(session.schoolCode || schoolCode).toUpperCase());
      setSchoolCodePassword("");
      setCodeStatus({ type: "current", message: "School code updated. Use it next time you sign in." });
    } catch (requestError) {
      setCodeStatus({ type: "error", message: requestError.message });
    } finally {
      setSaving("");
    }
  }

  async function choosePhoto() {
    clearFeedback();
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Allow photo library access to choose a profile picture.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 1,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      setEditor({ uri: result.assets[0].uri, rotation: 0, pixels: 640 });
    } catch (pickerError) {
      setError(`Could not open photo library: ${pickerError.message}`);
    }
  }

  function rotatePhoto(amount) {
    setEditor((current) => ({
      ...current,
      rotation: ((current.rotation + amount) % 360 + 360) % 360,
    }));
  }

  async function savePhoto() {
    if (!editor || photoSaving) return;
    clearFeedback();
    setPhotoSaving(true);
    try {
      const result = await ImageManipulator.manipulateAsync(
        editor.uri,
        [
          ...(editor.rotation ? [{ rotate: editor.rotation }] : []),
          { resize: { width: editor.pixels, height: editor.pixels } },
        ],
        { compress: 0.86, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      const photoFile = new File(result.uri);
      const formData = new FormData();
      formData.append("photo", photoFile, "profile-photo.jpg");
      const session = await apiRequest("/auth/profile-photo", {
        method: "PATCH",
        body: formData,
      });
      await applySessionUpdate(session);
      setEditor(null);
      setSuccess("Profile picture saved.");
    } catch (photoError) {
      setError(`Profile picture could not be saved: ${photoError.message}`);
    } finally {
      setPhotoSaving(false);
    }
  }

  return (
    <View style={styles.screen}>
      <PageHeader title="Admin Profile" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        {(error || success) && (
          <View style={[styles.feedback, error ? styles.feedbackError : styles.feedbackSuccess]}>
            <Ionicons
              name={error ? "alert-circle-outline" : "checkmark-circle-outline"}
              size={18}
              color={error ? "#B91C1C" : "#166534"}
            />
            <Text style={[styles.feedbackText, error ? styles.feedbackErrorText : styles.feedbackSuccessText]}>
              {error || success}
            </Text>
          </View>
        )}

        <View style={styles.identityCard}>
          <View style={styles.avatar}>
            {user?.photoDataUrl || user?.adminProfile?.photoDataUrl ? (
              <Image
                source={{ uri: user.photoDataUrl || user.adminProfile.photoDataUrl }}
                style={styles.avatarImage}
              />
            ) : (
              <Text style={styles.avatarInitials}>{initials}</Text>
            )}
          </View>
          <View style={styles.identityInfo}>
            <Text style={styles.identityName}>{displayName}</Text>
            <Text style={styles.identityRole}>SCHOOL ADMINISTRATOR</Text>
            <Text style={styles.identityUsername}>{user?.username || "Admin account"}</Text>
          </View>
          <TouchableOpacity onPress={choosePhoto} style={styles.photoButton}>
            <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
            <Text style={styles.photoButtonText}>Edit photo</Text>
          </TouchableOpacity>
        </View>

        <ProfileSection title="Personal details" icon="person-outline">
          <ProfileField label="Full name" value={name} onChangeText={setName} placeholder="Admin full name" />
          <ProfileField
            label="Confirm with current password"
            value={namePassword}
            onChangeText={setNamePassword}
            placeholder="Current password"
            secureTextEntry
          />
          <PrimaryAction
            label="Save name"
            loading={saving === "name"}
            disabled={!name.trim() || !namePassword || name.trim() === displayName}
            onPress={updateName}
          />
        </ProfileSection>

        <ProfileSection title="System identification" icon="shield-checkmark-outline">
          <ReadOnlyField label="School ID / Login code" value={user?.schoolCode || "Not assigned"} />
          <ReadOnlyField label="School registry ID" value={user?.schoolId || "Not assigned"} />
        </ProfileSection>

        <ProfileSection title="Change admin username" icon="at-outline">
          <View style={styles.usernameInput}>
            <View style={styles.usernamePrefix}><Text style={styles.usernamePrefixText}>ADM-</Text></View>
            <TextInput
              value={usernameSuffix}
              onChangeText={setUsernameSuffix}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={32}
              placeholder="Username"
              placeholderTextColor="#94A3B8"
              style={styles.usernameField}
            />
          </View>
          <Text style={styles.hint}>Your login ID will keep the required ADM- prefix.</Text>
          <ProfileField
            label="Confirm with current password"
            value={usernamePassword}
            onChangeText={setUsernamePassword}
            placeholder="Current password"
            secureTextEntry
          />
          <PrimaryAction
            label="Save username"
            loading={saving === "username"}
            disabled={!usernameSuffix.trim() || !usernamePassword || `ADM-${usernameSuffix.trim().toUpperCase()}` === user?.username}
            onPress={updateUsername}
          />
        </ProfileSection>

        <ProfileSection title="Change school code" icon="business-outline">
          <ProfileField
            label="School login code"
            value={schoolCode}
            onChangeText={(value) => {
              setSchoolCode(value.toUpperCase());
              setCodeStatus(null);
            }}
            placeholder="SCHOOL-CODE"
            autoCapitalize="characters"
            maxLength={40}
          />
          <Text style={styles.hint}>Use 2–40 letters, numbers, hyphens, or underscores.</Text>
          {codeStatus?.message ? (
            <Text style={[styles.statusText, codeStatus.type === "available" || codeStatus.type === "current" ? styles.successText : styles.errorText]}>
              {codeStatus.message}
            </Text>
          ) : null}
          <View style={styles.actionRow}>
            <SecondaryAction
              label="Check availability"
              onPress={checkSchoolCode}
              loading={codeStatus?.type === "checking"}
              disabled={!schoolCode.trim()}
            />
            <PrimaryAction
              label="Save code"
              loading={saving === "schoolCode"}
              disabled={codeStatus?.type !== "available" || !schoolCodePassword}
              onPress={updateSchoolCode}
            />
          </View>
          <ProfileField
            label="Confirm with current password"
            value={schoolCodePassword}
            onChangeText={setSchoolCodePassword}
            placeholder="Current password"
            secureTextEntry
          />
        </ProfileSection>

        <ProfileSection title="Communication profiles" icon="mail-outline">
          <ReadOnlyField label="Primary email contact" value={user?.email || "Not updated"} />
          <ReadOnlyField label="Mobile contact" value={user?.mobile || "Not updated"} />
          <ReadOnlyField label="Department" value={user?.department || "Not assigned"} />
        </ProfileSection>

        <ProfileSection title="Registry timeline" icon="calendar-outline">
          <ReadOnlyField label="Account initialized" value={joiningDate} />
          <ReadOnlyField label="Account status" value="Online and active" />
        </ProfileSection>
      </ScrollView>

      <Modal visible={Boolean(editor)} transparent animationType="slide" onRequestClose={() => setEditor(null)}>
        {editor && (
          <View style={styles.modalBackdrop}>
            <View style={styles.editorCard}>
              <View style={styles.editorHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.editorTitle}>Edit profile picture</Text>
                  <Text style={styles.editorSubtitle}>Crop, rotate, and choose image size.</Text>
                </View>
                <TouchableOpacity onPress={() => setEditor(null)} accessibilityLabel="Close photo editor">
                  <Ionicons name="close-circle" size={28} color="#64748B" />
                </TouchableOpacity>
              </View>
              <View style={styles.previewFrame}>
                <Image
                  source={{ uri: editor.uri }}
                  resizeMode="cover"
                  style={[styles.previewImage, { transform: [{ rotate: `${editor.rotation}deg` }] }]}
                />
              </View>
              <Text style={styles.controlLabel}>Rotate</Text>
              <View style={styles.actionRow}>
                <SecondaryAction icon="rotate-left-outline" label="Left" onPress={() => rotatePhoto(-90)} />
                <SecondaryAction icon="rotate-right-outline" label="Right" onPress={() => rotatePhoto(90)} />
              </View>
              <Text style={styles.controlLabel}>Image size</Text>
              <View style={styles.actionRow}>
                {PHOTO_SIZES.map((size) => (
                  <TouchableOpacity
                    key={size.pixels}
                    onPress={() => setEditor((current) => ({ ...current, pixels: size.pixels }))}
                    style={[styles.sizeButton, editor.pixels === size.pixels && styles.sizeButtonActive]}
                  >
                    <Text style={[styles.sizeButtonText, editor.pixels === size.pixels && styles.sizeButtonTextActive]}>
                      {size.label}
                    </Text>
                    <Text style={[styles.sizeHint, editor.pixels === size.pixels && styles.sizeButtonTextActive]}>
                      {size.pixels}px
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.editorFooter}>
                <SecondaryAction label="Cancel" onPress={() => setEditor(null)} />
                <PrimaryAction label="Save photo" icon="checkmark" loading={photoSaving} onPress={savePhoto} />
              </View>
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
}

function ProfileSection({ title, icon, children }) {
  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={18} color="#2563EB" />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ProfileField({ label, ...props }) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        {...props}
        style={styles.input}
        placeholderTextColor="#94A3B8"
        autoCorrect={false}
      />
    </View>
  );
}

function ReadOnlyField({ label, value }) {
  return (
    <View style={styles.readOnlyField}>
      <Text style={styles.readOnlyLabel}>{label}</Text>
      <Text selectable style={styles.readOnlyValue}>{String(value)}</Text>
    </View>
  );
}

function PrimaryAction({ label, icon, loading, disabled, onPress }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.primaryButton, (disabled || loading) && styles.buttonDisabled]}
    >
      {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : icon ? <Ionicons name={icon} size={17} color="#FFFFFF" /> : null}
      <Text style={styles.primaryButtonText}>{loading ? "Saving…" : label}</Text>
    </TouchableOpacity>
  );
}

function SecondaryAction({ label, icon, loading, disabled, onPress }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.secondaryButtonAction, (disabled || loading) && styles.buttonDisabled]}
    >
      {loading ? <ActivityIndicator size="small" color="#2563EB" /> : icon ? <Ionicons name={icon} size={17} color="#2563EB" /> : null}
      <Text style={styles.secondaryButtonActionText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = {
  screen: { flex: 1, backgroundColor: "#FFFFFF" },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  feedback: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderWidth: 1, borderRadius: 13 },
  feedbackError: { borderColor: "#FECACA", backgroundColor: "#FEF2F2" },
  feedbackSuccess: { borderColor: "#BBF7D0", backgroundColor: "#F0FDF4" },
  feedbackText: { flex: 1, fontSize: 12, lineHeight: 18, fontWeight: "600" },
  feedbackErrorText: { color: "#B91C1C" },
  feedbackSuccessText: { color: "#166534" },
  identityCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15, backgroundColor: "#17191B", borderRadius: 20 },
  avatar: { width: 72, height: 72, alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 36, borderWidth: 2, borderColor: "#FFFFFF", backgroundColor: "#DBEAFE" },
  avatarImage: { width: "100%", height: "100%" },
  avatarInitials: { color: "#1D4ED8", fontSize: 22, fontWeight: "900" },
  identityInfo: { flex: 1, minWidth: 0 },
  identityName: { color: "#FFFFFF", fontSize: 16, fontWeight: "900" },
  identityRole: { marginTop: 4, color: "#BFDBFE", fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  identityUsername: { marginTop: 4, color: "#CBD5E1", fontSize: 10, fontWeight: "600" },
  photoButton: { alignItems: "center", justifyContent: "center", gap: 3, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 11, backgroundColor: "#2563EB" },
  photoButtonText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },
  sectionCard: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: "#E2E8F0", backgroundColor: "#FFFFFF", shadowColor: "#0F172A", shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "#E2E8F0" },
  sectionTitle: { color: "#17191B", fontSize: 13, fontWeight: "900" },
  sectionBody: { gap: 10, paddingTop: 11 },
  fieldGroup: { gap: 5 },
  fieldLabel: { color: "#475569", fontSize: 10, fontWeight: "800" },
  input: { minHeight: 44, paddingHorizontal: 11, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 11, backgroundColor: "#FFFFFF", color: "#0F172A", fontSize: 13 },
  hint: { marginTop: -4, color: "#64748B", fontSize: 9, lineHeight: 14 },
  usernameInput: { flexDirection: "row", minHeight: 44, overflow: "hidden", borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 11, backgroundColor: "#FFFFFF" },
  usernamePrefix: { justifyContent: "center", paddingHorizontal: 12, borderRightWidth: 1, borderRightColor: "#E2E8F0", backgroundColor: "#F8FAFC" },
  usernamePrefixText: { color: "#475569", fontSize: 12, fontWeight: "900" },
  usernameField: { flex: 1, paddingHorizontal: 11, color: "#0F172A", fontSize: 13, fontWeight: "700" },
  readOnlyField: { paddingHorizontal: 11, paddingVertical: 9, borderRadius: 10, backgroundColor: "#F8FAFC" },
  readOnlyLabel: { color: "#64748B", fontSize: 9, fontWeight: "700" },
  readOnlyValue: { marginTop: 3, color: "#17191B", fontSize: 12, fontWeight: "700" },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  primaryButton: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 14, borderRadius: 11, backgroundColor: "#2563EB" },
  primaryButtonText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  secondaryButtonAction: { minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 12, borderWidth: 1, borderColor: "#BFDBFE", borderRadius: 11, backgroundColor: "#EFF6FF" },
  secondaryButtonActionText: { color: "#1D4ED8", fontSize: 10, fontWeight: "800" },
  buttonDisabled: { opacity: 0.5 },
  errorText: { color: "#B91C1C" },
  successText: { color: "#166534" },
  statusText: { fontSize: 10, fontWeight: "700" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.55)" },
  editorCard: { padding: 18, paddingBottom: 30, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#FFFFFF" },
  editorHeader: { flexDirection: "row", alignItems: "flex-start", marginBottom: 14 },
  editorTitle: { color: "#17191B", fontSize: 17, fontWeight: "900" },
  editorSubtitle: { marginTop: 3, color: "#64748B", fontSize: 10 },
  previewFrame: { width: 220, height: 220, alignSelf: "center", overflow: "hidden", borderRadius: 16, borderWidth: 1, borderColor: "#CBD5E1", backgroundColor: "#F1F5F9" },
  previewImage: { width: "100%", height: "100%" },
  controlLabel: { marginTop: 14, marginBottom: 7, color: "#334155", fontSize: 11, fontWeight: "900" },
  sizeButton: { flex: 1, alignItems: "center", paddingVertical: 9, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 10, backgroundColor: "#FFFFFF" },
  sizeButtonActive: { borderColor: "#2563EB", backgroundColor: "#EFF6FF" },
  sizeButtonText: { color: "#334155", fontSize: 10, fontWeight: "900" },
  sizeHint: { marginTop: 2, color: "#64748B", fontSize: 8, fontWeight: "700" },
  sizeButtonTextActive: { color: "#1D4ED8" },
  editorFooter: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 16 },
};
