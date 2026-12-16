import { parseDbDate } from "./dateTime";

export const isActiveMember = membership => Boolean(membership?.is_member && membership?.status === "active");

export const membershipTitle = membership => {
    if (!isActiveMember(membership)) return "普通用户";
    return membership.kind === "lifetime" ? "永久会员" : "限时会员";
};

export const formatMembershipTime = value => {
    const date = parseDbDate(value);
    return date ? date.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" }) : "—";
};

export const membershipDescription = membership => {
    if (isActiveMember(membership)) {
        return membership.kind === "lifetime"
            ? "永久有效"
            : `有效至 ${formatMembershipTime(membership.expires_at)}`;
    }
    if (membership?.status === "expired") return `会员已于 ${formatMembershipTime(membership.expires_at)} 到期`;
    if (membership?.status === "revoked") return "会员身份已取消";
    return "当前未开通会员";
};
