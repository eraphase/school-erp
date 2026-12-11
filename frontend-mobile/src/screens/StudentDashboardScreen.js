import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  Dimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../auth/AuthContext";
import { useDashboardSummary } from "../hooks/useDashboardSummary";
import { studentModules, bottomTabs } from "../data/modules";
import { getActiveStudentProfile } from "../shared/profile";
import { colors } from "../shared/theme/colors";
import { glassColors } from "../shared/theme/glass";
import AuroraBackground from "../shared/components/AuroraBackground";
import GlassCard from "../shared/components/GlassCard";
import PortalDashboardHome from "../shared/components/PortalDashboardHome";

const logo = require("../../assets/images/logo.png");
const width = Dimensions.get("window").width;

const emptyStats = (loading) => [
  { title: "Attendance", value: loading ? "..." : "0%", subtitle: "No data", color: "#22C55E" },
  { title: "Assignments", value: loading ? "..." : "0", subtitle: "Active", color: "#F97316" },
  { title: "Notices", value: loading ? "..." : "0", subtitle: "Unread", color: "#2563EB" },
];

export default function StudentDashboardScreen() {
  const { user, logout, openStudentModule, selectStudent } = useAuth();
  const { summary, loading, error } = useDashboardSummary();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("home");

  function openModule(title) {
    if (title === "Home" || title === "Dashboard (Home)") return setActiveTab("home");
    if (title === "Profile") return openStudentModule("Profile");
    openStudentModule(title);
  }

  const noticeCount = summary?.stats?.find((item) => item.title === "Notices")?.value || "0";

  return (
    <View style={{ flex: 1 }}>
      <AuroraBackground />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 100 }}>
        <View style={{ paddingTop: 50, paddingHorizontal: 18, minHeight: 180 }}>
          <Header onMenu={() => setDrawerOpen(true)} onNotices={() => openModule("Notifications")} noticeCount={noticeCount} />

          {activeTab === "home" && (
            <HomeContent user={user} summary={summary} loading={loading} error={error} openModule={openModule} />
          )}

          {activeTab === "profile" && (
            <SimpleTabPage
              title="Profile"
              icon="person-circle-outline"
              profile={getActiveStudentProfile(user)}
              logout={logout}
            />
          )}
        </View>
      </ScrollView>

      <BottomTabs activeTab={activeTab} setActiveTab={setActiveTab} openModule={openModule} />

      <Drawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        openModule={(title) => {
          setDrawerOpen(false);
          openModule(title);
        }}
        user={user}
        selectStudent={selectStudent}
        logout={logout}
      />
    </View>
  );
}

function Header({ onMenu, onNotices, noticeCount }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <TouchableOpacity onPress={onMenu}>
        <Ionicons name="menu-outline" size={35} color="#0F172A" />
      </TouchableOpacity>

      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Image source={logo} resizeMode="contain" style={{ width: 46, height: 46, marginRight: 8 }} />
        <Text style={{ fontSize: 18, fontWeight: "900", color: "#102A83" }}>Era Phase ERP</Text>
      </View>

      <TouchableOpacity onPress={onNotices}>
        <View>
          <Ionicons name="notifications-outline" size={28} color="#0F172A" />
          <View
            style={{
              position: "absolute",
              right: -4,
              top: -6,
              minWidth: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: glassColors.danger,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 5,
            }}
          >
            <Text style={{ color: "#fff", fontSize: 11, fontWeight: "900" }}>{noticeCount}</Text>
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );
}

function HomeContent({ user, summary, loading, error, openModule }) {
  const activeStudent = getActiveStudentProfile(user) || {};
  const profile = summary?.profile || {};
  const action = summary?.action || {};
  const studentName = profile.displayName || activeStudent.displayName || user?.displayName || user?.name || "Student";
  const classLabel =
    profile.classLabel ||
    [activeStudent.className, activeStudent.section].filter(Boolean).join(" - ") ||
    "Class not assigned";
  const rollNo = profile.rollNo || activeStudent.rollNo || "-";

  return (
    <PortalDashboardHome
      roleLabel="Student portal"
      name={studentName}
      details={`${classLabel} · Roll No. ${rollNo}`}
      icon="school-outline"
      summary={summary}
      loading={loading}
      error={error}
      fallbackStats={emptyStats(loading)}
      action={{
        icon: "checkbox-outline",
        label: action.label || "Today's attendance",
        title: action.title || "Not marked",
        subtitle: action.subtitle || "Attendance status",
        button: "Attendance",
        onPress: () => openModule("Attendance"),
      }}
      modules={studentModules}
      onModulePress={(module) => openModule(module.title)}
    />
  );
}

