import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { apiRequest } from "../../../api/apiClient";
import { onRealtimeEvent } from "../../../notifications/realtime";
import AuroraBackground from "../../../shared/components/AuroraBackground";
import GlassCard from "../../../shared/components/GlassCard";
import PageHeader from "../../../components/cards/PageHeader";
import { colors } from "../../../shared/theme/colors";
import { glassColors } from "../../../shared/theme/glass";
import { useAppActiveRefresh } from "../../../hooks/useAppActiveRefresh";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EVENT_TYPES = ["Holiday", "Event", "Special Day"];
const EVENT_SCOPES = [
  { value: "both", label: "Both" },
  { value: "student", label: "Students" },
  { value: "teacher", label: "Teachers" },
];
const ATTENDANCE_GROUPS = [
  { key: "students", label: "Students" },
  { key: "teachers", label: "Teachers" },
];
const DEFAULT_ATTENDANCE_SETTINGS = {
  students: { sessionStart: "", sessionEnd: "", weeklyOffDays: [] },
  teachers: { sessionStart: "", sessionEnd: "", weeklyOffDays: [] },
};
const TYPE_COLORS = {
  Holiday: { background: "#DBEAFE", text: "#1D4ED8" },
  Event: { background: "#E0F2FE", text: "#0369A1" },
  "Special Day": { background: "#DBEAFE", text: "#1D4ED8" },
};

