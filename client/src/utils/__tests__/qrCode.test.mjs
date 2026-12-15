import test from "node:test";
import assert from "node:assert/strict";
import { encodeQrMatrix } from "../qrCode.js";

// 验证标准定位符、暗点、时序图形、格式信息对称性及长短链接版本选择
test("encodeQrMatrix 支持短文本与真实长度邀请链接（V1-V10）且结构符合 ISO/IEC 18004", () => {
    const samples = [
        "HELLO",
        "http://127.0.0.1:5174/?guandan_score=abc123456789",
        "https://www.flowbyte.page/?guandan_score=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "https://www.flowbyte.page/?guandan_score=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef&from=share-room-with-long-query-param-1234567890",
    ];

    for (const url of samples) {
        const qr = encodeQrMatrix(url);
        assert.equal(qr.size, qr.version * 4 + 17);
        assert.equal(qr.modules.length, qr.size);
        assert.equal(qr.modules[0].length, qr.size);

        const m = qr.modules;
        const s = qr.size;

        // 1. 三个 7x7 定位符外框全黑、中心 3x3 全黑
        for (const [top, left] of [[0, 0], [0, s - 7], [s - 7, 0]]) {
            for (let i = 0; i < 7; i += 1) {
                assert.equal(m[top][left + i], true);
                assert.equal(m[top + 6][left + i], true);
                assert.equal(m[top + i][left], true);
                assert.equal(m[top + i][left + 6], true);
            }
            for (let dr = 2; dr <= 4; dr += 1) {
                for (let dc = 2; dc <= 4; dc += 1) {
                    assert.equal(m[top + dr][left + dc], true);
                }
            }
        }

        // 2. 固定暗点 (4*V+9, 8)
        assert.equal(m[4 * qr.version + 9][8], true);

        // 3. 时序图形交替黑白
        for (let i = 8; i < s - 8; i += 1) {
            assert.equal(m[6][i], i % 2 === 0);
            assert.equal(m[i][6], i % 2 === 0);
        }

        // 4. 两组格式信息镜像一致
        const topLeft = [
            [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
            [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
        ];
        const split = [
            [s - 1, 8], [s - 2, 8], [s - 3, 8], [s - 4, 8], [s - 5, 8], [s - 6, 8], [s - 7, 8],
            [8, s - 8], [8, s - 7], [8, s - 6], [8, s - 5], [8, s - 4], [8, s - 3], [8, s - 2], [8, s - 1],
        ];
        for (let i = 0; i < 15; i += 1) {
            assert.equal(m[topLeft[i][0]][topLeft[i][1]], m[split[i][0]][split[i][1]]);
        }
    }
});
