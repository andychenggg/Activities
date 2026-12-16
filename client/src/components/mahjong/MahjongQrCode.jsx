import LocalQrCode from "../LocalQrCode";

/**
 * 麻将牌桌本地二维码组件（复用全局共用 LocalQrCode，保持麻将主题边框与阴影）。
 */
export default function MahjongQrCode({ value, size = 188, label = "麻将牌桌邀请二维码" }) {
    return (
        <LocalQrCode
            value={value}
            size={size}
            label={label}
            borderColor="#ddd6fe"
            shadow="0 6px 18px rgba(124, 58, 237, 0.08)"
        />
    );
}
