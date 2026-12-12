import SvgIcon from "@mui/material/SvgIcon";

// 各游戏的自绘线性图标（24×24，currentColor 描边），MUI 图标库没有对应的牌类/麻将/桌球图标。
const strokeProps = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
};

function GameIcon({ children, ...props }) {
    return (
        <SvgIcon viewBox="0 0 24 24" {...props}>
            <g {...strokeProps}>{children}</g>
        </SvgIcon>
    );
}

// 锄大D：两张叠放的牌，正面是黑桃（♠2 为最大牌）。
export function BigTwoIcon(props) {
    return (
        <GameIcon {...props}>
            <rect x="3.2" y="5.2" width="10.6" height="15" rx="1.8" transform="rotate(-12 8.5 12.7)" />
            <rect x="9" y="3.6" width="11" height="15.6" rx="1.8" fill="var(--icon-card-fill, #fff)" />
            <path
                d="M14.5 7.4c-1.6 1.7-3.1 2.8-3.1 4.3a1.75 1.75 0 0 0 3.1 1.1 1.75 1.75 0 0 0 3.1-1.1c0-1.5-1.5-2.6-3.1-4.3Z"
                fill="currentColor"
                stroke="none"
            />
            <path d="M14.5 12.4 13.5 15h2Z" fill="currentColor" stroke="none" />
        </GameIcon>
    );
}

// 斗地主：三张扇形展开的牌，正面一张印皇冠代表地主。
export function DouDizhuIcon(props) {
    return (
        <GameIcon {...props}>
            <rect x="8.3" y="4.4" width="7.4" height="12.4" rx="1.4" transform="rotate(-22 12 23)" fill="var(--icon-card-fill, #fff)" />
            <rect x="8.3" y="4.4" width="7.4" height="12.4" rx="1.4" transform="rotate(22 12 23)" fill="var(--icon-card-fill, #fff)" />
            <rect x="8.3" y="4.4" width="7.4" height="12.4" rx="1.4" fill="var(--icon-card-fill, #fff)" />
            <path d="M9.8 12.9 9.4 8.8l1.4 1.3L12 8l1.2 2.1 1.4-1.3-.4 4.1Z" fill="currentColor" strokeWidth={0.8} />
        </GameIcon>
    );
}

// 德州扑克：一枚筹码，边缘一圈色块，中间内圈。
export function PokerChipIcon(props) {
    return (
        <GameIcon {...props}>
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="6.9" strokeWidth={2.6} strokeLinecap="butt" strokeDasharray="3.2 4.03" />
            <circle cx="12" cy="12" r="3.6" />
        </GameIcon>
    );
}

// 麻将：一张立起的“中”字牌，底边加厚表示牌身厚度。
export function MahjongIcon(props) {
    return (
        <GameIcon {...props}>
            <rect x="5.6" y="2.8" width="12.8" height="18.4" rx="2" />
            <path d="M5.8 17.6h12.4" />
            <rect x="8.9" y="7.4" width="6.2" height="4.4" rx="0.6" />
            <path d="M12 5.2v10" />
        </GameIcon>
    );
}

// 桌球：8 号球。
export function EightBallIcon(props) {
    return (
        <GameIcon {...props}>
            <circle cx="12" cy="12" r="8.6" />
            <circle cx="12" cy="11.2" r="3.9" />
            <circle cx="12" cy="9.8" r="1.05" strokeWidth={1.3} />
            <circle cx="12" cy="12.6" r="1.35" strokeWidth={1.3} />
        </GameIcon>
    );
}

// 掼蛋：两副叠牌，正面印红心象征逢人配级牌。
export function GuandanIcon(props) {
    return (
        <GameIcon {...props}>
            <rect x="3.2" y="5.4" width="10.4" height="14.8" rx="1.8" transform="rotate(-10 8.4 12.8)" />
            <rect x="9.2" y="3.6" width="11.2" height="15.6" rx="1.8" fill="var(--icon-card-fill, #fff)" />
            <path
                d="M14.8 14.3s-2.9-1.9-2.9-3.9a1.65 1.65 0 0 1 2.9-1.05 1.65 1.65 0 0 1 2.9 1.05c0 2-2.9 3.9-2.9 3.9Z"
                fill="currentColor"
                stroke="none"
            />
        </GameIcon>
    );
}
