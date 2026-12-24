export interface NormalizedPhoneResult {
  original: string;
  normalized: string | null;
  countryCode: string;
  isValid: boolean;
  isEmpty: boolean;
  error: string | null;
}

const VALID_INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Normalizes supported Indian mobile number formats without altering ambiguous inputs.
 * Supported: +91XXXXXXXXXX, 91XXXXXXXXXX, 0XXXXXXXXXX, XXXXXXXXXX, spaces/hyphens/parentheses.
 */
export function normalizeIndianMobile(rawInput: string | number | null | undefined): NormalizedPhoneResult {
  if (rawInput === null || rawInput === undefined) {
    return {
      original: "",
      normalized: null,
      countryCode: "+91",
      isValid: false,
      isEmpty: true,
      error: "Empty mobile number",
    };
  }

  let original = String(rawInput).trim();
  if (!original) {
    return {
      original: "",
      normalized: null,
      countryCode: "+91",
      isValid: false,
      isEmpty: true,
      error: "Empty mobile number",
    };
  }

  // Handle Excel scientific notation corruption gracefully (e.g. 9.87654E+09)
  if (/^\d+(\.\d+)?[eE]\+\d+$/.test(original)) {
    const parsed = Number(original);
    if (Number.isFinite(parsed) && parsed > 0) {
      original = Math.round(parsed).toString();
    }
  }

  // Reject clearly unsupported international prefixes starting with + other than +91
  const compactForPrefix = original.replace(/[\s\-().]/g, "");
  if (compactForPrefix.startsWith("+") && !compactForPrefix.startsWith("+91")) {
    return {
      original,
      normalized: null,
      countryCode: "UNSUPPORTED",
      isValid: false,
      isEmpty: false,
      error: "Unsupported country code (only India +91 is supported)",
    };
  }

  // Reject alphabetic characters
  if (/[a-zA-Z]/.test(compactForPrefix)) {
    return {
      original,
      normalized: null,
      countryCode: "+91",
      isValid: false,
      isEmpty: false,
      error: "Contains invalid non-numeric characters",
    };
  }

  // Strip formatting characters (spaces, hyphens, dots, parentheses, leading +)
  let digits = compactForPrefix.replace(/\D/g, "");

  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  } else if (digits.length === 13 && digits.startsWith("091")) {
    digits = digits.slice(3);
  } else if (digits.length === 14 && digits.startsWith("0091")) {
    digits = digits.slice(4);
  }

  if (digits.length !== 10) {
    return {
      original,
      normalized: null,
      countryCode: "+91",
      isValid: false,
      isEmpty: false,
      error: `Expected 10-digit Indian mobile number (got ${digits.length} digits)`,
    };
  }

  if (!VALID_INDIAN_MOBILE_REGEX.test(digits)) {
    return {
      original,
      normalized: null,
      countryCode: "+91",
      isValid: false,
      isEmpty: false,
      error: "Invalid Indian mobile prefix (must start with 6, 7, 8, or 9)",
    };
  }

  return {
    original,
    normalized: digits,
    countryCode: "+91",
    isValid: true,
    isEmpty: false,
    error: null,
  };
}

export function formatIndianDisplay(normalized: string | null | undefined): string {
  if (!normalized || normalized.length !== 10) return normalized || "—";
  return `+91 ${normalized.slice(0, 5)} ${normalized.slice(5)}`;
}

/**
 * Normalizes provider operator names for unified reporting while preserving original raw value.
 * Vodafone and Idea are consolidated to "Vodafone Idea (Vi)".
 */
export function normalizeOperatorName(rawOperator: string | null | undefined): string {
  if (!rawOperator) return "Unknown";
  const clean = rawOperator.trim();
  const lower = clean.toLowerCase();

  if (lower === "vi" || lower.includes("vodafone") || lower.includes("idea")) {
    return "Vodafone Idea (Vi)";
  }
  if (lower.includes("jio") || lower.includes("reliance")) {
    return "Reliance Jio";
  }
  if (lower.includes("airtel") || lower.includes("bharti")) {
    return "Bharti Airtel";
  }
  if (lower.includes("bsnl")) {
    return "BSNL";
  }
  if (lower.includes("mtnl")) {
    return "MTNL";
  }
  if (lower === "unknown" || lower === "other" || lower === "not available") {
    return "Unknown";
  }
  return clean;
}

/**
 * Prevents spreadsheet formula injection (CSV/Excel Injection)
 * by neutralizing values starting with =, +, -, @, tab, or carriage return.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Detects likely mobile number column names automatically in uploaded spreadsheets.
 */
export function detectMobileColumns(headers: string[]): string[] {
  const patterns = [
    /^mobile$/i,
    /mobile\s*number/i,
    /mobile\s*no/i,
    /contact\s*number/i,
    /contact\s*no/i,
    /^phone$/i,
    /phone\s*number/i,
    /phone\s*no/i,
    /customer\s*mobile/i,
    /primary\s*number/i,
    /alternate\s*number/i,
    /whatsapp/i,
    /^msisdn$/i,
    /^number$/i,
  ];
  return headers.filter((h) => patterns.some((re) => re.test(h.trim())));
}

export function detectMetaColumn(headers: string[], kind: "name" | "ref"): string | null {
  const patterns =
    kind === "name"
      ? [/customer\s*name/i, /full\s*name/i, /^name$/i, /client\s*name/i, /contact\s*name/i]
      : [/customer\s*id/i, /reference/i, /ref\s*no/i, /ref\s*id/i, /^id$/i, /lead\s*id/i];
  for (const h of headers) {
    if (patterns.some((re) => re.test(h.trim()))) return h;
  }
  return null;
}

export const SUPPORTED_OPERATORS = [
  "Reliance Jio",
  "Bharti Airtel",
  "Vodafone Idea (Vi)",
  "BSNL",
  "MTNL",
  "Unknown",
] as const;

export const TELECOM_CIRCLES = [
  "Andhra Pradesh & Telangana",
  "Assam",
  "Bihar & Jharkhand",
  "Delhi NCR",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu & Kashmir",
  "Karnataka",
  "Kerala",
  "Kolkata",
  "Madhya Pradesh & Chhattisgarh",
  "Maharashtra & Goa",
  "Mumbai",
  "North East",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Tamil Nadu",
  "UP East",
  "UP West",
  "West Bengal",
] as const;
