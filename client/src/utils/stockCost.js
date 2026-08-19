export const MARKET_LABELS = { CN: "A股", HK: "港股", US: "美股", OTHER: "其他" };
export const MARKET_CURRENCIES = { CN: "CNY", HK: "HKD", US: "USD", OTHER: "" };

export const STATE_COPY = {
    held: { label: "持有中", color: "success" },
    not_bought: { label: "未买入", color: "warning" },
    closed: { label: "已平仓", color: "default" },
    transformed: { label: "已转分支", color: "info" },
};

export function formatDecimal(value, maxFraction = 6) {
    if (value === null || value === undefined || value === "") return "—";
    const source = String(value);
    const negative = source.startsWith("-");
    const unsigned = negative ? source.slice(1) : source;
    const [integer = "0", fraction = ""] = unsigned.split(".");
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const trimmedFraction = fraction.slice(0, maxFraction).replace(/0+$/, "");
    return `${negative ? "-" : ""}${grouped}${trimmedFraction ? `.${trimmedFraction}` : ""}`;
}

export const formatMoney = (value, currency, maxFraction = 6) => (
    value === null || value === undefined ? "—" : `${currency} ${formatDecimal(value, maxFraction)}`
);

export const isNegative = value => String(value || "0").startsWith("-");
export const isPositive = value => !isNegative(value) && String(value || "0") !== "0";

export function localDateTimeValue(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
    return local.toISOString().slice(0, 16);
}

export function toIsoDateTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
