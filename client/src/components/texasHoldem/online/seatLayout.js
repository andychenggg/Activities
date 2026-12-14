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

// aspect = 牌桌区域宽 / 高（像素），用于把百分比半径换算成真实形状。
// 下注筹码放在座位朝桌心方向固定像素距离处（随 scale 放大），避开座位自身的名字和气泡：
// - 上下方向空间不够（手机横屏）时，改放在座位右侧；
// - 仍会压住桌心公共牌区域（board，像素半宽/半高）时标记 betHidden，此时座位气泡已写明下注额。
// centerBox 为桌心实际占用区（覆盖等待开局面板、公共牌+底池+状态、结算面板），座位包围盒按像素安全距主动避让。
export function seatPositions(seatCount, anchorIndex = 0, {
    landscape = false,
    compact = false,
    aspect = landscape ? 2.6 : 0.65,
    size = null,
    scale = 1,
    centerY = 50,
    board = null,
    centerBox = null,
} = {}) {
    const width = size?.width || 100 * aspect;
    const height = size?.height || 100;
    // 按座位实际像素半高（紧凑横屏约 45px * scale，常规含亮牌与牌型气泡约 58px * scale）算纵向安全边距，不顶破顶栏或压进底部操作区
    const seatMarginHalfH = (compact ? 45 : 58) * scale;
    const seatAvoidHalfH = (compact ? 46 : 64) * scale;
    const seatAvoidHalfW = (compact ? 46 : 50) * scale;
    const marginY = size?.height ? Math.min(compact ? 30 : 28, Math.ceil(((seatMarginHalfH + 2) / height) * 100)) : (landscape ? 16 : 13);
    const minX = landscape ? 8 : (seatCount >= 7 ? 10 : 11);
    const maxX = landscape ? 92 : (seatCount >= 7 ? 90 : 89);
    const minY = Math.max(compact ? 12 : landscape ? 14 : 11, marginY);
    const maxY = Math.min(compact ? 88 : landscape ? 86 : 89, 100 - marginY);
    const rx = landscape ? 42 : (seatCount >= 7 ? 42 : 39);
    const ry = Math.max(22, Math.min(landscape ? 39 : 41, (maxY - minY) / 2));
    const radius = { x: rx, y: ry };
    const angles = equalArcAngles(seatCount, radius.x * aspect, radius.y);
    const chip = { w: 36 * scale, h: 15 * scale };
    const avoidBox = centerBox || board;
    const avoidGap = compact ? 6 : 8;
    const positions = new Map();
    for (let seatIndex = 0; seatIndex < seatCount; seatIndex += 1) {
        const offset = (seatIndex - anchorIndex + seatCount) % seatCount;
        const cos = Math.cos(angles[offset]);
        const sin = Math.sin(angles[offset]);
        let x = clamp(50 + radius.x * cos, minX, maxX);
        let y = clamp(50 + radius.y * sin, minY, maxY);
        if (avoidBox && size?.width && size?.height) {
            const reqX = avoidBox.halfWidth + seatAvoidHalfW + avoidGap;
            const reqY = avoidBox.halfHeight + seatAvoidHalfH + avoidGap;
            let sx = ((x - 50) / 100) * width;
            let sy = ((y - centerY) / 100) * height;
            if (Math.abs(sx) < reqX && Math.abs(sy) < reqY) {
                const pushVerticalFirst = Math.abs(sx) < 1 || (reqY - Math.abs(sy)) <= (reqX - Math.abs(sx));
                if (pushVerticalFirst) {
                    y = clamp(centerY + ((sy >= 0 ? reqY : -reqY) / height) * 100, minY, maxY);
                    sy = ((y - centerY) / 100) * height;
                    if (Math.abs(sy) < reqY && Math.abs(sx) >= 1) {
                        x = clamp(50 + ((sx >= 0 ? reqX : -reqX) / width) * 100, minX, maxX);
                    }
                } else {
                    x = clamp(50 + ((sx >= 0 ? reqX : -reqX) / width) * 100, minX, maxX);
                    sx = ((x - 50) / 100) * width;
                    if (Math.abs(sx) < reqX) {
                        y = clamp(centerY + ((sy >= 0 ? reqY : -reqY) / height) * 100, minY, maxY);
                    }
                }
            }
        }
        // 座位到桌心的像素向量；上下方向座位更高（名字 + 气泡），需要走得更远
        const dx = ((50 - x) / 100) * width;
        const dy = ((centerY - y) / 100) * height;
        const length = Math.hypot(dx, dy) || 1;
        const vertical = Math.abs(dy) / length;
        const needed = (66 + 26 * vertical) * scale;
        let px;
        if (vertical > 0.8 && needed > length * 0.62) {
            // 上下空间不够：放到座位右侧、与头像齐平
            px = { x: 82 * scale, y: (dy < 0 ? -18 : 10) * scale };
        } else {
            px = { x: (dx / length) * needed, y: (dy / length) * needed };
        }
        const betX = x + (px.x / width) * 100;
        const betY = y + (px.y / height) * 100;
        let betHidden = false;
        if (board) {
            const cx = ((betX - 50) / 100) * width;
            const cy = ((betY - centerY) / 100) * height;
            betHidden = Math.abs(cx) < board.halfWidth + chip.w && Math.abs(cy) < board.halfHeight + chip.h;
        }
        positions.set(seatIndex, { x, y, betX, betY, betHidden });
    }
    return positions;
}
