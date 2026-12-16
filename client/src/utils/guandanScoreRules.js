// 掼蛋线下记分纯前端规则与全量重放引擎（ESM）。
// 队伍、升级与过 A 判定与 server/guandan-rules.js（handOutcome / applyHandResult）保持 100% 一致，
// 字段与枚举对齐后端契约（failARule: 'keep_a' | 'reset_to_2'，rankings: 0..3 完整 4 席排列）。

export const SEATS = [0, 1, 2, 3];
export const RANK_MIN = 2;
export const RANK_ACE = 14;
export const ACE_FAIL_RESET_THRESHOLD = 3;

export const RANK_TITLES = ["头游", "二游", "三游", "末游"];
export const TEAM_NAMES = ["甲队", "乙队"];

export const FAIL_A_RULES = {
    KEEP_A: "keep_a",
    RESET_TO_2: "reset_to_2",
};

// 兼容别名
export const ACE_RULES = {
    KEEP_A: FAIL_A_RULES.KEEP_A,
    RESET_TO_2: FAIL_A_RULES.RESET_TO_2,
    KEEP_ACE: FAIL_A_RULES.KEEP_A,
    RESET_AFTER_3: FAIL_A_RULES.RESET_TO_2,
};

export const ACE_RULE_OPTIONS = [
    {
        value: FAIL_A_RULES.KEEP_A,
        title: "一直打 A（默认，同线上）",
        shortLabel: "打 A 不退回",
        description: "打到 A 后一直打 A，直到本队拿头游且队友非末游过 A 获胜，失败多少次都不退回。",
    },
    {
        value: FAIL_A_RULES.RESET_TO_2,
        title: "打 A 三次不过退回打 2",
        shortLabel: "打 A 三次不过退 2",
        description: "某队到 A 后，只要本把打的是该队的 A 且没过 A（对方拿头游，或本队头游但队友末游）即记 1 次失败；满 3 次该队退回打 2 并清零次数，下把照常打本把胜方的级。",
    },
];

const LEVEL_LABELS = {
    2: "2",
    3: "3",
    4: "4",
    5: "5",
    6: "6",
    7: "7",
    8: "8",
    9: "9",
    10: "10",
    11: "J",
    12: "Q",
    13: "K",
    14: "A",
};

export function normalizeAceRule(value) {
    if (!value) return FAIL_A_RULES.KEEP_A;
    const raw = String(value).trim().toLowerCase();
    if (
        raw === FAIL_A_RULES.RESET_TO_2
        || raw === "reset_after_3"
        || raw === "reset_after_three"
        || raw === "three_fails_reset"
        || raw === "three_strikes"
        || raw === "reset_on_3_fails"
        || raw === "2"
    ) {
        return FAIL_A_RULES.RESET_TO_2;
    }
    return FAIL_A_RULES.KEEP_A;
}

export function aceRuleMeta(rule) {
    const normalized = normalizeAceRule(rule);
    return ACE_RULE_OPTIONS.find(item => item.value === normalized) || ACE_RULE_OPTIONS[0];
}

export function levelLabel(level) {
    return LEVEL_LABELS[Number(level)] || "?";
}

export function teamOf(seat) {
    return seat % 2;
}

export function partnerOf(seat) {
    return (seat + 2) % 4;
}

export function teamName(team) {
    if (team === 0) return TEAM_NAMES[0];
    if (team === 1) return TEAM_NAMES[1];
    return "未定";
}

export function seatDisplayName(seatIndex, seatsOrNames) {
    if (Array.isArray(seatsOrNames)) {
        const found = seatsOrNames.find(item => item && Number(item.seatIndex ?? item.seat_index) === seatIndex);
        if (found) {
            const name = found.displayName || found.nickname || found.name;
            if (name) return String(name);
        }
        if (typeof seatsOrNames[seatIndex] === "string" && seatsOrNames[seatIndex].trim()) {
            return seatsOrNames[seatIndex].trim();
        }
    } else if (seatsOrNames && typeof seatsOrNames === "object") {
        const direct = seatsOrNames[seatIndex];
        if (typeof direct === "string" && direct.trim()) return direct.trim();
        if (direct && (direct.displayName || direct.nickname || direct.name)) {
            return String(direct.displayName || direct.nickname || direct.name);
        }
    }
    return `${seatIndex + 1} 号位`;
}