function SimpleTabPage({ title, icon, text, profile, logout }) {
  return (
    <View style={{ marginTop: 60 }}>
      <GlassCard style={{ borderRadius: 24, padding: 28, alignItems: "center" }}>
        <Ionicons name={icon} size={70} color={colors.primaryDark} />
        <Text style={{ marginTop: 20, fontSize: 28, fontWeight: "900", color: "#0F172A" }}>{title}</Text>
        {profile ? (
          <View style={{ alignSelf: "stretch", marginTop: 16 }}>
            <ProfileRow label="Name" value={profile.displayName} />
            <ProfileRow label="Admission ID" value={profile.admissionNumber || profile.id} />
            <ProfileRow label="Class" value={[profile.className, profile.section].filter(Boolean).join(" - ")} />
            <ProfileRow label="Roll No." value={profile.rollNo} />
            <ProfileRow label="Father" value={profile.fatherName} />
            <ProfileRow label="Mother" value={profile.motherName} />
            <ProfileRow label="Contact" value={profile.guardianPhone} />
            <ProfileRow label="Email" value={profile.guardianEmail} />
            <ProfileRow label="Address" value={profile.address} />
          </View>
        ) : (
          <Text style={{ textAlign: "center", marginTop: 12, fontSize: 16, lineHeight: 24, color: "#64748B" }}>{text}</Text>
        )}

        {logout && (
          <TouchableOpacity onPress={logout} style={{ marginTop: 24, backgroundColor: glassColors.danger, paddingHorizontal: 24, paddingVertical: 14, borderRadius: 14 }}>
            <Text style={{ color: "#fff", fontWeight: "900" }}>Logout</Text>
          </TouchableOpacity>
        )}
      </GlassCard>
    </View>
  );
}

function ProfileRow({ label, value }) {
  return (
    <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "rgba(148,163,184,0.25)" }}>
      <Text style={{ color: "#64748B", fontSize: 12, fontWeight: "800" }}>{label}</Text>
      <Text style={{ color: "#0F172A", fontSize: 15, fontWeight: "900", marginTop: 3 }}>{value || "Not updated"}</Text>
    </View>
  );
}

function BottomTabs({ activeTab, setActiveTab, openModule }) {
  const moduleTargets = {
    assignment: "Assignment",
    notices: "Notices",
    profile: "Profile",
  };

  return (
    <View
      style={{
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        height: 82,
        backgroundColor: "#fff",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-around",
        elevation: 12,
        borderTopWidth: 1,
        borderTopColor: "#EEF2F7",
      }}
    >
      {bottomTabs.map((tab) => {
        const active = activeTab === tab.key;
        return (
          <TouchableOpacity
            key={tab.key}
            onPress={() => {
              if (moduleTargets[tab.key]) {
                openModule(moduleTargets[tab.key]);
                return;
              }
              setActiveTab(tab.key);
            }}
            style={{ alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name={active ? tab.icon.replace("-outline", "") : tab.icon} size={27} color={active ? colors.primaryDark : "#64748B"} />
            <Text style={{ marginTop: 5, fontSize: 12, fontWeight: active ? "900" : "600", color: active ? colors.primaryDark : "#64748B" }}>{tab.title}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Drawer({ visible, onClose, openModule, user, selectStudent, logout }) {
  const students = Array.isArray(user?.studentProfiles) ? user.studentProfiles : [];
  const activeStudent = getActiveStudentProfile(user);
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View style={{ width: width * 0.78, backgroundColor: "#fff", paddingTop: 52, paddingHorizontal: 18, elevation: 20 }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 26 }}>
            <Image source={logo} resizeMode="contain" style={{ width: 52, height: 52 }} />
            <Text style={{ marginLeft: 10, fontSize: 17, fontWeight: "900", color: "#102A83" }}>Era Phase ERP</Text>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {students.length > 1 && (
              <View style={{ backgroundColor: "#F8FAFF", borderRadius: 16, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: "#EEF2F7" }}>
                <Text style={{ color: "#64748B", fontSize: 11, fontWeight: "900", marginBottom: 8 }}>Select Student</Text>
                {students.map((student) => {
                  const isActive = (student.id || student.admissionNumber) === (activeStudent?.id || activeStudent?.admissionNumber);
                  return (
                    <TouchableOpacity
                      key={student.id || student.admissionNumber}
                      onPress={() => selectStudent(student.id || student.admissionNumber)}
                      style={{ paddingVertical: 9, paddingHorizontal: 10, borderRadius: 12, backgroundColor: isActive ? "#EFF6FF" : "transparent" }}
                    >
                      <Text style={{ color: isActive ? colors.primaryDark : "#0F172A", fontWeight: "900" }}>{student.displayName || student.name}</Text>
                      <Text style={{ color: "#64748B", fontSize: 12, marginTop: 2 }}>{student.className || "Class not assigned"}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            <DrawerItem title="Dashboard (Home)" icon="home" color={colors.primaryDark} active onPress={() => openModule("Home")} />
            {studentModules.map((module) => (
              <DrawerItem key={module.title} title={module.title} icon={module.icon} color={module.color} onPress={() => openModule(module.title)} />
            ))}
            <View style={{ height: 18 }} />
            <DrawerItem title="Logout" icon="log-out-outline" color="#DC2626" onPress={logout} />
          </ScrollView>
        </View>

        <TouchableOpacity activeOpacity={1} onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(15,23,42,0.25)" }} />
      </View>
    </Modal>
  );
}

function DrawerItem({ title, icon, color, active, onPress }) {
  const iconColor = color === "#DC2626" ? color : colors.primaryDark;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 13,
        paddingHorizontal: 12,
        borderRadius: 12,
        marginBottom: 4,
        backgroundColor: active ? "#EFF6FF" : "transparent",
      }}
    >
      <Ionicons name={icon} size={22} color={iconColor} />
      <Text style={{ marginLeft: 14, fontSize: 15, color: active ? colors.primaryDark : "#475569", fontWeight: active ? "900" : "700" }}>{title}</Text>
    </TouchableOpacity>
  );
}
