// 椭圆牌桌座位坐标（百分比，相对牌桌区域）。
// 观看者自己的座位固定在正下方，其余座位按座位号顺时针排布（屏幕上：下 → 左 → 上 → 右），与行动顺序一致。
// 观众以 0 号座位为基准。
// 座位沿椭圆按“等弧长”分布（而非等角度）：横屏宽桌把更多座位放在上下长边，竖屏窄桌放在左右两侧，10 人桌也不挤在两端。
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const SAMPLES = 720;

// 椭圆上从正下方（90°）开始、按弧长等分的 count 个角度
function equalArcAngles(count, rx, ry) {
    const lengths = [0];
    let previous = { x: 0, y: ry };
    for (let step = 1; step <= SAMPLES; step += 1) {
        const angle = Math.PI / 2 + (step / SAMPLES) * 2 * Math.PI;
        const point = { x: rx * Math.cos(angle), y: ry * Math.sin(angle) };
        lengths.push(lengths[step - 1] + Math.hypot(point.x - previous.x, point.y - previous.y));
        previous = point;
    }
    const total = lengths[SAMPLES];
    const angles = [];
    let cursor = 0;
    for (let index = 0; index < count; index += 1) {
        const target = (index / count) * total;
        while (cursor < SAMPLES - 1 && lengths[cursor + 1] < target) cursor += 1;
        const span = lengths[cursor + 1] - lengths[cursor] || 1;
        const fraction = (cursor + (target - lengths[cursor]) / span) / SAMPLES;
        angles.push(Math.PI / 2 + fraction * 2 * Math.PI);
    }
    return angles;
}

// aspect = 牌桌区域宽 / 高（像素），用于把百分比半径换算成真实形状
export function seatPositions(seatCount, anchorIndex = 0, { landscape = false, aspect = landscape ? 2.6 : 0.65 } = {}) {
    const radius = landscape ? { x: 42, y: 39 } : { x: 39, y: 41 };
    const betRadius = landscape ? { x: 27, y: 22 } : { x: 20, y: 26 };
    const angles = equalArcAngles(seatCount, radius.x * aspect, radius.y);
    const positions = new Map();
    for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) {
        const offset = (seatIndex - anchorIndex + seatCount) % seatCount;
        const cos = Math.cos(angles[offset]);
        const sin = Math.sin(angles[offset]);
        positions.set(seatIndex, {
            x: clamp(50 + radius.x * cos, landscape ? 8 : 11, landscape ? 92 : 89),
            y: clamp(50 + radius.y * sin, landscape ? 12 : 9, landscape ? 86 : 90),
            betX: 50 + betRadius.x * cos,
            betY: 50 + betRadius.y * sin,
        });
    }
    return positions;
}
