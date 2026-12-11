// Shared mobile surfaces and accents.
export const gradients = {
  aurora: ["#ffffff", "#ffffff", "#ffffff"],
  primary: ["#2563eb", "#1d4ed8"],
  chip: ["#2563eb", "#1d4ed8"],
  header: ["#eff6ff", "#dbeafe"],
};

export const glassColors = {
  ink: "#111827",
  inkSoft: "#475569",
  inkFaint: "#64748b",
  accent: "#2563eb",
  accentDeep: "#1d4ed8",
  violet: "#2563eb",
  sky: "#2563eb",
  success: "#10b981",
  warning: "#f59e0b",
  danger: "#f43f5e",
  cardBg: "#ffffff",
  cardBgStrong: "#ffffff",
  cardBgSoft: "#f8fafc",
  cardBorder: "#e2e8f0",
};

// Reusable style fragments
export const glassStyles = {
  card: {
    backgroundColor: glassColors.cardBg,
    borderWidth: 1,
    borderColor: glassColors.cardBorder,
    borderRadius: 24,
    shadowColor: "#0f172a",
    shadowOpacity: 0.05,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  cardStrong: {
    backgroundColor: glassColors.cardBgStrong,
    borderWidth: 1,
    borderColor: "#dbeafe",
    borderRadius: 24,
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  cardSoft: {
    backgroundColor: glassColors.cardBgSoft,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 16,
  },
  input: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#94a3b8",
    borderRadius: 18,
  },
};
