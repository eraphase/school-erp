import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import AuroraBackground from "../../../shared/components/AuroraBackground";
import GlassCard from "../../../shared/components/GlassCard";
import { glassColors } from "../../../shared/theme/glass";
import { colors } from "../../../shared/theme/colors";
import {
  createOnlinePaymentOrder,
  fetchMyFees,
  fetchOnlinePaymentConfig,
  reportFailedOnlinePayment,
  verifyOnlinePayment,
} from "../../../api/feesApi";

import FeeSummaryCards from "./components/FeeSummaryCards";
import InstallmentList from "./components/InstallmentList";
import PaymentHistoryList from "./components/PaymentHistoryList";
import TransportCard from "./components/TransportCard";
import { useAppActiveRefresh } from "../../../hooks/useAppActiveRefresh";
import { Select, Segmented } from "../shared/formKit";

const normalize = (value = "") => String(value || "").trim().toUpperCase();
const formatCurrency = (value = 0) => `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;

// The backend /fees/me now returns class-wise { totals, classLedger, concession }.
// Map it to the shape the summary/installment/payment components expect.
const mapFeeStudent = (student = {}) => {
  const totals = student.totals || {};
  const ledger = Array.isArray(student.classLedger) ? student.classLedger : [];
  return {
    ...student,
    summary: {
      annual: totals.assigned || 0,
      concession: student.concession || 0,
      paid: totals.paid || 0,
      pending: totals.pending || 0,
      status: student.status || (totals.pending > 0 ? "Pending" : "Clear"),
    },
    installments: ledger.map((row, i) => ({
      id: `${row.className || "class"}-${i}`,
      term: row.className || "Class",
      months: "",
      status: row.status || (row.pending > 0 ? (row.paid > 0 ? "Partial" : "Due") : "Paid"),
      dueDate: "-",
      amount: row.assigned || 0,
      paid: row.paid || 0,
      balance: row.pending != null ? row.pending : Math.max(0, (row.assigned || 0) - (row.paid || 0)),
    })),
    payments: ledger.flatMap((row) =>
      (Array.isArray(row.payments) ? row.payments : []).map((p, i) => ({
        id: `${row.className || "class"}-${p.receiptNo || i}`,
        receiptNo: p.receiptNo || "—",
        date: p.date || "",
        mode: p.mode || "School Desk",
        status: "Paid",
        head: row.className || "Fee",
        amount: p.amount || 0,
      }))
    ),
  };
};

export default function FeesScreen({ user }) {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [activeAdmission, setActiveAdmission] = useState("");
  const [gateway, setGateway] = useState(null);
  const [gatewayError, setGatewayError] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [paymentMode, setPaymentMode] = useState("single");
  const [paymentAdmission, setPaymentAdmission] = useState("");
  const [paymentClassName, setPaymentClassName] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentBusy, setPaymentBusy] = useState(false);

  const profiles = Array.isArray(user?.studentProfiles) ? user.studentProfiles : [];
  const activeProfile = user?.activeStudent || profiles[0] || {};
  const defaultAdmission = normalize(activeProfile.admissionNumber || activeProfile.id || "");

  const load = useCallback(async ({ isRefresh = false } = {}) => {
    if (isRefresh) setRefreshing(true);
    setError("");
    try {
      const payload = await fetchMyFees();
      const list = Array.isArray(payload?.students) ? payload.students : [];
      setStudents(list.map(mapFeeStudent));
      setPaymentAmount("");
    } catch (err) {
      setError(err.message || "Failed to load fee details.");
    } finally {
      if (isRefresh) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(load, 0);
    return () => clearTimeout(timeout);
  }, [load]);

  useEffect(() => {
    let active = true;
    fetchOnlinePaymentConfig()
      .then((config) => {
        if (active) setGateway(config);
      })
      .catch((err) => {
        if (active) setGatewayError(err.message || "Unable to check online payment availability.");
      });
    return () => { active = false; };
  }, []);

  useAppActiveRefresh(load);

  const effectiveAdmission = activeAdmission || defaultAdmission;
  const paymentAdmissions = students.map((student) => normalize(student.admissionNumber));
  const effectivePaymentAdmission = paymentAdmissions.includes(normalize(paymentAdmission))
    ? normalize(paymentAdmission)
    : paymentAdmissions.includes(defaultAdmission)
      ? defaultAdmission
      : paymentAdmissions[0] || "";

  const activeStudent = useMemo(() => {
    if (!students.length) return null;
    const match = students.find((student) => normalize(student.admissionNumber) === effectiveAdmission);
    return match || students[0];
  }, [effectiveAdmission, students]);

  const selectedPaymentStudent = useMemo(
    () => students.find((student) => normalize(student.admissionNumber) === effectivePaymentAdmission) || null,
    [effectivePaymentAdmission, students]
  );
  const pendingSiblingTotal = students.reduce((sum, student) => sum + Math.max(0, Number(student.summary?.pending) || 0), 0);
  const selectedPendingClasses = useMemo(
    () => (selectedPaymentStudent?.installments || []).filter((entry) => Number(entry.balance) > 0),
    [selectedPaymentStudent]
  );

  const effectivePaymentClassName = selectedPendingClasses.some((entry) => entry.term === paymentClassName)
    ? paymentClassName
    : selectedPendingClasses[0]?.term || "";
  const selectedPaymentClass = selectedPendingClasses.find((entry) => entry.term === effectivePaymentClassName) || null;
  const familyPayments = students.flatMap((student) =>
    student.payments.map((payment) => ({
      ...payment,
      id: `${student.admissionNumber}-${payment.id}`,
      head: `${student.name || student.admissionNumber} · ${payment.head}`,
    }))
  );

  const payOnline = async () => {
    setError("");
    setPaymentMessage("");
    if (Platform.OS === "web") {
      setError("Open the student web portal to pay online from a browser.");
      return;
    }
    if (!gateway?.configured) {
      setError("Online payments are not available. Please contact the school accounts office.");
      return;
    }
    const amount = Number(paymentAmount);
    const maxAmount = paymentMode === "equal"
      ? pendingSiblingTotal
      : Number(selectedPaymentClass?.balance || 0);
    if (!Number.isFinite(amount) || amount <= 0 || amount > maxAmount) {
      setError(`Enter an amount greater than zero and no more than Rs. ${maxAmount.toLocaleString("en-IN")}.`);
      return;
    }

    setPaymentBusy(true);
    let orderId = "";
    try {
      if (paymentMode === "single" && (!selectedPaymentStudent || !selectedPaymentClass)) {
        throw new Error("Select a child and a fee class with an outstanding balance.");
      }
      const request = paymentMode === "equal"
        ? { allocationMode: "equal", amount }
        : {
            allocationMode: "single",
            admissionNumber: selectedPaymentStudent.admissionNumber,
            className: selectedPaymentClass.term,
            amount,
          };
      const order = await createOnlinePaymentOrder(request);
      orderId = order.orderId;
      const RazorpayCheckout = require("react-native-razorpay").default;
      let result;
      try {
        result = await RazorpayCheckout.open({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          name: "School Fees",
          description: paymentMode === "equal"
            ? `Equal sibling fee split · ${students.length} children`
            : `School fee · ${selectedPaymentClass.term}`,
          order_id: order.orderId,
          prefill: {
            name: selectedPaymentStudent?.name || activeStudent?.name || "",
            email: activeStudent?.email || "",
            contact: activeStudent?.guardianPhone || "",
          },
          notes: {
            admission_number: order.admissionNumber,
            allocation_mode: order.allocationMode,
            class_name: order.className,
          },
          theme: { color: "#4338CA" },
        });
      } catch (checkoutError) {
        try {
          await reportFailedOnlinePayment(orderId);
        } catch (recordError) {
          throw new Error(
            `${checkoutError.message || "Online payment could not be completed."} ` +
            `The failed attempt could not be recorded: ${recordError.message || "Unknown error."}`
          );
        }
        throw checkoutError;
      }
      const verification = await verifyOnlinePayment(result);
      setPaymentMessage(`${verification.message} Receipt: ${verification.receiptNo}.`);
      setPaymentAmount("");
      await load({ isRefresh: true });
    } catch (err) {
      setError(err.message || "Online payment could not be completed.");
    } finally {
      setPaymentBusy(false);
    }
  };

  const showSiblingSwitcher = students.length > 1;

  if (loading) {
    return (
      <View style={styles.screen}>
        <AuroraBackground />
        <View style={styles.centerFill}>
          <ActivityIndicator color={colors.primary} size="large" />
          <Text style={styles.loadingText}>Loading fee details...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <AuroraBackground />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load({ isRefresh: true })} tintColor={colors.primary} />
        }
      >
        <GlassCard style={styles.headerCard}>
          <View style={styles.headerRow}>
            <View style={[styles.headerIcon, { backgroundColor: `${glassColors.accent}1f`, borderColor: `${glassColors.accent}33` }]}>
              <Ionicons name="wallet-outline" size={20} color={glassColors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Fees &amp; Services</Text>
              {!!activeStudent && (
                <Text style={styles.headerSubtitle} numberOfLines={1}>
                  {activeStudent.name} | {activeStudent.className || "-"} | {activeStudent.admissionNumber}
                </Text>
              )}
            </View>
          </View>
        </GlassCard>

        {showSiblingSwitcher && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.siblingRow}
          >
            {students.map((student) => {
              const isActive = normalize(student.admissionNumber) === normalize(activeStudent?.admissionNumber);
              return (
                <TouchableOpacity
                  key={student.admissionNumber}
                  onPress={() => setActiveAdmission(normalize(student.admissionNumber))}
                  style={[styles.siblingPill, isActive && styles.siblingPillActive]}
                >
                  <View>
                    <Text style={[styles.siblingPillText, isActive && styles.siblingPillTextActive]} numberOfLines={1}>
                      {student.name || student.admissionNumber}
                    </Text>
                    <Text style={[styles.siblingBalance, isActive && styles.siblingPillTextActive]}>
                      Due {formatCurrency(student.summary.pending)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {!!error && (
          <GlassCard style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
          </GlassCard>
        )}

        {!error && !activeStudent && (
          <GlassCard style={styles.emptyCard}>
            <Ionicons name="document-text-outline" size={30} color={glassColors.inkFaint} />
            <Text style={styles.emptyText}>No fee record on file</Text>
          </GlassCard>
        )}

        {!error && !!activeStudent && !activeStudent.hasRecord && (
          <GlassCard style={styles.emptyCard}>
            <Ionicons name="document-text-outline" size={30} color={glassColors.inkFaint} />
            <Text style={styles.emptyText}>No fee record on file</Text>
          </GlassCard>
        )}

        {!error && !!activeStudent && activeStudent.hasRecord && (
          <>
            <FeeSummaryCards summary={activeStudent.summary} />
            <InstallmentList installments={activeStudent.installments} />
            <TransportCard transport={activeStudent.transport} />
          </>
        )}

        {!error && !!activeStudent && (
          <GlassCard style={styles.paymentCard}>
            <View style={styles.paymentHeader}>
              <Ionicons name="card-outline" size={18} color={glassColors.accent} />
              <Text style={styles.paymentTitle}>Pay school fees online</Text>
            </View>
            {!!paymentMessage && <Text style={styles.paymentSuccess}>{paymentMessage}</Text>}
            {!!gatewayError && <Text style={styles.paymentError}>{gatewayError}</Text>}
            {students.length > 1 && (
              <>
                <Text style={styles.paymentLabel}>Payment allocation</Text>
                <Segmented
                  options={[
                    { value: "single", label: "One child" },
                    { value: "equal", label: "Equal sibling split" },
                  ]}
                  value={paymentMode}
                  onChange={(value) => {
                    setPaymentMode(value);
                    setPaymentAmount("");
                  }}
                />
              </>
            )}

            {paymentMode === "single" ? (
              <>
                {students.length > 1 && (
                  <Select
                    label="Child"
                    value={effectivePaymentAdmission}
                    onChange={(value) => {
                      setPaymentAdmission(value);
                      setPaymentClassName("");
                      setPaymentAmount("");
                    }}
                    options={students.map((student) => ({
                      value: normalize(student.admissionNumber),
                      label: `${student.name || student.admissionNumber} · due ${formatCurrency(student.summary.pending)}`,
                    }))}
                  />
                )}
                {!!selectedPendingClasses.length && (
                  <Select
                    label="Fee class"
                    value={effectivePaymentClassName}
                    onChange={(value) => {
                      setPaymentClassName(value);
                      setPaymentAmount("");
                    }}
                    options={selectedPendingClasses.map((entry) => ({
                      value: entry.term,
                      label: `${entry.term} · due ${formatCurrency(entry.balance)}`,
                    }))}
                  />
                )}
                {!selectedPendingClasses.length && (
                  <Text style={styles.paymentHint}>This child has no pending fee balance.</Text>
                )}
              </>
            ) : (
              <View style={styles.siblingBalances}>
                <Text style={styles.paymentHint}>
                  Total sibling balance: {formatCurrency(pendingSiblingTotal)}. The server splits your amount equally among children with pending dues, then allocates each share across that child’s fee classes.
                </Text>
                {students.map((student) => (
                  <View key={student.admissionNumber} style={styles.balanceRow}>
                    <Text style={styles.balanceName}>{student.name || student.admissionNumber}</Text>
                    <Text style={styles.balanceAmount}>{formatCurrency(student.summary.pending)}</Text>
                  </View>
                ))}
              </View>
            )}

            {(gateway === null && !gatewayError) && (
              <Text style={styles.paymentHint}>Checking online payment availability…</Text>
            )}
            {gateway && !gateway.configured && (
              <Text style={styles.paymentWarning}>Online payments are not configured. Please contact the school accounts office.</Text>
            )}
            {gateway?.configured && pendingSiblingTotal > 0 && (
              <>
                <Text style={styles.paymentLabel}>
                  {paymentMode === "equal" ? "Total amount to split (INR)" : "Amount to pay (INR)"}
                </Text>
                <TextInput
                  value={paymentAmount}
                  onChangeText={setPaymentAmount}
                  keyboardType="decimal-pad"
                  placeholder={formatCurrency(paymentMode === "equal" ? pendingSiblingTotal : selectedPaymentClass?.balance || 0)}
                  placeholderTextColor={glassColors.inkFaint}
                  style={styles.paymentInput}
                />
                <TouchableOpacity
                  disabled={paymentBusy || (paymentMode === "single" && !selectedPaymentClass)}
                  onPress={payOnline}
                  style={[styles.payButton, (paymentBusy || (paymentMode === "single" && !selectedPaymentClass)) && styles.payButtonDisabled]}
                >
                  {paymentBusy
                    ? <ActivityIndicator size="small" color="#fff" />
                    : <Ionicons name="card-outline" size={17} color="#fff" />}
                  <Text style={styles.payButtonText}>
                    {paymentBusy ? "Processing payment…" : paymentMode === "equal" ? "Pay sibling fees" : "Pay selected child"}
                  </Text>
                </TouchableOpacity>
              </>
            )}
            {gateway?.configured && pendingSiblingTotal <= 0 && (
              <Text style={styles.paymentSuccess}>No linked student has pending fees.</Text>
            )}
          </GlassCard>
        )}

        {!error && !!activeStudent && (
          <PaymentHistoryList payments={familyPayments} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centerFill: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: "700",
    color: glassColors.inkSoft,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  headerCard: {
    padding: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: glassColors.ink,
  },
  headerSubtitle: {
    fontSize: 11,
    fontWeight: "700",
    color: glassColors.inkSoft,
    marginTop: 3,
  },
  siblingRow: {
    gap: 8,
    paddingVertical: 2,
  },
  siblingPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  siblingPillActive: {
    backgroundColor: glassColors.accent,
    borderColor: glassColors.accent,
  },
  siblingPillText: {
    fontSize: 12,
    fontWeight: "800",
    color: glassColors.inkSoft,
    maxWidth: 160,
  },
  siblingBalance: {
    fontSize: 10,
    fontWeight: "700",
    color: glassColors.warning,
    marginTop: 3,
  },
  siblingPillTextActive: {
    color: "#fff",
  },
  paymentCard: {
    padding: 16,
    gap: 12,
  },
  paymentHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  paymentTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: glassColors.ink,
  },
  paymentLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: glassColors.inkSoft,
    marginTop: 2,
  },
  paymentHint: {
    fontSize: 11,
    lineHeight: 17,
    fontWeight: "700",
    color: glassColors.inkSoft,
  },
  paymentWarning: {
    fontSize: 11,
    lineHeight: 17,
    fontWeight: "800",
    color: glassColors.warning,
    backgroundColor: "#FFFBEB",
    borderRadius: 12,
    padding: 12,
  },
  paymentError: {
    fontSize: 11,
    fontWeight: "800",
    color: glassColors.danger,
    backgroundColor: "#FEF2F2",
    borderRadius: 12,
    padding: 12,
  },
  paymentSuccess: {
    fontSize: 11,
    fontWeight: "800",
    color: glassColors.success,
    backgroundColor: "#F0FDF4",
    borderRadius: 12,
    padding: 12,
  },
  paymentInput: {
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    color: glassColors.ink,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: "800",
  },
  payButton: {
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: glassColors.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 16,
    marginTop: 2,
  },
  payButtonDisabled: {
    opacity: 0.55,
  },
  payButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
  },
  siblingBalances: {
    gap: 8,
  },
  balanceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  balanceName: {
    flex: 1,
    fontSize: 11,
    fontWeight: "800",
    color: glassColors.ink,
  },
  balanceAmount: {
    fontSize: 11,
    fontWeight: "900",
    color: glassColors.warning,
  },
  errorCard: {
    padding: 16,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "700",
    color: glassColors.danger,
    textAlign: "center",
  },
  emptyCard: {
    padding: 28,
    alignItems: "center",
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: "800",
    color: glassColors.inkFaint,
  },
});