// 校验 4 人名次顺序（rankings）是否合法：必须为长度 4 且恰含 0,1,2,3 各一次
export function validateFinishOrder(order4) {
    if (!Array.isArray(order4) || order4.length !== 4) {
        return { valid: false, error: "名次必须包含 4 个座位" };
    }
    const normalized = [];
    const seen = new Set();
    for (let i = 0; i < 4; i += 1) {
        const seat = Number(order4[i]);
        if (!Number.isInteger(seat) || seat < 0 || seat > 3) {
            return { valid: false, error: "座位编号必须为 0 到 3 的整数" };
        }
        if (seen.has(seat)) {
            return { valid: false, error: "名次中存在重复座位" };
        }
        seen.add(seat);
        normalized.push(seat);
    }
    return { valid: true, order: normalized };
}

// 快捷选人推导：
// 1. 头游与二游同队（双下）：非展开模式下直接完成，三游/末游按座位升序自动补齐为完整 4 席 rankings；
//    展开模式下可继续指定三游，末游自动补齐。
// 2. 头游与二游不同队：必须再选三游，选完三游后末游自动补齐。
export function deriveQuickFinishOrder(picked = [], { expanded = false } = {}) {
    const clean = [];
    const seen = new Set();
    for (const raw of picked) {
        const seat = Number(raw);
        if (Number.isInteger(seat) && seat >= 0 && seat <= 3 && !seen.has(seat)) {
            seen.add(seat);
            clean.push(seat);
        }
    }

    const remaining = SEATS.filter(s => !seen.has(s));

    if (clean.length === 0) {
        return {
            complete: false,
            picked: clean,
            order: null,
            autoFilled: [],
            nextRankIndex: 0,
            nextPrompt: "请先点选头游（第 1 个出完牌）",
            sameTeamTopTwo: false,
            canExpandRest: false,
        };
    }

    if (clean.length === 1) {
        return {
            complete: false,
            picked: clean,
            order: null,
            autoFilled: [],
            nextRankIndex: 1,
            nextPrompt: "请点选二游（第 2 个出完牌）",
            sameTeamTopTwo: false,
            canExpandRest: false,
        };
    }

    const sameTeamTopTwo = teamOf(clean[0]) === teamOf(clean[1]);

    if (clean.length === 2) {
        if (sameTeamTopTwo && !expanded) {
            return {
                complete: true,
                picked: clean,
                order: [clean[0], clean[1], remaining[0], remaining[1]],
                autoFilled: remaining.slice(),
                nextRankIndex: null,
                nextPrompt: "头游与二游同队（双下），已自动补齐三游与末游，可直接提交",
                sameTeamTopTwo: true,
                canExpandRest: true,
            };
        }
        return {
            complete: false,
            picked: clean,
            order: null,
            autoFilled: [],
            nextRankIndex: 2,
            nextPrompt: sameTeamTopTwo
                ? "已展开细选：请点选三游（末游将自动补齐）"
                : "头游与二游不同队，请继续点选三游（末游将自动补齐）",
            sameTeamTopTwo,
            canExpandRest: false,
        };
    }

    if (clean.length === 3) {
        return {
            complete: true,
            picked: clean,
            order: [clean[0], clean[1], clean[2], remaining[0]],
            autoFilled: [remaining[0]],
            nextRankIndex: null,
            nextPrompt: "已选齐头游、二游、三游，末游已自动补齐",
            sameTeamTopTwo,
            canExpandRest: false,
        };
    }

    return {
        complete: true,
        picked: clean.slice(0, 4),
        order: clean.slice(0, 4),
        autoFilled: [],
        nextRankIndex: null,
        nextPrompt: "已完成 4 人名次选择",
        sameTeamTopTwo,
        canExpandRest: false,
    };
}

