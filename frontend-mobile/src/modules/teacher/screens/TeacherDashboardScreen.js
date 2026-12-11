import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  Dimensions,
  StyleSheet
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../../shared/theme/colors";
import { glassColors } from "../../../shared/theme/glass";
import { useTheme } from "../../../theme/ThemeContext";
import AuroraBackground from "../../../shared/components/AuroraBackground";
import { useAuth } from "../../../auth/AuthContext";
import { useDashboardSummary } from "../../../hooks/useDashboardSummary";
import { useUnreadNotifications } from "../../../hooks/useUnreadNotifications";
import { teacherModules, teacherBottomTabs } from "../data/teacherModules";
import PortalDashboardHome from "../../../shared/components/PortalDashboardHome";
import AttendanceScreen from "../../../screens/AttendanceScreen";

const logo = require("../../../../assets/images/logo.png");
const width = Dimensions.get("window").width;

export default function TeacherDashboardScreen() {
  const { palette } = useTheme();
  const { user, logout, openConnectedModule } = useAuth();
  const { summary, loading, error } = useDashboardSummary();
  const unreadCount = useUnreadNotifications();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("home");
  const [selectedParentModule, setSelectedParentModule] = useState(null);
  const [subModalOpen, setSubModalOpen] = useState(false);

  function handleModulePress(module) {
    if (module.subItems && module.subItems.length > 0) {
      setSelectedParentModule(module);
      setSubModalOpen(true);
    } else {
      setSubModalOpen(false);
      if (module.title === "Profile") {
        openConnectedModule("Profile");
      } else if (module.title === "Notices") {
        openConnectedModule("Notices");
      } else if (module.title === "Attendance") {
        setActiveTab("attendance");
      } else {
        openConnectedModule(module.title);
      }
    }
  }

  function handleSubItemPress(subItem, parentTitle) {
    setSubModalOpen(false);
    openConnectedModule(`${parentTitle} > ${subItem.title}`);
  }

  if (activeTab === "attendance") {
    return <AttendanceScreen role="teacher" onBack={() => setActiveTab("home")} />;
  }

  return (
    <View style={{ flex: 1 }}>
      <AuroraBackground />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        <View
          style={{
            paddingTop: 50,
            paddingHorizontal: 18,
            minHeight: 180,
          }}
        >
          {/* Header Bar */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <TouchableOpacity onPress={() => setDrawerOpen(true)}>
              <Ionicons name="menu-outline" size={35} color={palette.headerInk} />
            </TouchableOpacity>

            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Image
                source={logo}
                resizeMode="contain"
                style={{ width: 46, height: 46, marginRight: 8 }}
              />
              <Text style={{ fontSize: 18, fontWeight: "900", color: colors.primaryDark }}>
                Era Phase ERP
              </Text>
            </View>

            <TouchableOpacity onPress={() => openConnectedModule("Notifications")}>
              <View>
                <Ionicons name="notifications-outline" size={28} color={palette.headerInk} />
                {unreadCount > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      right: -6,
                      top: -6,
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      paddingHorizontal: 5,
                      backgroundColor: glassColors.danger,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: "#fff", fontSize: 11, fontWeight: "900" }}>
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          </View>

          {/* Active Tab Routing */}
          {activeTab === "home" && (
            <HomeContent
              user={user}
              summary={summary}
              loading={loading}
              error={error}
              onModulePress={handleModulePress}
            />
          )}

          {activeTab === "assignment" && (
            <SimpleTabPage
              title="Assignments Desk"
              icon="clipboard-outline"
              text="Track class submissions and grading stats from connected ERP assignments."
            />
          )}

          {activeTab === "notices" && (
            <SimpleTabPage
              title="Notices"
              icon="notifications-outline"
              text="View important school notices, assemblies, and upcoming holidays."
            />
          )}

          {activeTab === "profile" && (
            <SimpleTabPage
              title="Profile"
              icon="person-circle-outline"
              text="Faculty details, class teacher mapping, and active classes will appear here."
              logout={logout}
            />
          )}
        </View>
      </ScrollView>

      {/* Bottom Navigation */}
      <BottomTabs activeTab={activeTab} setActiveTab={setActiveTab} openConnectedModule={openConnectedModule} />

      {/* Main Drawer Menu */}
      <Drawer
        visible={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        modules={teacherModules}
        onModulePress={(module) => {
          setDrawerOpen(false);
          handleModulePress(module);
        }}
        logout={logout}
      />

      {/* Sub-items Modal Popup for Desks */}
      <Modal
        visible={subModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSubModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {selectedParentModule && (
              <>
                <View style={styles.modalHeader}>
                  <View style={[styles.modalTitleIconBox, { backgroundColor: palette.tile }]}>
                    <Ionicons name={selectedParentModule.icon} size={28} color={palette.accentDeep} />
                  </View>
                  <Text style={styles.modalTitle}>{selectedParentModule.title}</Text>
                  <TouchableOpacity onPress={() => setSubModalOpen(false)} style={styles.closeButton}>
                    <Ionicons name="close" size={24} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.modalSubtitle}>Please choose a submodule to open:</Text>

                <View style={styles.subGrid}>
                  {selectedParentModule.subItems.map((subItem) => (
                    <TouchableOpacity
                      key={subItem.title}
                      activeOpacity={0.8}
                      onPress={() => handleSubItemPress(subItem, selectedParentModule.title)}
                      style={styles.subCard}
                    >
                      <View style={[styles.subIconContainer, { backgroundColor: palette.tile }]}>
                        <Ionicons name={subItem.icon} size={24} color={palette.accentDeep} />
                      </View>
                      <Text style={styles.subText}>{subItem.title}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function HomeContent({ user, summary, loading, error, onModulePress }) {
  const profile = summary?.profile || {};
  const action = summary?.action || {};
  return (
    <PortalDashboardHome
      roleLabel="Teacher portal"
      name={user?.name || user?.displayName || user?.username || "Teacher"}
      details={`${profile.classLabel || "No class assigned"} · ${profile.designation || "Faculty"}`}
      icon="school-outline"
      summary={summary}
      loading={loading}
      error={error}
      fallbackStats={[
        { title: "Classes", value: "0", subtitle: "Allotted" },
        { title: "Assignments", value: "0", subtitle: "Visible" },
        { title: "Notices", value: "0", subtitle: "Unread" },
      ]}
      action={{
        icon: "book-outline",
        label: action.label || "Attendance status",
        title: action.title || "Not marked",
        subtitle: action.subtitle || "Latest class activity",
        button: "My class",
        onPress: () => onModulePress({ title: "My Class" }),
      }}
      modules={teacherModules}
      onModulePress={onModulePress}
    />
  );
}

function SimpleTabPage({ title, icon, text, logout }) {
  const { palette } = useTheme();
  return (
    <View style={{ marginTop: 60 }}>
      <View
        style={{
          backgroundColor: palette.card,
          borderWidth: 1,
          borderColor: palette.cardBorder,
          shadowColor: palette.shadow,
          shadowOpacity: palette.shadowOpacity,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
          elevation: 2,
          borderRadius: 24,
          padding: 28,
          alignItems: "center",
        }}
      >
        <Ionicons name={icon} size={70} color={colors.primaryDark} />
        <Text
          style={{
            marginTop: 20,
            fontSize: 28,
            fontWeight: "900",
            color: palette.ink,
          }}
        >
          {title}
        </Text>
        <Text
          style={{
            textAlign: "center",
            marginTop: 12,
            fontSize: 16,
            lineHeight: 24,
            color: palette.inkSoft,
          }}
        >
          {text}
        </Text>

        {logout && (
          <TouchableOpacity
            onPress={logout}
            style={{
              marginTop: 24,
              backgroundColor: glassColors.danger,
              paddingHorizontal: 24,
              paddingVertical: 14,
              borderRadius: 14,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "900" }}>Logout</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function BottomTabs({ activeTab, setActiveTab, openConnectedModule }) {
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
      {teacherBottomTabs.map((tab) => {
        const active = activeTab === tab.key;
        return (
          <TouchableOpacity
            key={tab.key}
            onPress={() => {
              if (moduleTargets[tab.key]) {
                openConnectedModule(moduleTargets[tab.key]);
                return;
              }
              setActiveTab(tab.key);
            }}
            style={{ alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons
              name={active ? tab.icon.replace("-outline", "") : tab.icon}
              size={27}
              color={active ? colors.primaryDark : "#64748B"}
            />
            <Text
              style={{
                marginTop: 5,
                fontSize: 12,
                fontWeight: active ? "900" : "600",
                color: active ? colors.primaryDark : "#64748B",
              }}
            >
              {tab.title}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Drawer({ visible, onClose, modules, onModulePress, logout }) {
  const { palette } = useTheme();
  const [expandedModule, setExpandedModule] = useState(null);

  function toggleExpand(title) {
    if (expandedModule === title) {
      setExpandedModule(null);
    } else {
      setExpandedModule(title);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={{ flex: 1, flexDirection: "row" }}>
        <View
          style={{
            width: width * 0.82,
            backgroundColor: "#fff",
            paddingTop: 52,
            paddingHorizontal: 16,
            elevation: 20,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 26, paddingHorizontal: 4 }}>
            <Image source={logo} resizeMode="contain" style={{ width: 52, height: 52 }} />
            <Text
              style={{
                marginLeft: 10,
                fontSize: 17,
                fontWeight: "900",
                color: "#102A83",
              }}
            >
              Era Phase Teacher ERP
            </Text>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Direct Home Module */}
            <DrawerItem
              title="Dashboard (Home)"
              icon="home"
              color={palette.accentDeep}
              onPress={() => onModulePress({ title: "Home" })}
            />

            {/* List all items */}
            {modules.map((module) => {
              const hasSub = module.subItems && module.subItems.length > 0;
              const isExpanded = expandedModule === module.title;

              return (
                <View key={module.title}>
                  <DrawerItem
                    title={module.title}
                    icon={module.icon}
                    color={module.color}
                    hasSub={hasSub}
                    isExpanded={isExpanded}
                    onPress={() => {
                      if (hasSub) {
                        toggleExpand(module.title);
                      } else {
                        onModulePress(module);
                      }
                    }}
                  />

                  {/* Sub items indent mapping if expanded */}
                  {hasSub && isExpanded && (
                    <View style={{ paddingLeft: 22, borderLeftWidth: 1.5, borderLeftColor: "#E2E8F0", marginLeft: 20, marginVertical: 4 }}>
                      {module.subItems.map((subItem) => (
                        <TouchableOpacity
                          key={subItem.title}
                          onPress={() => {
                            onClose();
                            onModulePress({ title: `${module.title} > ${subItem.title}` });
                          }}
                          style={styles.subDrawerItem}
                        >
                          <Ionicons name={subItem.icon} size={18} color={palette.accentDeep} />
                          <Text style={styles.subDrawerItemText}>{subItem.title}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
            <View style={{ height: 18 }} />
            <DrawerItem
              title="Logout"
              icon="log-out-outline"
              color="#DC2626"
              onPress={logout}
            />
          </ScrollView>
        </View>

        <TouchableOpacity
          activeOpacity={1}
          onPress={onClose}
          style={{ flex: 1, backgroundColor: "rgba(15,23,42,0.25)" }}
        />
      </View>
    </Modal>
  );
}

function DrawerItem({ title, icon, color, active, hasSub, isExpanded, onPress }) {
  const { palette } = useTheme();
  const iconColor = color === "#DC2626" ? "#DC2626" : palette.accentDeep;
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
        backgroundColor: active ? palette.tile : "transparent",
      }}
    >
      <Ionicons name={icon} size={22} color={iconColor} />
      <Text
        style={{
          marginLeft: 14,
          fontSize: 15,
          color: active ? palette.accentDeep : palette.inkSoft,
          fontWeight: active ? "900" : "700",
          flex: 1
        }}
      >
        {title}
      </Text>

      {hasSub && (
        <Ionicons
          name={isExpanded ? "chevron-up" : "chevron-down"}
          size={18}
          color="#94A3B8"
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20
  },
  modalContent: {
    backgroundColor: "#FFFFFF",
    width: "100%",
    maxWidth: 380,
    borderRadius: 24,
    padding: 24,
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 10 }
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16
  },
  modalTitleIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0F172A",
    flex: 1
  },
  closeButton: {
    padding: 4
  },
  modalSubtitle: {
    fontSize: 14,
    color: "#64748B",
    marginBottom: 20
  },
  subGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between"
  },
  subCard: {
    width: "48%",
    backgroundColor: "#F8FAFF",
    borderWidth: 1,
    borderColor: "#EEF2F7",
    borderRadius: 16,
    padding: 14,
    alignItems: "center",
    marginBottom: 12
  },
  subIconContainer: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8
  },
  subText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0F172A",
    textAlign: "center"
  },
  subDrawerItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 2
  },
  subDrawerItemText: {
    marginLeft: 10,
    fontSize: 14,
    color: "#475569",
    fontWeight: "600"
  }
});