const dateKey = (year, month, day) =>
  `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const newDraft = (date, entry) => ({
  id: entry?.id || "",
  title: entry?.title || "",
  type: entry?.type || "Holiday",
  description: entry?.description || "",
  startDate: entry?.startDate || date,
  endDate: entry?.endDate || date,
  attendanceBlocked: entry ? entry.attendanceBlocked === true : true,
  attendanceScope: entry?.attendanceScope || "both",
  isDefault: entry?.isDefault === true,
});

const formatWeekdays = (days = []) =>
  days.map((day) => DAY_NAMES[day]).filter(Boolean).join(", ") || "No weekly off days";

const formatSessionRange = ({ sessionStart, sessionEnd }) =>
  sessionStart || sessionEnd
    ? `${sessionStart ? formatDate(sessionStart) : "Not set"} – ${sessionEnd ? formatDate(sessionEnd) : "Not set"}`
    : "Session dates not set";

async function fetchCalendar() {
  const data = await apiRequest("/academic-calendar");
  return {
    events: Array.isArray(data?.events) ? data.events : [],
    attendanceSettings: data?.attendanceSettings || DEFAULT_ATTENDANCE_SETTINGS,
  };
}

function MonthCard({ year, month, events, weekOffDays, canEdit, onAddDate, onSelectEntry }) {
  const firstDay = new Date(year, month, 1).getDay();
  const dayCount = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((firstDay + dayCount) / 7) * 7;

  return (
    <GlassCard style={styles.monthCard}>
      <Text style={styles.monthTitle}>
        {new Date(year, month, 1).toLocaleDateString("en-IN", { month: "long" })}
      </Text>
      <View style={styles.monthGrid}>
        {WEEKDAYS.map((day, index) => (
          <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>
        ))}
        {Array.from({ length: cellCount }, (_, index) => {
          const day = index - firstDay + 1;
          if (day < 1 || day > dayCount) {
            return <View key={`empty-${month}-${index}`} style={styles.dayCell} />;
          }

          const date = dateKey(year, month, day);
          const dayEvents = events.filter((entry) => entry.startDate <= date && entry.endDate >= date);
          const isWeekOff = weekOffDays.includes(new Date(year, month, day).getDay());

          return (
            <View
              key={date}
              style={[styles.dayCell, isWeekOff && styles.weekOffCell, dayEvents.length > 0 && styles.hasEventCell]}
            >
              <TouchableOpacity
                disabled={!canEdit}
                onPress={() => onAddDate(date)}
                style={styles.dayNumberButton}
              >
                <Text style={[styles.dayNumber, isWeekOff && styles.weekOffText]}>{day}</Text>
              </TouchableOpacity>
              {dayEvents.slice(0, 1).map((entry) => (
                <TouchableOpacity
                  key={entry.id}
                  disabled={!canEdit}
                  onPress={() => onSelectEntry(entry)}
                  style={[styles.eventDot, { backgroundColor: TYPE_COLORS[entry.type]?.text || "#475569" }]}
                  accessibilityLabel={`${entry.type}: ${entry.title}`}
                />
              ))}
              {dayEvents.length > 1 && <Text style={styles.moreEvents}>+{dayEvents.length - 1}</Text>}
            </View>
          );
        })}
      </View>
    </GlassCard>
  );
}

export default function AcademicCalendarScreen({ user }) {
  const canEdit = user?.role === "admin";
  const [calendar, setCalendar] = useState({ events: [], attendanceSettings: DEFAULT_ATTENDANCE_SETTINGS });
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null);
  const [attendanceSettingsDraft, setAttendanceSettingsDraft] = useState(null);

  const loadCalendar = useCallback(async () => {
    try {
      const data = await fetchCalendar();
      setCalendar(data);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Unable to load the academic calendar.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchCalendar()
      .then((data) => {
        if (!active) return;
        setCalendar(data);
        setError("");
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || "Unable to load the academic calendar.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const unsubscribe = onRealtimeEvent((payload) => {
      if (payload?.eventName === "era-phase-academic-calendar-updated") loadCalendar();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadCalendar]);

  useAppActiveRefresh(loadCalendar);

  const yearEvents = useMemo(
    () => calendar.events.filter((entry) =>
      entry.startDate.slice(0, 4) <= String(year) && entry.endDate.slice(0, 4) >= String(year)
    ),
    [calendar.events, year]
  );
  const weekOffDays = [...new Set([
    ...(calendar.attendanceSettings?.students?.weeklyOffDays || []),
    ...(calendar.attendanceSettings?.teachers?.weeklyOffDays || []),
  ])];

  const persistEntry = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      const updating = Boolean(draft.id);
      await apiRequest(
        updating
          ? `/academic-calendar/events/${encodeURIComponent(draft.id)}`
          : "/academic-calendar/events",
        {
          method: updating ? "PUT" : "POST",
          body: JSON.stringify(draft),
        }
      );
      setDraft(null);
      await loadCalendar();
      Alert.alert("Academic Calendar", updating ? "Calendar entry updated." : "Calendar entry added.");
    } catch (saveError) {
      setError(saveError.message || "Could not save this calendar entry.");
    } finally {
      setBusy(false);
    }
  };

  const deleteEntry = () => {
    if (!draft?.id || busy) return;
    Alert.alert("Delete entry", `Remove "${draft.title}" from the calendar?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          setError("");
          try {
            await apiRequest(`/academic-calendar/events/${encodeURIComponent(draft.id)}`, { method: "DELETE" });
            setDraft(null);
            await loadCalendar();
          } catch (deleteError) {
            setError(deleteError.message || "Could not delete this calendar entry.");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const persistAttendanceSettings = async () => {
    if (!attendanceSettingsDraft || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest("/academic-calendar/attendance-settings", {
        method: "PUT",
        body: JSON.stringify(attendanceSettingsDraft),
      });
      setCalendar((current) => ({ ...current, attendanceSettings: result.attendanceSettings }));
      setAttendanceSettingsDraft(null);
      Alert.alert("Academic Calendar", "Student and teacher attendance schedules saved.");
    } catch (saveError) {
      setError(saveError.message || "Could not save attendance schedules.");
    } finally {
      setBusy(false);
    }
  };

  const updateAttendanceGroup = (group, update) => {
    setAttendanceSettingsDraft((current) => ({
      ...current,
      [group]: { ...current[group], ...update },
    }));
  };

  const toggleWeekday = (group, day) => {
    setAttendanceSettingsDraft((current) => {
      const days = new Set(current[group].weeklyOffDays);
      if (days.has(day)) days.delete(day);
      else days.add(day);
      return {
        ...current,
        [group]: { ...current[group], weeklyOffDays: [...days].sort((a, b) => a - b) },
      };
    });
  };

  return (
    <View style={styles.screen}>
      <AuroraBackground />
      <PageHeader title="Academic Calendar" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <GlassCard style={styles.headerCard}>
          <View style={styles.headerRow}>
            <View style={styles.headerIcon}>
              <Ionicons name="calendar-outline" size={22} color={glassColors.accent} />
            </View>
            <View style={styles.headerInfo}>
              <Text style={styles.headerTitle}>Academic Calendar</Text>
              <Text style={styles.headerSubtitle}>
                {canEdit ? "School events and student/teacher attendance schedules" : "Read-only · Managed by your school administrator"}
              </Text>
            </View>
            {canEdit && (
              <TouchableOpacity
                onPress={() => setAttendanceSettingsDraft({
                  students: {
                    ...calendar.attendanceSettings.students,
                    weeklyOffDays: [...calendar.attendanceSettings.students.weeklyOffDays],
                  },
                  teachers: {
                    ...calendar.attendanceSettings.teachers,
                    weeklyOffDays: [...calendar.attendanceSettings.teachers.weeklyOffDays],
                  },
                })}
                style={styles.smallAction}
              >
                <Ionicons name="options-outline" size={17} color="#1D4ED8" />
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.yearRow}>
            <TouchableOpacity onPress={() => setYear((value) => value - 1)} style={styles.yearButton}>
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.yearLabel}>{year}</Text>
            <TouchableOpacity onPress={() => setYear((value) => value + 1)} style={styles.yearButton}>
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </TouchableOpacity>
            {canEdit && (
              <TouchableOpacity onPress={() => setDraft(newDraft(`${year}-01-01`))} style={styles.addButton}>
                <Ionicons name="add" size={18} color="#FFFFFF" />
                <Text style={styles.addButtonText}>Add</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.legend}>
            {EVENT_TYPES.map((type) => (
              <View key={type} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: TYPE_COLORS[type].text }]} />
                <Text style={styles.legendText}>{type}</Text>
              </View>
            ))}
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: "#93C5FD" }]} />
              <Text style={styles.legendText}>Weekly off</Text>
            </View>
          </View>
          <View style={styles.attendanceSummary}>
            {ATTENDANCE_GROUPS.map(({ key, label }) => {
              const settings = calendar.attendanceSettings[key];
              return (
                <View key={key} style={styles.attendanceSummaryItem}>
                  <Text style={styles.attendanceSummaryTitle}>{label} attendance</Text>
                  <Text style={styles.attendanceSummaryText}>{formatSessionRange(settings)}</Text>
                  <Text style={styles.attendanceSummaryDays}>{formatWeekdays(settings.weeklyOffDays)}</Text>
                </View>
              );
            })}
          </View>
        </GlassCard>

        {!!error && (
          <GlassCard style={styles.errorCard}>
            <Ionicons name="alert-circle-outline" size={18} color={glassColors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </GlassCard>
        )}

        {loading ? (
          <GlassCard style={styles.loadingCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading academic calendar...</Text>
          </GlassCard>
        ) : (
          <>
            <View style={styles.monthsGrid}>
              {Array.from({ length: 12 }, (_, month) => (
                <MonthCard
                  key={`${year}-${month}`}
                  year={year}
                  month={month}
                  events={yearEvents}
                  weekOffDays={weekOffDays}
                  canEdit={canEdit}
                  onAddDate={(date) => setDraft(newDraft(date))}
                  onSelectEntry={(entry) => setDraft(newDraft(entry.startDate, entry))}
                />
              ))}
            </View>

            {yearEvents.length > 0 && (
              <GlassCard style={styles.eventListCard}>
                <Text style={styles.eventListTitle}>{year} dates</Text>
                {[...yearEvents].sort((a, b) => a.startDate.localeCompare(b.startDate)).map((entry) => (
                  <TouchableOpacity
                    key={entry.id}
                    disabled={!canEdit}
                    onPress={() => setDraft(newDraft(entry.startDate, entry))}
                    style={styles.eventRow}
                  >
                    <View style={[styles.typeTag, { backgroundColor: TYPE_COLORS[entry.type]?.background || "#F1F5F9" }]}>
                      <Text style={[styles.typeTagText, { color: TYPE_COLORS[entry.type]?.text || "#475569" }]}>{entry.type}</Text>
                    </View>
                    <View style={styles.eventInfo}>
                      <Text style={styles.eventTitle}>{entry.title}</Text>
                      <Text style={styles.eventDate}>
                        {formatDate(entry.startDate)}{entry.endDate !== entry.startDate ? ` – ${formatDate(entry.endDate)}` : ""}
                      </Text>
                      {!!entry.description && <Text numberOfLines={2} style={styles.eventDescription}>{entry.description}</Text>}
                      <Text style={styles.eventScope}>
                        {entry.attendanceScope === "student" ? "Students" : entry.attendanceScope === "teacher" ? "Teachers" : "Students and teachers"}
                        {entry.isDefault ? " · Default for new sessions" : ""}
                      </Text>
                      {entry.attendanceBlocked && <Text style={styles.attendanceBlocked}>Attendance blocked</Text>}
                    </View>
                    {canEdit && <Ionicons name="chevron-forward" size={16} color="#94A3B8" />}
                  </TouchableOpacity>
                ))}
              </GlassCard>
            )}
          </>
        )}
      </ScrollView>

      <Modal visible={Boolean(draft) && canEdit} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
        {draft && (
          <View style={styles.modalBackdrop}>
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderText}>
                  <Text style={styles.modalTitle}>{draft.id ? "Edit calendar entry" : "Add calendar entry"}</Text>
                  <Text style={styles.modalSubtitle}>Holiday, event, or special day</Text>
                </View>
                <TouchableOpacity onPress={() => setDraft(null)} accessibilityLabel="Close">
                  <Ionicons name="close-circle" size={27} color="#64748B" />
                </TouchableOpacity>
              </View>
              <Text style={styles.fieldLabel}>Title</Text>
              <TextInput value={draft.title} onChangeText={(title) => setDraft({ ...draft, title })} maxLength={120} placeholder="e.g. Diwali Break" style={styles.input} />
              <Text style={styles.fieldLabel}>Type</Text>
              <View style={styles.typeOptions}>
                {EVENT_TYPES.map((type) => (
                  <TouchableOpacity
                    key={type}
                    onPress={() => setDraft({
                      ...draft,
                      type,
                      attendanceBlocked: draft.id ? draft.attendanceBlocked : type === "Holiday",
                    })}
                    style={[styles.typeOption, draft.type === type && styles.typeOptionSelected]}
                  >
                    <Text style={[styles.typeOptionText, draft.type === type && styles.typeOptionTextSelected]}>{type}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Attendance scope</Text>
              <View style={styles.typeOptions}>
                {EVENT_SCOPES.map(({ value, label }) => (
                  <TouchableOpacity
                    key={value}
                    onPress={() => setDraft({ ...draft, attendanceScope: value })}
                    style={[styles.typeOption, draft.attendanceScope === value && styles.typeOptionSelected]}
                  >
                    <Text style={[styles.typeOptionText, draft.attendanceScope === value && styles.typeOptionTextSelected]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.dateFields}>
                <View style={styles.dateField}>
                  <Text style={styles.fieldLabel}>From (YYYY-MM-DD)</Text>
                  <TextInput value={draft.startDate} onChangeText={(startDate) => setDraft({ ...draft, startDate, endDate: draft.endDate < startDate ? startDate : draft.endDate })} placeholder="2026-01-01" autoCapitalize="none" style={styles.input} />
                </View>
                <View style={styles.dateField}>
                  <Text style={styles.fieldLabel}>To (YYYY-MM-DD)</Text>
                  <TextInput value={draft.endDate} onChangeText={(endDate) => setDraft({ ...draft, endDate })} placeholder="2026-01-01" autoCapitalize="none" style={styles.input} />
                </View>
              </View>
              <Text style={styles.fieldLabel}>Note / description</Text>
              <TextInput value={draft.description} onChangeText={(description) => setDraft({ ...draft, description })} maxLength={500} multiline numberOfLines={3} textAlignVertical="top" style={[styles.input, styles.descriptionInput]} />
              <View style={styles.switchRow}>
                <View style={styles.switchLabelWrap}>
                  <Text style={styles.switchTitle}>Attendance blocked</Text>
                  <Text style={styles.switchHint}>Blocks attendance for the selected group(s) and dates.</Text>
                </View>
                <Switch value={draft.attendanceBlocked} onValueChange={(attendanceBlocked) => setDraft({ ...draft, attendanceBlocked })} trackColor={{ true: "#2563EB" }} />
              </View>
              <View style={styles.switchRow}>
                <View style={styles.switchLabelWrap}>
                  <Text style={styles.switchTitle}>Default event</Text>
                  <Text style={styles.switchHint}>Keep this event when moving to the next academic session.</Text>
                </View>
                <Switch value={draft.isDefault} onValueChange={(isDefault) => setDraft({ ...draft, isDefault })} trackColor={{ true: "#2563EB" }} />
              </View>
              <View style={styles.modalActions}>
                {draft.id ? (
                  <TouchableOpacity disabled={busy} onPress={deleteEntry} style={styles.deleteButton}>
                    <Ionicons name="trash-outline" size={17} color="#B91C1C" />
                    <Text style={styles.deleteButtonText}>Delete</Text>
                  </TouchableOpacity>
                ) : <View />}
                <TouchableOpacity disabled={busy} onPress={persistEntry} style={[styles.saveButton, busy && styles.disabled]}>
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>{draft.id ? "Save changes" : "Add to calendar"}</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        )}
      </Modal>

      <Modal visible={Boolean(attendanceSettingsDraft) && canEdit} transparent animationType="slide" onRequestClose={() => setAttendanceSettingsDraft(null)}>
        {attendanceSettingsDraft && (
          <View style={styles.modalBackdrop}>
            <ScrollView style={styles.weekOffModal} contentContainerStyle={styles.attendanceSettingsContent} keyboardShouldPersistTaps="handled">
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderText}>
                  <Text style={styles.modalTitle}>Attendance schedules</Text>
                  <Text style={styles.modalSubtitle}>Set separate student and teacher session windows and weekly offs.</Text>
                </View>
                <TouchableOpacity onPress={() => setAttendanceSettingsDraft(null)} accessibilityLabel="Close">
                  <Ionicons name="close-circle" size={27} color="#64748B" />
                </TouchableOpacity>
              </View>
              {!!error && <Text style={styles.errorText}>{error}</Text>}
              {ATTENDANCE_GROUPS.map(({ key, label }) => {
                const settings = attendanceSettingsDraft[key];
                return (
                  <View key={key} style={styles.attendanceGroup}>
                    <Text style={styles.attendanceSummaryTitle}>{label}</Text>
                    <Text style={styles.fieldLabel}>Session start (YYYY-MM-DD)</Text>
                    <TextInput
                      value={settings.sessionStart}
                      onChangeText={(sessionStart) => updateAttendanceGroup(key, { sessionStart })}
                      placeholder="2027-04-01"
                      autoCapitalize="none"
                      style={styles.input}
                    />
                    <Text style={styles.fieldLabel}>Session end (YYYY-MM-DD)</Text>
                    <TextInput
                      value={settings.sessionEnd}
                      onChangeText={(sessionEnd) => updateAttendanceGroup(key, { sessionEnd })}
                      placeholder="2028-03-31"
                      autoCapitalize="none"
                      style={styles.input}
                    />
                    <Text style={styles.fieldLabel}>Weekly off days</Text>
                    <View style={styles.customDays}>
                      {DAY_NAMES.map((day, index) => (
                        <TouchableOpacity
                          key={day}
                          onPress={() => toggleWeekday(key, index)}
                          style={[styles.customDay, settings.weeklyOffDays.includes(index) && styles.customDaySelected]}
                        >
                          <Ionicons name={settings.weeklyOffDays.includes(index) ? "checkbox" : "square-outline"} size={18} color={settings.weeklyOffDays.includes(index) ? "#2563EB" : "#94A3B8"} />
                          <Text style={styles.customDayLabel}>{day}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                );
              })}
              <TouchableOpacity disabled={busy} onPress={persistAttendanceSettings} style={[styles.saveButton, styles.weekOffSave, busy && styles.disabled]}>
                {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Save attendance schedules</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: 14, paddingBottom: 36, gap: 12 },
  headerCard: { padding: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: "#DBEAFE", alignItems: "center", justifyContent: "center" },
  headerInfo: { flex: 1 },
  headerTitle: { color: colors.text, fontSize: 15, fontWeight: "900" },
  headerSubtitle: { marginTop: 3, color: colors.muted, fontSize: 10, fontWeight: "600" },
  smallAction: { padding: 8, borderRadius: 10, backgroundColor: "#EFF6FF" },
  yearRow: { marginTop: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12 },
  yearButton: { width: 34, height: 34, borderRadius: 10, backgroundColor: "#F1F5F9", alignItems: "center", justifyContent: "center" },
  yearLabel: { minWidth: 55, textAlign: "center", color: colors.text, fontSize: 16, fontWeight: "900" },
  addButton: { marginLeft: "auto", minHeight: 34, flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 10, borderRadius: 10, backgroundColor: "#2563EB" },
  addButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  legend: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 10, borderTopWidth: 1, borderTopColor: "#E2E8F0", paddingTop: 10 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { color: "#475569", fontSize: 9, fontWeight: "700" },
  attendanceSummary: { marginTop: 10, gap: 7, borderTopWidth: 1, borderTopColor: "#E2E8F0", paddingTop: 9 },
  attendanceSummaryItem: { padding: 9, borderRadius: 10, backgroundColor: "#F8FAFC" },
  attendanceSummaryTitle: { color: "#334155", fontSize: 10, fontWeight: "900" },
  attendanceSummaryText: { marginTop: 3, color: "#64748B", fontSize: 9, fontWeight: "600" },
  attendanceSummaryDays: { marginTop: 2, color: "#1D4ED8", fontSize: 9, fontWeight: "700" },
  errorCard: { padding: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { flex: 1, color: "#B91C1C", fontSize: 11, fontWeight: "700" },
  loadingCard: { minHeight: 130, alignItems: "center", justifyContent: "center", gap: 10 },
  loadingText: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  monthsGrid: { gap: 10 },
  monthCard: { padding: 10 },
  monthTitle: { marginBottom: 7, color: colors.text, fontSize: 13, fontWeight: "900" },
  monthGrid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: { width: "14.2857%", paddingBottom: 4, textAlign: "center", color: "#94A3B8", fontSize: 8, fontWeight: "900" },
  dayCell: { width: "14.2857%", minHeight: 31, alignItems: "center", justifyContent: "center", borderRadius: 6, marginBottom: 1 },
  dayNumberButton: { minWidth: 22, minHeight: 20, alignItems: "center", justifyContent: "center" },
  weekOffCell: { backgroundColor: "#EFF6FF" },
  hasEventCell: { borderWidth: 1, borderColor: "#BFDBFE" },
  dayNumber: { color: "#334155", fontSize: 9, fontWeight: "700" },
  weekOffText: { color: "#1D4ED8" },
  eventDot: { width: 5, height: 5, borderRadius: 3, marginTop: 1 },
  moreEvents: { color: "#64748B", fontSize: 6, fontWeight: "800" },
  eventListCard: { padding: 14 },
  eventListTitle: { marginBottom: 8, color: colors.text, fontSize: 14, fontWeight: "900" },
  eventRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  typeTag: { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7 },
  typeTagText: { fontSize: 8, fontWeight: "900" },
  eventInfo: { flex: 1 },
  eventTitle: { color: colors.text, fontSize: 11, fontWeight: "900" },
  eventDate: { marginTop: 2, color: colors.muted, fontSize: 9, fontWeight: "700" },
  eventDescription: { marginTop: 3, color: colors.muted, fontSize: 9, lineHeight: 14 },
  eventScope: { marginTop: 3, color: "#64748B", fontSize: 8, fontWeight: "700" },
  attendanceBlocked: { marginTop: 3, color: "#BE123C", fontSize: 9, fontWeight: "800" },
  modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(15,23,42,0.55)" },
  modalScroll: { maxHeight: "92%", borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#FFFFFF" },
  modalScrollContent: { padding: 18, paddingBottom: 32, gap: 10 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  modalHeaderText: { flex: 1 },
  modalTitle: { color: "#17191B", fontSize: 16, fontWeight: "900" },
  modalSubtitle: { marginTop: 3, color: "#64748B", fontSize: 10, fontWeight: "600" },
  fieldLabel: { color: "#475569", fontSize: 10, fontWeight: "900" },
  input: { minHeight: 42, paddingHorizontal: 11, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 10, backgroundColor: "#FFFFFF", color: "#0F172A", fontSize: 12 },
  typeOptions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  typeOption: { paddingHorizontal: 9, paddingVertical: 8, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 9 },
  typeOptionSelected: { borderColor: "#2563EB", backgroundColor: "#EFF6FF" },
  typeOptionText: { color: "#475569", fontSize: 9, fontWeight: "800" },
  typeOptionTextSelected: { color: "#1D4ED8" },
  dateFields: { flexDirection: "row", gap: 8 },
  dateField: { flex: 1, gap: 5 },
  descriptionInput: { minHeight: 76, paddingTop: 10 },
  switchRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E2E8F0" },
  switchLabelWrap: { flex: 1 },
  switchTitle: { color: "#334155", fontSize: 10, fontWeight: "900" },
  switchHint: { marginTop: 2, color: "#64748B", fontSize: 8, lineHeight: 12 },
  modalActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 3 },
  deleteButton: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 11, borderRadius: 10, backgroundColor: "#FEF2F2" },
  deleteButtonText: { color: "#B91C1C", fontSize: 10, fontWeight: "900" },
  saveButton: { minHeight: 43, minWidth: 135, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 14, borderRadius: 11, backgroundColor: "#2563EB" },
  saveButtonText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  disabled: { opacity: 0.6 },
  weekOffModal: { width: "100%", maxHeight: "92%", padding: 18, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: "#FFFFFF" },
  attendanceSettingsContent: { paddingBottom: 30, gap: 10 },
  attendanceGroup: { padding: 12, borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 14, gap: 7 },
  customDays: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10 },
  customDay: { minWidth: "30%", flexDirection: "row", alignItems: "center", gap: 4, padding: 7, borderRadius: 8, backgroundColor: "#F8FAFC" },
  customDaySelected: { backgroundColor: "#EFF6FF" },
  customDayLabel: { color: "#334155", fontSize: 9, fontWeight: "700" },
  weekOffSave: { width: "100%", marginTop: 16 },
});