// 单把名次 → 胜方、升级幅度与是否双下（与 server/guandan-rules.js handOutcome 一致）
export function handOutcome(order4) {
    const check = validateFinishOrder(order4);
    if (!check.valid) throw new Error(check.error);
    const order = check.order;
    const first = order[0];
    const winnerTeam = teamOf(first);
    const partnerIndex = order.indexOf(partnerOf(first));
    if (partnerIndex === 1) return { winnerTeam, upgrade: 3, doubleDown: true, partnerRankIndex: 1 };
    if (partnerIndex === 2) return { winnerTeam, upgrade: 2, doubleDown: false, partnerRankIndex: 2 };
    return { winnerTeam, upgrade: 1, doubleDown: false, partnerRankIndex: 3 };
}

// 进贡、抗贡与先出文字提示（与 server/guandan-rules.js planTribute/assignTribute 及 master 权威规则 100% 一致，纯文字提示、不记录抗贡）
export function buildTributeHint(order4, seatsOrNames = null, { gameWinner = null } = {}) {
    if (gameWinner !== null && gameWinner !== undefined) {
        return {
            type: "none",
            ended: true,
            doubleDown: false,
            upgrade: 0,
            payerRule: "none",
            payers: [],
            receivers: [],
            payerSeats: [],
            receiverSeats: [],
            firstLeadSeat: null,
            antiLeadSeat: null,
            text: `本局已由${teamName(gameWinner)}过 A 结束，无下把进贡`,
            antiTributeText: "",
        };
    }
    const check = validateFinishOrder(order4);
    if (!check.valid) {
        return {
            type: "none",
            ended: false,
            doubleDown: false,
            upgrade: 0,
            payerRule: "none",
            payers: [],
            receivers: [],
            payerSeats: [],
            receiverSeats: [],
            firstLeadSeat: null,
            antiLeadSeat: null,
            text: "",
            antiTributeText: "",
        };
    }
    const order = check.order;
    const { winnerTeam, upgrade, doubleDown } = handOutcome(order);
    const losers = order.filter(seat => teamOf(seat) !== winnerTeam);

    if (doubleDown) {
        const firstSeat = order[0];
        const secondSeat = order[1];
        const thirdSeat = order[2];
        const fourthSeat = order[3];
        const firstName = seatDisplayName(firstSeat, seatsOrNames);
        const secondName = seatDisplayName(secondSeat, seatsOrNames);
        const thirdName = seatDisplayName(thirdSeat, seatsOrNames);
        const fourthName = seatDisplayName(fourthSeat, seatsOrNames);
        return {
            type: "double",
            ended: false,
            doubleDown: true,
            upgrade: 3,
            payerRule: "double_down",
            payers: [
                { seatIndex: thirdSeat, displayName: thirdName },
                { seatIndex: fourthSeat, displayName: fourthName },
            ],
            receivers: [
                { seatIndex: firstSeat, displayName: firstName },
                { seatIndex: secondSeat, displayName: secondName },
            ],
            payerSeats: [thirdSeat, fourthSeat],
            receiverSeats: [firstSeat, secondSeat],
            firstLeadSeat: null,
            antiLeadSeat: firstSeat,
            text: `下把双贡：三游 ${thirdName}、末游 ${fourthName} → 头游 ${firstName}（最大牌）、二游 ${secondName}（次大牌）；还贡后由进贡最大牌的一方先出`,
            antiTributeText: `抗贡：三游 ${thirdName} 与末游 ${fourthName} 合计持两张大王即抗贡免进贡，改由上把头游 ${firstName} 先出（仅作提示，不记抗贡）`,
        };
    }

    // 单贡：输方最末一人向头游进贡
    // - 队友三游（升 2 级）：由末游向头游单贡，仅末游本人持两张大王抗贡；
    // - 头游和末游同队（升 1 级）：由对方三游（输方最末一人）向头游单贡，仅对方三游本人持两张大王抗贡。
    const payerSeat = losers[losers.length - 1];
    const payerRankIdx = order.indexOf(payerSeat);
    const receiverSeat = order[0];
    const payerName = seatDisplayName(payerSeat, seatsOrNames);
    const receiverName = seatDisplayName(receiverSeat, seatsOrNames);
    const isOpponentThird = payerRankIdx === 2;
    const payerRoleLabel = isOpponentThird
        ? `对方三游 ${payerName}（输方最末）`
        : `末游 ${payerName}`;
    const payerShortRole = isOpponentThird ? `对方三游 ${payerName}` : `末游 ${payerName}`;

    return {
        type: "single",
        ended: false,
        doubleDown: false,
        upgrade,
        payerRule: isOpponentThird ? "opponent_third_to_first" : "fourth_to_first",
        payers: [{ seatIndex: payerSeat, displayName: payerName }],
        receivers: [{ seatIndex: receiverSeat, displayName: receiverName }],
        payerSeats: [payerSeat],
        receiverSeats: [receiverSeat],
        firstLeadSeat: payerSeat,
        antiLeadSeat: receiverSeat,
        text: `下把单贡：${payerRoleLabel} → 头游 ${receiverName}；还贡后由${payerShortRole} 先出`,
        antiTributeText: `抗贡：仅${payerShortRole} 本人持两张大王时抗贡免进贡，改由上把头游 ${receiverName} 先出（仅作提示，不记抗贡）`,
    };
}

