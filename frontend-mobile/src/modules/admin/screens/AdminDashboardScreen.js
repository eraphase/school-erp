import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  View,
  Text,
  ScrollView,
  Pressable,
  TouchableOpacity,
  Image,
  Modal,
  Dimensions,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../../shared/theme/colors";
import { glassColors } from "../../../shared/theme/glass";
import { useTheme } from "../../../theme/ThemeContext";
import { useAuth } from "../../../auth/AuthContext";
import { useDashboardSummary } from "../../../hooks/useDashboardSummary";
import { useUnreadNotifications } from "../../../hooks/useUnreadNotifications";
import { adminModules, adminBottomTabs } from "../data/adminModules";
import AdminDrawerToggle from "../../../components/cards/AdminDrawerToggle";
import AttendanceScreen from "../../../screens/AttendanceScreen";
import { apiRequest } from "../../../api/apiClient";
import { fetchModuleState } from "../../../api/moduleApi";
import { useAppActiveRefresh } from "../../../hooks/useAppActiveRefresh";

const logo = require("../../../../assets/images/logo.png");
const width = Dimensions.get("window").width;
const DASHBOARD_DATA_CACHE_TTL_MS = 60 * 1000;
let dashboardDataCache = null;
let dashboardDataCacheUpdatedAt = 0;
let dashboardDataRequest = null;
let dashboardDataCacheKey = "";

const getCachedDashboardData = (cacheKey) => {
  if (!dashboardDataCache || dashboardDataCacheKey !== cacheKey) return null;
  return {
    data: dashboardDataCache,
    fresh: Date.now() - dashboardDataCacheUpdatedAt < DASHBOARD_DATA_CACHE_TTL_MS,
  };
};

