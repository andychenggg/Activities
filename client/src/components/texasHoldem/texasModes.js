import SmartToyOutlinedIcon from "@mui/icons-material/SmartToyOutlined";
import StyleOutlinedIcon from "@mui/icons-material/StyleOutlined";

// 德扑两种玩法的统一标识：列表卡片、牌桌页标题、指南共用，颜色和图标保持一致
export const TEXAS_MODES = {
    offline: { label: "线下记分", hint: "自带扑克牌，手机当筹码", color: "#2563eb", bg: "#eaf2ff", Icon: StyleOutlinedIcon },
    online: { label: "线上对局", hint: "系统发牌，手机直接打", color: "#0d766d", bg: "#e3f6f2", Icon: SmartToyOutlinedIcon },
};

export const texasMode = (playMode) => TEXAS_MODES[playMode === "online" ? "online" : "offline"];