// 统一解析展示用的进贡/抗贡提示：只要有名次顺序就按权威纯规则计算完整文案，否则回退服务端提示
export function resolveTributeHint({ rankings = null, seats = null, serverHint = null, gameWinner = null } = {}) {
    if (gameWinner !== null && gameWinner !== undefined) {
        return buildTributeHint(rankings, seats, { gameWinner });
    }
    if (Array.isArray(rankings) && validateFinishOrder(rankings).valid) {
        return buildTributeHint(rankings, seats, { gameWinner: null });
    }
    if (serverHint && typeof serverHint === "object") {
        return serverHint;
    }
    return {
        type: "none",
        ended: false,
        doubleDown: false,
        upgrade: 0,
        payerRule: "none",
        payers: [],
        receivers: [],
        payerSeats: [],
        receiverSeats: [],
        firstLeadSeat: null,
        antiLeadSeat: null,
        text: "",
        antiTributeText: "",
    };
}

export function createInitialRoundState() {
    return {
        teamLevels: [RANK_MIN, RANK_MIN],
        playingTeam: 0, // 与后端契约一致：新局初始两队均为 2、打队 0 的 2
        currentLevel: RANK_MIN,
        aceFailCounts: [0, 0],
        gameWinner: null,
        activeHandCount: 0,
        lastTributeHint: {
            type: "none",
            ended: false,
            doubleDown: false,
            upgrade: 0,
            payerRule: "none",
            payers: [],
            receivers: [],
            payerSeats: [],
            receiverSeats: [],
            firstLeadSeat: null,
            antiLeadSeat: null,
            text: "",
            antiTributeText: "",
        },
    };
}