export default function AdminDashboardScreen() {
  const { user, logout, openConnectedModule } = useAuth();
  const { summary } = useDashboardSummary();
  const unreadCount = useUnreadNotifications();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("home");
  const [selectedParentModule, setSelectedParentModule] = useState(null);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [schoolBranding, setSchoolBranding] = useState(null);
  const [dashboardCounts, setDashboardCounts] = useState({});
  const [staffAttendance, setStaffAttendance] = useState(null);
  const [leaveRequests, setLeaveRequests] = useState(null);
  const [dashboardErrors, setDashboardErrors] = useState([]);
  const todayDate = getTodayDateKey();
  const mountedRef = useRef(true);
  const dashboardDataCacheKeyForUser = `${user?.role || ""}:${user?.username || ""}`;

  const loadDashboardData = useCallback(async () => {
    const cached = getCachedDashboardData(dashboardDataCacheKeyForUser);
    if (cached?.fresh) {
      setSchoolBranding(cached.data.schoolBranding);
      setDashboardCounts(cached.data.dashboardCounts);
      setStaffAttendance(cached.data.staffAttendance);
      setLeaveRequests(cached.data.leaveRequests);
      setDashboardErrors(cached.data.dashboardErrors);
      return;
    }

    if (dashboardDataRequest) return dashboardDataRequest;

    dashboardDataRequest = Promise.allSettled([
      fetchModuleState("admin-school-branding"),
      fetchModuleState("admin-student-management-students"),
      fetchModuleState("admin-teacher-management-list"),
      fetchModuleState("admin-employee-management-list"),
      fetchModuleState("admin-class-management-classes"),
      apiRequest(`/attendance/staff-records?from=${todayDate}&to=${todayDate}`),
      apiRequest("/leave-requests?role=admin"),
    ]);
    const results = await dashboardDataRequest;
    dashboardDataRequest = null;

    if (!mountedRef.current) return;

    const errors = [];
    const valueAt = (index, label) => {
      const result = results[index];
      if (result.status === "rejected") {
        errors.push(`${label}: ${result.reason?.message || "Could not be loaded."}`);
        return undefined;
      }
      return result.value;
    };

    const branding = valueAt(0, "School branding");
    if (branding !== undefined) setSchoolBranding(branding);

    const studentRecords = valueAt(1, "Students");
    const teacherRecords = valueAt(2, "Teachers");
    const employeeRecords = valueAt(3, "Employees");
    const classRecords = valueAt(4, "Classes");
    setDashboardCounts({
      students: countRecords(studentRecords),
      teachers: countRecords(teacherRecords),
      employees: countRecords(employeeRecords),
      classes: countRecords(classRecords),
    });

    const attendance = valueAt(5, "Today's staff attendance");
    if (attendance !== undefined) setStaffAttendance(Array.isArray(attendance?.staff) ? attendance.staff : []);

    const requests = valueAt(6, "Leave requests");
    if (requests !== undefined) setLeaveRequests(Array.isArray(requests) ? requests : []);

    setDashboardErrors(errors);
    dashboardDataCache = {
      schoolBranding: branding,
      dashboardCounts: {
        students: countRecords(studentRecords),
        teachers: countRecords(teacherRecords),
        employees: countRecords(employeeRecords),
        classes: countRecords(classRecords),
      },
      staffAttendance: Array.isArray(attendance?.staff) ? attendance.staff : [],
      leaveRequests: Array.isArray(requests) ? requests : [],
      dashboardErrors: errors,
    };
    dashboardDataCacheUpdatedAt = Date.now();
    dashboardDataCacheKey = dashboardDataCacheKeyForUser;
  }, [dashboardDataCacheKeyForUser, todayDate]);

  useEffect(() => {
    mountedRef.current = true;
    const timeout = setTimeout(loadDashboardData, 0);
    return () => {
      clearTimeout(timeout);
      mountedRef.current = false;
    };
  }, [loadDashboardData]);

  useAppActiveRefresh(loadDashboardData);

  // Helper function to handle module clicks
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
    return <AttendanceScreen role="admin" onBack={() => setActiveTab("home")} />;
  }

  const schoolName = String(
    schoolBranding?.schoolName || user?.schoolName || user?.school?.name || "School"
  ).trim().split(/\s+/)[0] || "School";
  const adminFirstName = String(
    user?.name || user?.displayName || user?.adminProfile?.name || user?.username || "Admin"
  ).trim().split(/\s+/)[0] || "Admin";
  const profilePhoto = user?.photoDataUrl || user?.adminProfile?.photoDataUrl;

  return (
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100, backgroundColor: "#FFFFFF" }}
      >
        <View
          style={{
            paddingTop: 48,
            paddingHorizontal: 18,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <AdminDrawerToggle
              checked={drawerOpen}
              onPress={() => setDrawerOpen((isOpen) => !isOpen)}
              color="#17191B"
            />

            <View style={styles.schoolBrand}>
              <View style={styles.schoolLogoFrame}>
                <Image
                  source={schoolBranding?.logoDataUrl ? { uri: schoolBranding.logoDataUrl } : logo}
                  resizeMode="contain"
                  style={styles.schoolLogo}
                />
              </View>
              <Text
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                numberOfLines={1}
                style={styles.schoolName}
              >
                {schoolName}
              </Text>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Open notifications"
                onPress={() => openConnectedModule("Notifications")}
                style={styles.headerAction}
              >
                <Ionicons name="notifications-outline" size={23} color="#17191B" />
                {unreadCount > 0 && (
                  <View style={styles.notificationBadge}>
                    <Text style={styles.notificationBadgeText}>
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {activeTab === "home" && (
            <AdminHomeContent
              adminFirstName={adminFirstName}
              profilePhoto={profilePhoto}
              profileInitial={String(user?.name || user?.displayName || user?.username || "A")
                .trim()
                .slice(0, 1)
                .toUpperCase()}
              dashboardCounts={dashboardCounts}
              staffAttendance={staffAttendance}
              leaveRequests={leaveRequests}
              errors={dashboardErrors}
              todayDate={todayDate}
              onQuickLink={openConnectedModule}
              onAttendance={() => handleModulePress({ title: "Attendance" })}
              onAssistant={() => openConnectedModule("AI Assistant")}
              onProfile={() => openConnectedModule("Admin Profile")}
              onLeaveRequests={() => openConnectedModule("Leave Requests")}
            />
          )}

          {activeTab === "profile" && (
            <SimpleTabPage
              title="Profile"
              icon="person-circle-outline"
              text={`${summary?.profile?.designation || "Administrator"} account signed in as ${user?.name || user?.displayName || user?.username || "admin"}.`}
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
        modules={adminModules}
        activeTab={activeTab}
        onDashboardPress={() => setActiveTab("home")}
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
                  <View style={[styles.modalTitleIconBox, { backgroundColor: "#EFF6FF" }]}>
                    <Ionicons name={selectedParentModule.icon} size={28} color="#1D4ED8" />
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
                      <View style={[styles.subIconContainer, { backgroundColor: "#EFF6FF" }]}>
                        <Ionicons name={subItem.icon} size={24} color="#1D4ED8" />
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

function getTodayDateKey() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function countRecords(value) {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.length;
  return value && typeof value === "object" ? 1 : 0;
}

function getStaffStatus(person, todayDate) {
  const today = (Array.isArray(person.days) ? person.days : []).find((day) => day.date === todayDate);
  const status = String(today?.status || "").toLowerCase();
  if (status === "absent") return { label: "Absent", day: today };
  if (status === "half-day" || status === "late") return { label: "Late", day: today };
  if (status === "present" || status === "manual" || today?.clockInAt || today?.clockOutAt) {
    return { label: "Present", day: today };
  }
  return { label: "Not marked", day: today };
}

function formatAttendanceTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function formatLeaveDate(value) {
  if (!value) return "Date not set";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Date not set";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function AdminHomeContent({
  adminFirstName,
  profilePhoto,
  profileInitial,
  dashboardCounts,
  staffAttendance,
  leaveRequests,
  errors,
  todayDate,
  onQuickLink,
  onAttendance,
  onAssistant,
  onProfile,
  onLeaveRequests,
}) {
  const attendanceError = errors.find((message) => message.startsWith("Today's staff attendance:"));
  const leaveError = errors.find((message) => message.startsWith("Leave requests:"));
  const staff = (Array.isArray(staffAttendance) ? staffAttendance : [])
    .filter((person) => ["teacher", "employee"].includes(String(person.role || "").toLowerCase()))
    .map((person) => ({ ...person, attendance: getStaffStatus(person, todayDate) }));
  const statusCounts = staff.reduce(
    (counts, person) => {
      counts[person.attendance.label] += 1;
      return counts;
    },
    { Present: 0, Late: 0, Absent: 0, "Not marked": 0 }
  );
  const pendingLeaves = (Array.isArray(leaveRequests) ? leaveRequests : []).filter(
    (request) => ![
      "approved_by_admin",
      "rejected_by_admin",
      "approved_by_teacher",
      "rejected_by_teacher",
    ].includes(String(request.status || "").toLowerCase())
  );
  const stats = [
    { label: "Students", count: dashboardCounts.students, icon: "school-outline" },
    { label: "Teachers", count: dashboardCounts.teachers, icon: "people-outline" },
    { label: "Employees", count: dashboardCounts.employees, icon: "person-outline" },
    { label: "Classes", count: dashboardCounts.classes, icon: "grid-outline" },
  ];
  const quickLinks = [
    { label: "Notice", icon: "megaphone-outline", module: "Notices" },
    { label: "Finance", icon: "wallet-outline", module: "Finance" },
    { label: "Payroll", icon: "card-outline", module: "Payroll" },
    { label: "User Management", icon: "people-circle-outline", module: "Users Management" },
  ];

  return (
    <View style={{ paddingBottom: 20 }}>
      <View style={styles.dashboardHero}>
        <View style={styles.heroContent}>
          <View style={styles.heroHeading}>
            <View style={styles.heroLiveDot} />
            <Text style={styles.heroEyebrow}>ADMIN OVERVIEW</Text>
          </View>
          <Text style={styles.heroTitle} numberOfLines={2}>
            Hey, {adminFirstName}
          </Text>
          <Text style={styles.heroDate}>
            {new Date().toLocaleDateString("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              timeZone: "Asia/Kolkata",
            })}
          </Text>
          <TouchableOpacity onPress={onAssistant} style={styles.heroButton}>
            <Ionicons name="sparkles-outline" size={16} color="#17191B" />
            <Text style={styles.heroButtonText}>AI Assistant</Text>
            <Ionicons name="arrow-up-outline" size={16} color="#17191B" />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Open profile"
          onPress={onProfile}
          style={styles.dashboardProfileButton}
        >
          {profilePhoto ? (
            <Image source={{ uri: profilePhoto }} style={styles.dashboardProfileImage} />
          ) : (
            <Text style={styles.dashboardProfileInitial}>{profileInitial}</Text>
          )}
        </TouchableOpacity>
      </View>

      {errors.length > 0 && (
        <View style={styles.dataError}>
          <Ionicons name="information-circle-outline" size={18} color="#1D4ED8" />
          <Text style={styles.dataErrorText}>{errors.join("  ")}</Text>
        </View>
      )}

      <View style={styles.statsGrid}>
        {stats.map((stat) => (
          <View key={stat.label} style={styles.statCard}>
            <View style={styles.statIcon}>
              <Ionicons name={stat.icon} size={16} color="#1D4ED8" />
            </View>
            <Text style={styles.statValue}>
              {stat.count === null || stat.count === undefined ? "—" : stat.count.toLocaleString("en-IN")}
            </Text>
            <Text numberOfLines={1} style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.dashboardSection}>
        <View style={styles.sectionHeading}>
          <View style={styles.sectionTitleWrap}>
            <Ionicons name="checkmark-circle-outline" size={19} color="#1D4ED8" />
            <Text style={styles.sectionTitle}>Today’s staff attendance</Text>
          </View>
          <TouchableOpacity onPress={onAttendance} accessibilityRole="button">
            <Text style={styles.viewAllText}>View all</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.sectionSubtitle}>
          Teachers and employees · {formatLeaveDate(todayDate)}
        </Text>

        {staffAttendance === null && !attendanceError ? (
          <Text style={styles.emptyState}>Loading staff attendance…</Text>
        ) : attendanceError ? (
          <Text style={styles.emptyState}>{attendanceError}</Text>
        ) : staff.length === 0 ? (
          <Text style={styles.emptyState}>No teacher or employee records are available.</Text>
        ) : (
          <>
            <View style={styles.attendanceSummary}>
              {Object.entries(statusCounts).map(([label, count]) => (
                <View key={label} style={styles.attendanceCount}>
                  <Text style={styles.attendanceCountValue}>{count}</Text>
                  <Text numberOfLines={1} style={styles.attendanceCountLabel}>{label}</Text>
                </View>
              ))}
            </View>
            {staff.slice(0, 4).map((person, index) => (
              <View
                key={person.entityId || person.displayName}
                style={[
                  styles.staffRow,
                  index === Math.min(staff.length, 4) - 1 && styles.staffRowLast,
                ]}
              >
                <View style={styles.staffAvatar}>
                  <Text style={styles.staffAvatarText}>
                    {String(person.displayName || "S").trim().slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.staffDetails}>
                  <Text numberOfLines={1} style={styles.staffName}>
                    {person.displayName || "Staff member"}
                  </Text>
                  <Text style={styles.staffTime}>
                    In {formatAttendanceTime(person.attendance.day?.clockInAt)}
                    {"  ·  "}
                    Out {formatAttendanceTime(person.attendance.day?.clockOutAt)}
                  </Text>
                </View>
                <View style={[
                  styles.statusPill,
                  person.attendance.label === "Present" ? styles.statusPresent
                    : person.attendance.label === "Late" ? styles.statusLate
                      : person.attendance.label === "Absent" ? styles.statusAbsent
                        : styles.statusUnmarked,
                ]}>
                  <Text style={[
                    styles.statusText,
                    person.attendance.label === "Present" ? styles.statusPresentText
                      : person.attendance.label === "Late" ? styles.statusLateText
                        : person.attendance.label === "Absent" ? styles.statusAbsentText
                          : styles.statusUnmarkedText,
                  ]}>
                    {person.attendance.label}
                  </Text>
                </View>
              </View>
            ))}
            {staff.length > 4 && (
              <TouchableOpacity onPress={onAttendance} style={styles.moreLink}>
                <Text style={styles.moreLinkText}>See all {staff.length} staff members</Text>
                <Ionicons name="arrow-forward" size={15} color="#1D4ED8" />
              </TouchableOpacity>
            )}
          </>
        )}
      </View>

      <View style={styles.dashboardSection}>
        <View style={styles.sectionHeading}>
          <View style={styles.sectionTitleWrap}>
            <Ionicons name="time-outline" size={19} color="#1D4ED8" />
            <Text style={styles.sectionTitle}>Unapproved leave requests</Text>
          </View>
          <TouchableOpacity onPress={onLeaveRequests} accessibilityRole="button">
            <Text style={styles.viewAllText}>View all</Text>
          </TouchableOpacity>
        </View>
        {leaveRequests === null && !leaveError ? (
          <Text style={styles.emptyState}>Loading leave requests…</Text>
        ) : leaveError ? (
          <Text style={styles.emptyState}>{leaveError}</Text>
        ) : pendingLeaves.length === 0 ? (
          <Text style={styles.emptyState}>No unapproved leave requests.</Text>
        ) : (
          pendingLeaves.slice(0, 3).map((request, index) => (
            <TouchableOpacity
              key={request.id}
              onPress={onLeaveRequests}
              style={[
                styles.leaveRow,
                index === Math.min(pendingLeaves.length, 3) - 1 && styles.staffRowLast,
              ]}
            >
              <View style={styles.leaveIcon}>
                <Ionicons name="calendar-outline" size={17} color="#1D4ED8" />
              </View>
              <View style={styles.leaveDetails}>
                <Text numberOfLines={1} style={styles.staffName}>
                  {request.applicantName || request.applicantUsername || "Staff member"}
                </Text>
                <Text numberOfLines={1} style={styles.staffTime}>
                  {request.title || "Leave request"} · {formatLeaveDate(request.startDate)}
                </Text>
              </View>
              <View style={styles.leaveStatus}>
                <Text numberOfLines={1} style={styles.leaveStatusText}>
                  {String(request.status || "Pending").replace(/_/g, " ")}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      <View style={styles.dashboardSection}>
        <View style={styles.sectionHeading}>
          <View style={styles.sectionTitleWrap}>
            <Ionicons name="flash-outline" size={19} color="#1D4ED8" />
            <Text style={styles.sectionTitle}>Quick links</Text>
          </View>
        </View>
        <View style={styles.quickLinksGrid}>
          {quickLinks.map((link) => (
            <TouchableOpacity
              key={link.module}
              onPress={() => onQuickLink(link.module)}
              style={styles.quickLink}
            >
              <View style={styles.quickLinkIcon}>
                <Ionicons name={link.icon} size={19} color="#1D4ED8" />
              </View>
              <Text numberOfLines={1} style={styles.quickLinkText}>{link.label}</Text>
              <Ionicons name="arrow-forward" size={14} color="#64748B" />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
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
    users: "Users Management",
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
      {adminBottomTabs.map((tab) => {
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

function Drawer({
  visible,
  onClose,
  modules,
  activeTab,
  onDashboardPress,
  onModulePress,
  logout,
}) {
  const [expandedModule, setExpandedModule] = useState(null);
  const [modalMounted, setModalMounted] = useState(false);
  const modalMountedRef = useRef(false);
  const drawerWidth = width * 0.82;
  const [panelTranslateX] = useState(() => new Animated.Value(-drawerWidth));
  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const [entryAnimations] = useState(() =>
    Array.from({ length: modules.length + 2 }, () => ({
      opacity: new Animated.Value(0),
      translateY: new Animated.Value(16),
    }))
  );
  const transitionRef = useRef(null);

  useEffect(() => {
    transitionRef.current?.stop();

    if (visible) {
      panelTranslateX.setValue(-drawerWidth);
      backdropOpacity.setValue(0);
      entryAnimations.forEach(({ opacity, translateY }) => {
        opacity.setValue(0);
        translateY.setValue(16);
      });

      const frame = requestAnimationFrame(() => {
        modalMountedRef.current = true;
        setModalMounted(true);
        const opening = Animated.parallel([
          Animated.timing(panelTranslateX, {
            toValue: 0,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
          }),
        ]);
        transitionRef.current = opening;
        opening.start(({ finished }) => {
          if (!finished) return;
          const trail = Animated.stagger(
            32,
            entryAnimations.map(({ opacity, translateY }) =>
              Animated.parallel([
                Animated.timing(opacity, {
                  toValue: 1,
                  duration: 110,
                  easing: Easing.out(Easing.cubic),
                  useNativeDriver: true,
                }),
                Animated.timing(translateY, {
                  toValue: 0,
                  duration: 130,
                  easing: Easing.out(Easing.cubic),
                  useNativeDriver: true,
                }),
              ])
            )
          );
          transitionRef.current = trail;
          trail.start();
        });
      });

      return () => cancelAnimationFrame(frame);
    }

    if (!modalMountedRef.current) return undefined;
    const closing = Animated.parallel([
      Animated.timing(panelTranslateX, {
        toValue: -drawerWidth,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]);
    transitionRef.current = closing;
    closing.start(({ finished }) => {
      if (finished) {
        modalMountedRef.current = false;
        setModalMounted(false);
      }
    });
    return undefined;
  }, [visible, drawerWidth, panelTranslateX, backdropOpacity, entryAnimations]);

  function toggleExpand(title) {
    if (expandedModule === title) {
      setExpandedModule(null);
    } else {
      setExpandedModule(title);
    }
  }

  if (!visible && !modalMounted) return null;

  return (
    <Modal
      visible={visible || modalMounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, flexDirection: "row" }}>
        <Animated.View
          style={{
            width: drawerWidth,
            backgroundColor: "#fff",
            paddingTop: 52,
            paddingHorizontal: 20,
            borderRightWidth: 1,
            borderRightColor: "#E2E8F0",
            elevation: 20,
            transform: [{ translateX: panelTranslateX }],
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginBottom: 12,
              paddingHorizontal: 4,
              paddingBottom: 16,
              borderBottomWidth: 1,
              borderBottomColor: "#E2E8F0",
            }}
          >
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                backgroundColor: "#EFF6FF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Image source={logo} resizeMode="contain" style={{ width: 32, height: 32 }} />
            </View>
            <Text
              style={{
                marginLeft: 10,
                fontSize: 19,
                fontWeight: "700",
                letterSpacing: -0.3,
                color: "#0F172A",
              }}
            >
              Era Phase Admin ERP
            </Text>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Return to the dashboard that opens after login */}
            <DrawerItem
              title="Dashboard"
              icon="home"
              active={activeTab === "home"}
              animation={entryAnimations[0]}
              onPress={() => {
                onClose();
                onDashboardPress();
              }}
            />

            {/* List all items */}
            {modules.map((module, moduleIndex) => {
              const hasSub = module.subItems && module.subItems.length > 0;
              const isExpanded = expandedModule === module.title;

              return (
                <View key={module.title}>
                  <DrawerItem
                    title={module.title}
                    icon={module.icon}
                    animation={entryAnimations[moduleIndex + 1]}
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
                    <View
                      style={{
                        paddingLeft: 12,
                        borderLeftWidth: 1,
                        borderLeftColor: "#E2E8F0",
                        marginLeft: 20,
                        marginVertical: 4,
                      }}
                    >
                      {module.subItems.map((subItem) => (
                        <Pressable
                          key={subItem.title}
                          onPress={() => {
                            onClose();
                            onModulePress({ title: `${module.title} > ${subItem.title}` });
                          }}
                          style={({ pressed }) => [
                            styles.subDrawerItem,
                            pressed && { backgroundColor: "#EFF6FF" },
                          ]}
                        >
                          {({ pressed }) => (
                            <>
                              <Ionicons
                                name={subItem.icon}
                                size={18}
                                color={pressed ? "#1D4ED8" : "#64748B"}
                              />
                              <Text
                                style={[
                                  styles.subDrawerItemText,
                                  pressed && { color: "#1D4ED8" },
                                ]}
                              >
                                {subItem.title}
                              </Text>
                            </>
                          )}
                        </Pressable>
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
              animation={entryAnimations[modules.length + 1]}
              onPress={logout}
            />
          </ScrollView>
        </Animated.View>

        <Animated.View style={{ flex: 1, opacity: backdropOpacity }}>
          <TouchableOpacity
            activeOpacity={1}
            onPress={onClose}
            style={{ flex: 1, backgroundColor: "rgba(15,23,42,0.25)" }}
          />
        </Animated.View>
      </View>
    </Modal>
  );
}

function DrawerItem({ title, icon, active, hasSub, isExpanded, animation, onPress }) {
  return (
    <Animated.View
      style={{
        opacity: animation.opacity,
        transform: [{ translateY: animation.translateY }],
      }}
    >
      <Pressable onPress={onPress}>
        {({ pressed }) => {
          const foreground = active ? "#FFFFFF" : pressed ? "#1D4ED8" : "#334155";

          return (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderRadius: 16,
                marginBottom: 4,
                backgroundColor: active ? "#17191B" : pressed ? "#EFF6FF" : "transparent",
              }}
            >
              <Ionicons
                name={icon}
                size={20}
                color={active ? "#FFFFFF" : pressed ? "#1D4ED8" : "#64748B"}
              />
              <Text
                style={{
                  marginLeft: 12,
                  fontSize: 14,
                  color: foreground,
                  fontWeight: active ? "700" : "500",
                  flex: 1,
                }}
              >
                {title}
              </Text>

              {hasSub && (
                <Ionicons
                  name={isExpanded ? "chevron-up" : "chevron-down"}
                  size={16}
                  color={active ? "#FFFFFFCC" : pressed ? "#1D4ED8" : "#94A3B8"}
                />
              )}
            </View>
          );
        }}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  headerAction: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  notificationBadge: {
    position: "absolute",
    right: -3,
    top: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: "#2563EB",
    alignItems: "center",
    justifyContent: "center",
  },
  notificationBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  schoolBrand: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    marginHorizontal: 10,
  },
  schoolLogoFrame: {
    width: 38,
    height: 38,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  schoolLogo: {
    width: 32,
    height: 32,
  },
  schoolName: {
    flex: 1,
    flexShrink: 1,
    color: "#17191B",
    fontSize: 17,
    fontWeight: "800",
    lineHeight: 20,
  },
  dashboardHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
    padding: 16,
    overflow: "hidden",
    borderRadius: 24,
    backgroundColor: "#17191B",
    borderWidth: 1,
    borderColor: "#0F172A",
    shadowColor: "#0F172A",
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
    elevation: 4,
  },
  heroContent: {
    flex: 1,
    minWidth: 0,
  },
  dashboardProfileButton: {
    width: 96,
    height: 96,
    flexShrink: 0,
    alignSelf: "center",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 48,
    backgroundColor: "#EFF6FF",
    borderWidth: 3,
    borderColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  dashboardProfileImage: {
    width: "100%",
    height: "100%",
  },
  dashboardProfileInitial: {
    color: "#1D4ED8",
    fontSize: 34,
    fontWeight: "800",
  },
  heroHeading: {
    flexDirection: "row",
    alignItems: "center",
  },
  heroLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 7,
    backgroundColor: "#60A5FA",
  },
  heroEyebrow: {
    color: "#BFDBFE",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  heroTitle: {
    marginTop: 11,
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "800",
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  heroDate: {
    marginTop: 5,
    color: "#CBD5E1",
    fontSize: 12,
  },
  heroButton: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  heroButtonText: {
    color: "#17191B",
    fontSize: 12,
    fontWeight: "700",
  },
  dataError: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
  },
  dataErrorText: {
    flex: 1,
    marginLeft: 8,
    color: "#1E40AF",
    fontSize: 11,
    lineHeight: 16,
  },
  statsGrid: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 102,
    padding: 9,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.04,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  statIcon: {
    width: 27,
    height: 27,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: "#EFF6FF",
  },
  statValue: {
    marginTop: 8,
    color: "#0F172A",
    fontSize: 18,
    fontWeight: "800",
  },
  statLabel: {
    marginTop: 2,
    color: "#64748B",
    fontSize: 9,
    fontWeight: "600",
  },
  dashboardSection: {
    marginTop: 14,
    padding: 15,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    flexShrink: 1,
    marginLeft: 7,
    color: "#0F172A",
    fontSize: 14,
    fontWeight: "700",
  },
  sectionSubtitle: {
    marginTop: 5,
    marginLeft: 26,
    color: "#64748B",
    fontSize: 11,
  },
  viewAllText: {
    color: "#1D4ED8",
    fontSize: 11,
    fontWeight: "700",
  },
  emptyState: {
    paddingVertical: 20,
    color: "#64748B",
    fontSize: 12,
    textAlign: "center",
  },
  attendanceSummary: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 6,
    marginTop: 14,
    marginBottom: 5,
    paddingVertical: 10,
    paddingHorizontal: 7,
    borderRadius: 14,
    backgroundColor: "#F8FAFC",
  },
  attendanceCount: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  attendanceCountValue: {
    color: "#0F172A",
    fontSize: 16,
    fontWeight: "800",
  },
  attendanceCountLabel: {
    marginTop: 3,
    color: "#64748B",
    fontSize: 9,
  },
  staffRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  staffRowLast: {
    borderBottomWidth: 0,
  },
  staffAvatar: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: "#EFF6FF",
  },
  staffAvatarText: {
    color: "#1D4ED8",
    fontSize: 13,
    fontWeight: "800",
  },
  staffDetails: {
    flex: 1,
    minWidth: 0,
    marginLeft: 9,
    marginRight: 5,
  },
  staffName: {
    color: "#1E293B",
    fontSize: 12,
    fontWeight: "700",
  },
  staffTime: {
    marginTop: 3,
    color: "#64748B",
    fontSize: 9,
  },
  statusPill: {
    maxWidth: 76,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 9,
  },
  statusPresent: {
    backgroundColor: "#EFF6FF",
  },
  statusLate: {
    backgroundColor: "#FEF3C7",
  },
  statusAbsent: {
    backgroundColor: "#FEE2E2",
  },
  statusUnmarked: {
    backgroundColor: "#F1F5F9",
  },
  statusText: {
    fontSize: 9,
    fontWeight: "700",
  },
  statusPresentText: {
    color: "#1D4ED8",
  },
  statusLateText: {
    color: "#92400E",
  },
  statusAbsentText: {
    color: "#B91C1C",
  },
  statusUnmarkedText: {
    color: "#64748B",
  },
  moreLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: 10,
  },
  moreLinkText: {
    color: "#1D4ED8",
    fontSize: 11,
    fontWeight: "700",
  },
  leaveRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  leaveIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: "#EFF6FF",
  },
  leaveDetails: {
    flex: 1,
    minWidth: 0,
    marginLeft: 9,
  },
  leaveStatus: {
    maxWidth: 100,
    marginLeft: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 9,
    backgroundColor: "#EFF6FF",
  },
  leaveStatusText: {
    color: "#1D4ED8",
    fontSize: 9,
    fontWeight: "700",
    textTransform: "capitalize",
  },
  quickLinksGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginTop: 5,
  },
  quickLink: {
    width: "48%",
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    paddingHorizontal: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  quickLinkIcon: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 7,
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
  },
  quickLinkText: {
    flex: 1,
    minWidth: 0,
    color: "#334155",
    fontSize: 10,
    fontWeight: "700",
  },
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
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 2,
  },
  subDrawerItemText: {
    marginLeft: 10,
    fontSize: 14,
    color: "#64748B",
    fontWeight: "500",
  }
});
