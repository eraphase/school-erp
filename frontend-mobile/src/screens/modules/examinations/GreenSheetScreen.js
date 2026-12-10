import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useAuth } from "../../../auth/AuthContext";
import { apiRequest } from "../../../api/apiClient";
import { fetchModuleState } from "../../../api/moduleApi";
import AuroraBackground from "../../../shared/components/AuroraBackground";
import PageHeader from "../../../shared/components/PageHeader";
import GlassCard from "../../../shared/components/GlassCard";
import { colors } from "../../../shared/theme/colors";

const STATUS_COLORS = {
  released: "#2563EB",
  draft: "#64748B",
  submitted: "#D97706",
  returned: "#E11D48",
  approved: "#059669",
  synced: "#4F46E5",
};

export default function GreenSheetScreen({ onBack }) {
  const { user } = useAuth();
  const role = user?.role;
  const canManage = role === "admin" || role === "clerk";
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exams, setExams] = useState([]);
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [sheets, setSheets] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [examId, setExamId] = useState("");
  const [className, setClassName] = useState("");
  const [section, setSection] = useState("");
  const [subject, setSubject] = useState("");
  const [teacherUsername, setTeacherUsername] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [maxMarks, setMaxMarks] = useState("100");
  const [returnReason, setReturnReason] = useState("");

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    try {
      const [state, sheetPayload, classRecords, studentRecords, teacherRecords] = await Promise.all([
        apiRequest("/examinations/state"),
        apiRequest("/examinations/green-sheets"),
        fetchModuleState("admin-class-management-classes"),
        fetchModuleState("admin-student-management-students"),
        fetchModuleState("admin-teacher-management-list"),
      ]);
      setExams(Array.isArray(state?.exams) ? state.exams : []);
      setSheets(Array.isArray(sheetPayload?.greenSheets) ? sheetPayload.greenSheets : []);
      setClasses(Array.isArray(classRecords) ? classRecords : []);
      setStudents(Array.isArray(studentRecords) ? studentRecords : []);
      setTeachers(Array.isArray(teacherRecords) ? teacherRecords : []);
      if (sheetPayload?.greenSheets?.[0]?.id) {
        setSelectedId((current) => current || sheetPayload.greenSheets[0].id);
      }
    } catch (error) {
      Alert.alert("Green Sheet", error.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const selected = sheets.find((sheet) => sheet.id === selectedId) || sheets[0] || null;
  const classNames = useMemo(
    () => [...new Set(classes.map((item) => item.name).filter(Boolean))].sort(),
    [classes]
  );
  const sections = useMemo(
    () => [...new Set(students.filter((student) => (student.className || student.class) === className).map((student) => student.section).filter(Boolean))].sort(),
    [students, className]
  );
  const subjectOptions = useMemo(() => {
    if (!className) return [];
    const items = [];
    teachers.forEach((teacher) => {
      (teacher.classAssignments || []).forEach((assignment) => {
        if (assignment.className === className && assignment.subject && !items.some((item) => item.subject === assignment.subject)) {
          items.push({ subject: assignment.subject, teacherName: teacher.name || "", teacherUsername: teacher.id || teacher.empId || "" });
        }
      });
    });
    return items;
  }, [teachers, className]);

  const chooseSubject = (value) => {
    setSubject(value);
    const item = subjectOptions.find((entry) => entry.subject === value);
    setTeacherName(item?.teacherName || "");
    setTeacherUsername(item?.teacherUsername || "");
  };

  const releaseSheet = async () => {
    if (!examId || !className || !subject || !teacherUsername) {
      Alert.alert("Green Sheet", "Select exam, class, subject, and teacher.");
      return;
    }
    try {
      const payload = await apiRequest("/examinations/green-sheets/release", {
        method: "POST",
        body: JSON.stringify({ examId, className, section, subject, teacherUsername, teacherName, maxMarks: Number(maxMarks) }),
      });
      setSelectedId(payload.greenSheet.id);
      await load();
    } catch (error) {
      Alert.alert("Green Sheet", error.message);
    }
  };

  const patchSheet = (action, rows, reason = "") => {
    if (!selected) return;
    apiRequest(`/examinations/green-sheets/${selected.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action, rows, reason }),
    }).then(async (payload) => {
      setSheets((current) => current.map((sheet) => sheet.id === selected.id ? payload.greenSheet : sheet));
      Alert.alert("Green Sheet", action === "sync" ? "Approved marks synced with Marks Management." : "Green Sheet updated.");
    }).catch((error) => Alert.alert("Green Sheet", error.message));
  };

  const patchRow = (studentId, field, value) => {
    setSheets((current) => current.map((sheet) => sheet.id !== selected?.id ? sheet : {
      ...sheet,
      rows: sheet.rows.map((row) => row.studentId === studentId ? { ...row, [field]: value } : row),
    }));
  };

  return (
    <View style={{ flex: 1 }}>
      <AuroraBackground />
      <PageHeader title="Green Sheet" onBack={onBack} />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
        {canManage && (
          <GlassCard style={{ marginBottom: 14, padding: 14 }}>
            <Text style={{ fontSize: 16, fontWeight: "900", color: colors.primaryDark }}>Release Green Sheet</Text>
            <Text style={{ marginTop: 8, color: "#64748B", fontSize: 12 }}>Exam</Text>
            {exams.map((exam) => (
              <TouchableOpacity key={exam.id} onPress={() => setExamId(exam.id)} style={{ marginTop: 6, borderRadius: 10, borderWidth: 1, borderColor: examId === exam.id ? "#10B981" : "#E2E8F0", padding: 10 }}>
                <Text style={{ fontWeight: "800", color: examId === exam.id ? "#047857" : "#334155" }}>{exam.name}</Text>
              </TouchableOpacity>
            ))}
            <Text style={{ marginTop: 12, color: "#64748B", fontSize: 12 }}>Class</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {classNames.map((name) => (
                <TouchableOpacity key={name} onPress={() => { setClassName(name); setSection(""); setSubject(""); }} style={{ marginRight: 8, marginTop: 6, borderRadius: 10, borderWidth: 1, borderColor: className === name ? "#10B981" : "#E2E8F0", paddingHorizontal: 12, paddingVertical: 9 }}>
                  <Text style={{ fontWeight: "800" }}>{name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {!!className && (
              <>
                <Text style={{ marginTop: 12, color: "#64748B", fontSize: 12 }}>Section</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                  <TouchableOpacity onPress={() => setSection("")} style={{ marginTop: 6, marginRight: 8, borderRadius: 10, borderWidth: 1, borderColor: !section ? "#10B981" : "#E2E8F0", padding: 9 }}>
                    <Text style={{ fontWeight: "800" }}>All</Text>
                  </TouchableOpacity>
                  {sections.map((value) => (
                    <TouchableOpacity key={value} onPress={() => setSection(value)} style={{ marginTop: 6, marginRight: 8, borderRadius: 10, borderWidth: 1, borderColor: section === value ? "#10B981" : "#E2E8F0", padding: 9 }}>
                      <Text style={{ fontWeight: "800" }}>{value}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={{ marginTop: 12, color: "#64748B", fontSize: 12 }}>Subject / Teacher</Text>
                {subjectOptions.map((item) => (
                  <TouchableOpacity key={item.subject} onPress={() => chooseSubject(item.subject)} style={{ marginTop: 6, borderRadius: 10, borderWidth: 1, borderColor: subject === item.subject ? "#10B981" : "#E2E8F0", padding: 10 }}>
                    <Text style={{ fontWeight: "800", color: subject === item.subject ? "#047857" : "#334155" }}>{item.subject} · {item.teacherName}</Text>
                  </TouchableOpacity>
                ))}
              </>
            )}
            <TextInput value={maxMarks} onChangeText={setMaxMarks} keyboardType="numeric" placeholder="Maximum marks" style={{ marginTop: 12, borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 }} />
            <TouchableOpacity onPress={releaseSheet} style={{ marginTop: 12, borderRadius: 12, backgroundColor: "#059669", alignItems: "center", paddingVertical: 12 }}>
              <Text style={{ color: "#fff", fontWeight: "900" }}>Release for Marks</Text>
            </TouchableOpacity>
          </GlassCard>
        )}

        {!loading && sheets.length === 0 && (
          <GlassCard style={{ padding: 18 }}><Text style={{ color: "#64748B", fontWeight: "700" }}>No Green Sheets released.</Text></GlassCard>
        )}

        {selected && (
          <GlassCard style={{ padding: 14 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "900", color: "#0F172A" }}>{selected.subject} · {selected.className}</Text>
                <Text style={{ marginTop: 3, color: "#64748B", fontSize: 12 }}>{selected.section} · Max {selected.maxMarks}</Text>
              </View>
              <Text style={{ color: STATUS_COLORS[selected.status] || "#64748B", fontWeight: "900", fontSize: 12 }}>{String(selected.status || "").toUpperCase()}</Text>
            </View>

            {role === "teacher" && ["released", "returned", "draft"].includes(selected.status) && (
              <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
                <TouchableOpacity onPress={() => patchSheet("save-draft", selected.rows)} style={{ flex: 1, alignItems: "center", borderRadius: 10, borderWidth: 1, borderColor: "#CBD5E1", paddingVertical: 10 }}>
                  <Text style={{ fontWeight: "900" }}>Save Draft</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => patchSheet("submit", selected.rows)} style={{ flex: 1, alignItems: "center", borderRadius: 10, backgroundColor: "#D97706", paddingVertical: 10 }}>
                  <Text style={{ color: "#fff", fontWeight: "900" }}>Submit</Text>
                </TouchableOpacity>
              </View>
            )}

            {canManage && selected.status === "submitted" && (
              <View style={{ marginTop: 12 }}>
                <TextInput value={returnReason} onChangeText={setReturnReason} placeholder="Correction reason" style={{ borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }} />
                <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
                  <TouchableOpacity onPress={() => patchSheet("return", selected.rows, returnReason)} style={{ flex: 1, alignItems: "center", borderRadius: 10, borderWidth: 1, borderColor: "#FDA4AF", paddingVertical: 10 }}>
                    <Text style={{ color: "#BE123C", fontWeight: "900" }}>Return</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => patchSheet("approve", selected.rows)} style={{ flex: 1, alignItems: "center", borderRadius: 10, backgroundColor: "#059669", paddingVertical: 10 }}>
                    <Text style={{ color: "#fff", fontWeight: "900" }}>Approve</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {canManage && selected.status === "approved" && (
              <TouchableOpacity onPress={() => patchSheet("sync", selected.rows)} style={{ marginTop: 12, alignItems: "center", borderRadius: 10, backgroundColor: "#4F46E5", paddingVertical: 10 }}>
                <Text style={{ color: "#fff", fontWeight: "900" }}>Sync to Marks Management</Text>
              </TouchableOpacity>
            )}

            {(selected.rows || []).map((row) => (
              <View key={row.studentId} style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: "#E2E8F0", paddingTop: 10 }}>
                <Text style={{ fontWeight: "900", color: "#334155" }}>{row.rollNo}. {row.studentName}</Text>
                {role === "teacher" && ["released", "returned", "draft"].includes(selected.status) ? (
                  <TextInput value={String(row.marks ?? "")} onChangeText={(value) => patchRow(row.studentId, "marks", value)} keyboardType="numeric" placeholder="Marks" style={{ marginTop: 6, borderWidth: 1, borderColor: "#E2E8F0", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }} />
                ) : (
                  <Text style={{ marginTop: 4, color: "#64748B" }}>Marks: {row.marks === "" || row.marks == null ? "—" : row.marks}</Text>
                )}
              </View>
            ))}
          </GlassCard>
        )}
      </ScrollView>
    </View>
  );
}