// 应用单把结果（与 server/guandan-rules.js applyHandResult 及后端契约 failARule 一致）
export function applyOfflineHandResult(state, order4, failARule = FAIL_A_RULES.KEEP_A, seatsOrNames = null) {
    const normalizedRule = normalizeAceRule(failARule);
    const check = validateFinishOrder(order4);
    if (!check.valid) throw new Error(check.error);
    const order = check.order;

    const teamLevelsBefore = [
        Number(state?.teamLevels?.[0] ?? RANK_MIN),
        Number(state?.teamLevels?.[1] ?? RANK_MIN),
    ];
    const playingTeamBefore = state?.playingTeam === 0 || state?.playingTeam === 1 ? state.playingTeam : 0;
    const levelBefore = teamLevelsBefore[playingTeamBefore];
    const aceFailCountsBefore = [
        Number(state?.aceFailCounts?.[0] ?? 0),
        Number(state?.aceFailCounts?.[1] ?? 0),
    ];

    const { winnerTeam, upgrade, doubleDown, partnerRankIndex } = handOutcome(order);
    const teamLevelsAfter = [teamLevelsBefore[0], teamLevelsBefore[1]];
    const aceFailCountsAfter = [aceFailCountsBefore[0], aceFailCountsBefore[1]];

    const wasPlayingAce = teamLevelsBefore[playingTeamBefore] === RANK_ACE;
    const passedAce = wasPlayingAce && winnerTeam === playingTeamBefore && upgrade >= 2;

    if (passedAce) {
        const tributeHint = buildTributeHint(order, seatsOrNames, { gameWinner: winnerTeam });
        return {
            rankings: order,
            finishOrder: order,
            winnerTeam,
            upgrade,
            doubleDown,
            partnerRankIndex,
            playingTeamBefore,
            levelBefore,
            teamLevelsBefore,
            aceFailCountsBefore,
            teamLevelsAfter,
            playingTeamAfter: winnerTeam,
            nextLevel: RANK_ACE,
            aceFailCountsAfter,
            wasPlayingAce: true,
            passedAce: true,
            aceFailed: false,
            aceFailedTeam: null,
            aceFailReason: null,
            aceFailCountReached: aceFailCountsBefore[playingTeamBefore],
            aceResetToTwo: false,
            gameWinner: winnerTeam,
            tributeHint,
        };
    }

    // 未过 A：本把胜方正常升级（以 A 封顶）
    teamLevelsAfter[winnerTeam] = Math.min(RANK_ACE, teamLevelsBefore[winnerTeam] + upgrade);

    let aceFailed = false;
    let aceFailedTeam = null;
    let aceFailReason = null;
    let aceFailCountReached = 0;
    let aceResetToTwo = false;

    if (wasPlayingAce) {
        aceFailed = true;
        aceFailedTeam = playingTeamBefore;
        aceFailReason = winnerTeam === playingTeamBefore ? "partner_last" : "opponent_won";
        const nextFails = aceFailCountsBefore[playingTeamBefore] + 1;
        aceFailCountReached = nextFails;
        if (normalizedRule === FAIL_A_RULES.RESET_TO_2) {
            if (nextFails >= ACE_FAIL_RESET_THRESHOLD) {
                teamLevelsAfter[playingTeamBefore] = RANK_MIN;
                aceFailCountsAfter[playingTeamBefore] = 0;
                aceResetToTwo = true;
            } else {
                aceFailCountsAfter[playingTeamBefore] = nextFails;
            }
        } else {
            // 规则①（keep_a）：与后端契约一致，累计失败次数用于展示，永不触发退回 2
            aceFailCountsAfter[playingTeamBefore] = nextFails;
        }
    }

    const playingTeamAfter = winnerTeam;
    const nextLevel = teamLevelsAfter[playingTeamAfter];
    const tributeHint = buildTributeHint(order, seatsOrNames, { gameWinner: null });

    return {
        rankings: order,
        finishOrder: order,
        winnerTeam,
        upgrade,
        doubleDown,
        partnerRankIndex,
        playingTeamBefore,
        levelBefore,
        teamLevelsBefore,
        aceFailCountsBefore,
        teamLevelsAfter,
        playingTeamAfter,
        nextLevel,
        aceFailCountsAfter,
        wasPlayingAce,
        passedAce: false,
        aceFailed,
        aceFailedTeam,
        aceFailReason,
        aceFailCountReached,
        aceResetToTwo,
        gameWinner: null,
        tributeHint,
    };
}

