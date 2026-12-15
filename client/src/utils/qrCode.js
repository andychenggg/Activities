// 纯前端本地 QR Code 编码器（ISO/IEC 18004，Byte 模式，纠错等级 M，支持 Version 1–10，最高 213 字节 UTF-8）。
// 零外部网络请求、零额外依赖，供掼蛋线下记分大厅生成邀请链接二维码。

const ALIGNMENT_CENTERS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
};

// Error Correction Level M（格式位 00），版本 1–10 分块表：[块数, 每块数据字节数] + 每块纠错字节数
const EC_M_SPECS = {
    1: { ecPerBlock: 10, groups: [[1, 16]] },
    2: { ecPerBlock: 16, groups: [[1, 28]] },
    3: { ecPerBlock: 26, groups: [[1, 44]] },
    4: { ecPerBlock: 18, groups: [[2, 32]] },
    5: { ecPerBlock: 24, groups: [[2, 43]] },
    6: { ecPerBlock: 16, groups: [[4, 27]] },
    7: { ecPerBlock: 18, groups: [[4, 31]] },
    8: { ecPerBlock: 22, groups: [[2, 38], [2, 39]] },
    9: { ecPerBlock: 22, groups: [[3, 36], [2, 37]] },
    10: { ecPerBlock: 26, groups: [[4, 43], [1, 44]] },
};

// GF(256) 指数/对数表（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11d）
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) {
        GF_EXP[i] = GF_EXP[i - 255];
    }
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i += 1) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j += 1) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function rsRemainder(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i += 1) {
        const factor = data[i] ^ rem[0];
        for (let j = 0; j < ecCount - 1; j += 1) {
            rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
        }
        rem[ecCount - 1] = gfMul(gen[ecCount], factor);
    }
    return rem;
}

function utf8Bytes(text) {
    if (typeof TextEncoder !== "undefined") {
        return Array.from(new TextEncoder().encode(text));
    }
    const encoded = unescape(encodeURIComponent(text));
    const out = [];
    for (let i = 0; i < encoded.length; i += 1) out.push(encoded.charCodeAt(i));
    return out;
}

function totalDataCodewords(version) {
    const spec = EC_M_SPECS[version];
    return spec.groups.reduce((sum, [blocks, dataLen]) => sum + blocks * dataLen, 0);
}

function chooseVersion(byteLen) {
    for (let v = 1; v <= 10; v += 1) {
        const countBits = v <= 9 ? 8 : 16;
        const capacityBytes = Math.floor((totalDataCodewords(v) * 8 - 4 - countBits) / 8);
        if (byteLen <= capacityBytes) return v;
    }
    throw new Error("二维码内容过长，超出当前版本容量");
}

function encodeDataCodewords(bytes, version) {
    const totalData = totalDataCodewords(version);
    const totalBits = totalData * 8;
    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
    };

    // Byte 模式指示符 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

    // 终止符（最多 4 bit 0）
    const termLen = Math.min(4, totalBits - bits.length);
    pushBits(0, termLen);
    // 补齐到字节边界
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
        codewords.push(byte);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < totalData) {
        codewords.push(padBytes[padIdx % 2]);
        padIdx += 1;
    }
    return codewords;
}

function interleaveCodewords(dataCodewords, version) {
    const spec = EC_M_SPECS[version];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    let maxDataLen = 0;

    for (const [count, dataLen] of spec.groups) {
        if (dataLen > maxDataLen) maxDataLen = dataLen;
        for (let b = 0; b < count; b += 1) {
            const slice = dataCodewords.slice(offset, offset + dataLen);
            offset += dataLen;
            dataBlocks.push(slice);
            ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
        }
    }

    const result = [];
    for (let i = 0; i < maxDataLen; i += 1) {
        for (let b = 0; b < dataBlocks.length; b += 1) {
            if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
        }
    }
    for (let i = 0; i < spec.ecPerBlock; i += 1) {
        for (let b = 0; b < ecBlocks.length; b += 1) {
            result.push(ecBlocks[b][i]);
        }
    }
    return result;
}

function bchFormatBits(maskPattern) {
    // EC Level M = 0b00
    const data = (0b00 << 3) | (maskPattern & 0b111);
    let rem = data << 10;
    for (let i = 14; i >= 10; i -= 1) {
        if (rem & (1 << i)) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i -= 1) {
        if (rem & (1 << i)) rem ^= 0x1f25 << (i - 12);
    }
    return (version << 12) | rem;
}

function buildFunctionMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

    const setFn = (r, c, dark) => {
        if (r < 0 || r >= size || c < 0 || c >= size) return;
        modules[r][c] = dark ? 1 : 0;
        isFunction[r][c] = 1;
    };

    const drawFinder = (top, left) => {
        for (let dr = -1; dr <= 7; dr += 1) {
            for (let dc = -1; dc <= 7; dc += 1) {
                const r = top + dr;
                const c = left + dc;
                if (r < 0 || r >= size || c < 0 || c >= size) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const dark = inOuter && (
                    dr === 0 || dr === 6 || dc === 0 || dc === 6
                    || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
                );
                setFn(r, c, dark);
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // 时序图形
    for (let i = 8; i < size - 8; i += 1) {
        setFn(6, i, i % 2 === 0);
        setFn(i, 6, i % 2 === 0);
    }

    // 校正图形
    const centers = ALIGNMENT_CENTERS[version];
    for (let i = 0; i < centers.length; i += 1) {
        for (let j = 0; j < centers.length; j += 1) {
            const cr = centers[i];
            const cc = centers[j];
            if (isFunction[cr][cc]) continue;
            for (let dr = -2; dr <= 2; dr += 1) {
                for (let dc = -2; dc <= 2; dc += 1) {
                    const dist = Math.max(Math.abs(dr), Math.abs(dc));
                    setFn(cr + dr, cc + dc, dist === 0 || dist === 2);
                }
            }
        }
    }

    // 预留格式信息区域与固定暗点
    for (let i = 0; i < 9; i += 1) {
        if (i !== 6) {
            setFn(8, i, false);
            setFn(i, 8, false);
        }
    }
    for (let i = 0; i < 8; i += 1) {
        setFn(8, size - 1 - i, false);
        setFn(size - 1 - i, 8, false);
    }
    setFn(4 * version + 9, 8, true);

    // 版本信息（Version >= 7）
    if (version >= 7) {
        const verBits = bchVersionBits(version);
        for (let i = 0; i < 18; i += 1) {
            const bit = Boolean((verBits >> i) & 1);
            const a = Math.floor(i / 3);
            const b = size - 11 + (i % 3);
            setFn(a, b, bit);
            setFn(b, a, bit);
        }
    }

    return { size, modules, isFunction };
}

function writeFormatInfo(modules, size, maskPattern) {
    const bits = bchFormatBits(maskPattern);
    // 左上（位 14→0）
    const topLeftCoords = [
        [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
        [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    // 左下 + 右上（位 14→0）
    const splitCoords = [
        [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8], [size - 5, 8], [size - 6, 8], [size - 7, 8],
        [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5], [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1],
    ];
    for (let idx = 0; idx < 15; idx += 1) {
        const bit = (bits >> (14 - idx)) & 1;
        const [r1, c1] = topLeftCoords[idx];
        const [r2, c2] = splitCoords[idx];
        modules[r1][c1] = bit;
        modules[r2][c2] = bit;
    }
}

function placeCodewords(modules, isFunction, size, codewords) {
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step += 1) {
            const r = upward ? size - 1 - step : step;
            for (let dc = 0; dc < 2; dc += 1) {
                const c = right - dc;
                if (isFunction[r][c]) continue;
                let bit = 0;
                if (bitIdx < totalBits) {
                    bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
                    bitIdx += 1;
                }
                modules[r][c] = bit;
            }
        }
        upward = !upward;
    }
}

function maskBit(pattern, r, c) {
    switch (pattern) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
    }
}

function applyMask(baseModules, isFunction, size, pattern) {
    const out = baseModules.map(row => Uint8Array.from(row));
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
            if (!isFunction[r][c] && maskBit(pattern, r, c)) {
                out[r][c] ^= 1;
            }
        }
    }
    writeFormatInfo(out, size, pattern);
    return out;
}

function penaltyScore(modules, size) {
    let score = 0;

    // 规则 1：同色连续 >= 5
    for (let r = 0; r < size; r += 1) {
        let runColor = modules[r][0];
        let runLen = 1;
        for (let c = 1; c < size; c += 1) {
            if (modules[r][c] === runColor) {
                runLen += 1;
            } else {
                if (runLen >= 5) score += 3 + (runLen - 5);
                runColor = modules[r][c];
                runLen = 1;
            }
        }
        if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c += 1) {
        let runColor = modules[0][c];
        let runLen = 1;
        for (let r = 1; r < size; r += 1) {
            if (modules[r][c] === runColor) {
                runLen += 1;
            } else {
                if (runLen >= 5) score += 3 + (runLen - 5);
                runColor = modules[r][c];
                runLen = 1;
            }
        }
        if (runLen >= 5) score += 3 + (runLen - 5);
    }

    // 规则 2：2x2 同色块
    for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
            const v = modules[r][c];
            if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
                score += 3;
            }
        }
    }

    // 规则 3：类似定位符的 1:1:3:1:1 比例
    const finderA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const finderB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    const matchSeq = (arr, start, pat) => {
        for (let k = 0; k < 11; k += 1) {
            if (arr[start + k] !== pat[k]) return false;
        }
        return true;
    };
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c <= size - 11; c += 1) {
            if (matchSeq(modules[r], c, finderA) || matchSeq(modules[r], c, finderB)) score += 40;
        }
    }
    const colBuf = new Uint8Array(size);
    for (let c = 0; c < size; c += 1) {
        for (let r = 0; r < size; r += 1) colBuf[r] = modules[r][c];
        for (let r = 0; r <= size - 11; r += 1) {
            if (matchSeq(colBuf, r, finderA) || matchSeq(colBuf, r, finderB)) score += 40;
        }
    }

    // 规则 4：暗块占比偏离 50%
    let dark = 0;
    for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) dark += modules[r][c];
    }
    const total = size * size;
    const deviation = Math.floor(Math.abs(dark * 20 - total * 10) / total);
    score += deviation * 10;

    return score;
}

export function encodeQrMatrix(text) {
    const content = String(text || "");
    const bytes = utf8Bytes(content);
    const version = chooseVersion(bytes.length);
    const dataCodewords = encodeDataCodewords(bytes, version);
    const interleaved = interleaveCodewords(dataCodewords, version);
    const { size, modules, isFunction } = buildFunctionMatrix(version);
    placeCodewords(modules, isFunction, size, interleaved);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMatrix = null;
    for (let pattern = 0; pattern < 8; pattern += 1) {
        const candidate = applyMask(modules, isFunction, size, pattern);
        const s = penaltyScore(candidate, size);
        if (s < bestScore) {
            bestScore = s;
            bestMask = pattern;
            bestMatrix = candidate;
        }
    }

    return {
        version,
        size,
        maskPattern: bestMask,
        modules: bestMatrix.map(row => Array.from(row, bit => bit === 1)),
    };
}