// 从第 1 把逐把重放整局全部把次（跳过已作废把次），用于历史渲染与改/作废提交前校验
export function replayHands(hands = [], failARule = FAIL_A_RULES.KEEP_A, seatsOrNames = null) {
    const normalizedRule = normalizeAceRule(failARule);
    let state = createInitialRoundState();
    const steps = [];
    let winStep = null;
    let conflict = null;

    for (let i = 0; i < hands.length; i += 1) {
        const raw = hands[i];
        const handNumber = Number(raw?.handNumber ?? raw?.hand_number ?? i + 1);
        const isVoided = Boolean(raw?.voided || raw?.status === "voided");
        const order = raw?.rankings || raw?.finishOrder || raw?.finish_order;

        if (isVoided) {
            steps.push({
                id: raw?.id ?? `idx-${i}`,
                index: i,
                handNumber,
                voided: true,
                status: "voided",
                rankings: Array.isArray(order) ? order.slice() : [],
                finishOrder: Array.isArray(order) ? order.slice() : [],
                raw,
            });
            continue;
        }

        if (state.gameWinner !== null) {
            conflict = {
                code: "HANDS_AFTER_GAME_WIN",
                winHandNumber: winStep.handNumber,
                winHandId: winStep.id,
                extraHandNumber: handNumber,
                extraHandId: raw?.id ?? `idx-${i}`,
                message: `修改后第 ${winStep.handNumber} 把已过 A 结束本局，请先作废其后的把次`,
            };
            steps.push({
                id: raw?.id ?? `idx-${i}`,
                index: i,
                handNumber,
                voided: false,
                status: "active",
                conflictAfterWin: true,
                rankings: Array.isArray(order) ? order.slice() : [],
                finishOrder: Array.isArray(order) ? order.slice() : [],
                raw,
            });
            continue;
        }

        const check = validateFinishOrder(order);
        if (!check.valid) {
            return {
                valid: false,
                error: `第 ${handNumber} 把名次无效：${check.error}`,
                conflict: null,
                steps,
                finalState: state,
            };
        }

        const step = applyOfflineHandResult(state, check.order, normalizedRule, seatsOrNames);
        const enriched = {
            ...step,
            id: raw?.id ?? `idx-${i}`,
            index: i,
            handNumber,
            voided: false,
            status: "active",
            raw,
        };
        steps.push(enriched);

        state = {
            teamLevels: step.teamLevelsAfter.slice(),
            playingTeam: step.playingTeamAfter,
            currentLevel: step.nextLevel,
            aceFailCounts: step.aceFailCountsAfter.slice(),
            gameWinner: step.gameWinner,
            activeHandCount: state.activeHandCount + 1,
            lastTributeHint: step.tributeHint,
        };

        if (step.gameWinner !== null && !winStep) {
            winStep = enriched;
        }
    }

    return {
        valid: !conflict,
        error: conflict ? conflict.message : null,
        conflict,
        steps,
        finalState: state,
    };
}

// 预览“修改某把”或“作废某把”后的重放影响（含改前/改后对比与冲突拦截）
export function previewMutationReplay(hands = [], mutation, failARule = FAIL_A_RULES.KEEP_A, seatsOrNames = null) {
    const before = replayHands(hands, failARule, seatsOrNames);
    const nextHands = hands.map((hand, idx) => {
        const matchesId = mutation?.targetHandId !== undefined
            && mutation?.targetHandId !== null
            && String(hand.id) === String(mutation.targetHandId);
        const matchesNum = mutation?.targetHandNumber !== undefined
            && mutation?.targetHandNumber !== null
            && Number(hand.handNumber ?? hand.hand_number ?? idx + 1) === Number(mutation.targetHandNumber);
        if (!matchesId && !matchesNum) return hand;

        if (mutation.type === "void_hand") {
            return { ...hand, voided: true, status: "voided" };
        }
        if (mutation.type === "edit_hand") {
            const nextOrder = mutation.rankings || mutation.finishOrder;
            return { ...hand, rankings: nextOrder, finishOrder: nextOrder };
        }
        return hand;
    });

    const after = replayHands(nextHands, failARule, seatsOrNames);
    return {
        before,
        after,
        valid: after.valid,
        conflict: after.conflict,
        error: after.error,
    };
}

// 简明文字总结单把结果，供预览卡、提案卡、审计记录复用
export function describeHandStep(step, failARule = FAIL_A_RULES.KEEP_A) {
    if (!step) return "";
    const winnerLabel = teamName(step.winnerTeam);
    const upgradeLabel = step.doubleDown ? "双下升 3 级" : `升 ${step.upgrade} 级`;
    const parts = [`${winnerLabel}胜（${upgradeLabel}）`];
    if (step.passedAce) {
        parts.push(`${winnerLabel}成功过 A，赢下本局`);
    } else if (step.aceResetToTwo) {
        parts.push(`${teamName(step.aceFailedTeam)}打 A 第 ${ACE_FAIL_RESET_THRESHOLD} 次未过，退回打 2`);
    } else if (step.aceFailed) {
        const reasonText = step.aceFailReason === "partner_last" ? "头游但队友末游" : "对方拿头游";
        if (normalizeAceRule(failARule) === FAIL_A_RULES.RESET_TO_2) {
            parts.push(`${teamName(step.aceFailedTeam)}打 A 未过（${reasonText}，失败 ${step.aceFailCountReached}/${ACE_FAIL_RESET_THRESHOLD} 次）`);
        } else {
            parts.push(`${teamName(step.aceFailedTeam)}打 A 未过（${reasonText}，继续打 A）`);
        }
    }
    return parts.join(" · ");
}
