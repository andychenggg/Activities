#!/usr/bin/env node
// 斗地主电脑对局基准：固定种子发牌，同一批牌上比较两个电脑版本（或两个难度），用来验证出牌规则改动有没有让电脑变强。
//
// 用法（在 server 目录，或 Node 20 开发容器内）：
//   node scripts/dou-dizhu-bot-bench.js --games 4000 --side farmers --a ./dou-dizhu-bot --a-level hard --b /tmp/old-bot.js --b-level hard
//
// - side：被比较的一方（farmers 两个农民 / landlord 地主）；另一方固定用 --opponent（默认当前代码）的 --opponent-level 难度。
// - a / b：电脑模块路径（相对 server 目录或绝对路径）。旧版本可以这样导出：
//     git show HEAD:server/dou-dizhu-bot.js | sed "s#require('./dou-dizhu-cards')#require('$PWD/dou-dizhu-cards')#" > /tmp/old-bot.js
// - 叫分统一用 --opponent 的普通难度决定，两边拿到的地主和底牌完全一样；成对比较各把结果。
// 输出：被比较一方的胜率、平均每把得分（地主赢 +2×底分×倍数，农民各 ±底分×倍数，按一方合计）、炸弹数、春天数，以及两边结果不同的把数。
const path = require('path');
const engine = require('../dou-dizhu-online');

function parseArgs(argv) {
    const args = { games: 2000, seed: 1, side: 'farmers', a: './dou-dizhu-bot', b: null, aLevel: 'hard', bLevel: null, opponent: './dou-dizhu-bot', opponentLevel: 'normal', variant: 'classic' };
    for (let index = 2; index < argv.length; index += 2) {
        const key = argv[index].replace(/^--/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        args[key] = argv[index + 1];
    }
    args.games = Number(args.games);
    args.seed = Number(args.seed);
    if (!args.b) args.b = args.a;
    if (!args.bLevel) args.bLevel = args.aLevel;
    return args;
}

function loadBot(modulePath) {
    return require(path.isAbsolute(modulePath) ? modulePath : path.join(__dirname, '..', modulePath));
}

// mulberry32：小而稳定的种子随机数
function seededRandomInt(seed) {
    let value = seed >>> 0;
    return (maxExclusive) => {
        value = (value + 0x6D2B79F5) >>> 0;
        let t = value;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        const float = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        return Math.floor(float * maxExclusive);
    };
}

function playOne({ gameSeed, variant, bidder, sideBot, sideLevel, side, opponent, opponentLevel }) {
    const randomInt = seededRandomInt(gameSeed);
    let state = engine.createHandState({ variant, doublingEnabled: false, firstBidder: gameSeed % 3, randomInt });
    let guard = 0;
    let redeals = 0;
    let decideMs = 0;
    let decisions = 0;
    while (state.status !== 'finished') {
        if (state.status === 'redeal') {
            redeals += 1;
            if (redeals > 5) return null;
            state = engine.createHandState({ variant, doublingEnabled: false, firstBidder: (state.firstBidder + 1) % 3, randomInt });
            continue;
        }
        const seat = state.currentSeat;
        const view = engine.buildSeatView(state, seat);
        let decision;
        if (state.status === 'bidding') decision = bidder.decide(view, 'normal');
        else {
            const isLandlord = seat === state.landlordSeat;
            const onSide = side === 'landlord' ? isLandlord : !isLandlord;
            const started = process.hrtime.bigint();
            decision = onSide ? sideBot.decide(view, sideLevel) : opponent.decide(view, opponentLevel);
            if (onSide) {
                decideMs += Number(process.hrtime.bigint() - started) / 1e6;
                decisions += 1;
            }
        }
        engine.applyAction(state, seat, decision, { actor: 'bot', reason: decision.reason || '', randomInt });
        guard += 1;
        if (guard > 600) throw new Error(`第 ${gameSeed} 把没有在 600 步内结束`);
    }
    const multiplier = engine.buildSeatView(state, null).hand.multiplier;
    const base = Math.max(1, state.bidValue) * multiplier;
    const landlordWon = state.winnerCamp === 'landlord';
    const sideWon = side === 'landlord' ? landlordWon : !landlordWon;
    // 一方合计得分：地主一人对两个农民，输赢都是 2 份
    const score = (sideWon ? 1 : -1) * base * 2;
    const bombs = state.bombUnits.reduce((total, value) => total + value, 0);
    return { sideWon, score, bombs, spring: state.springType !== 'none', decideMs, decisions };
}

function run(args) {
    const bidder = loadBot(args.opponent);
    const opponent = loadBot(args.opponent);
    const versions = [
        { name: 'A', bot: loadBot(args.a), level: args.aLevel },
        { name: 'B', bot: loadBot(args.b), level: args.bLevel },
    ];
    const totals = versions.map(() => ({ games: 0, wins: 0, score: 0, bombs: 0, springs: 0, decideMs: 0, decisions: 0, slow: [] }));
    let differ = 0;
    let aOnly = 0;
    let bOnly = 0;
    for (let index = 0; index < args.games; index += 1) {
        const gameSeed = args.seed * 1000003 + index;
        const results = versions.map(version => playOne({
            gameSeed, variant: args.variant, bidder, sideBot: version.bot, sideLevel: version.level, side: args.side, opponent, opponentLevel: args.opponentLevel,
        }));
        if (results.some(result => result === null)) continue;
        results.forEach((result, position) => {
            const total = totals[position];
            total.games += 1;
            total.wins += result.sideWon ? 1 : 0;
            total.score += result.score;
            total.bombs += result.bombs;
            total.springs += result.spring ? 1 : 0;
            total.decideMs += result.decideMs;
            total.decisions += result.decisions;
        });
        if (results[0].sideWon !== results[1].sideWon) {
            differ += 1;
            if (results[0].sideWon) aOnly += 1; else bOnly += 1;
        }
    }
    const report = versions.map((version, position) => {
        const total = totals[position];
        return {
            version: version.name,
            level: version.level,
            games: total.games,
            winRate: +(total.wins / total.games).toFixed(4),
            avgScore: +(total.score / total.games).toFixed(3),
            bombsPerGame: +(total.bombs / total.games).toFixed(3),
            springRate: +(total.springs / total.games).toFixed(4),
            msPerDecision: +(total.decideMs / Math.max(1, total.decisions)).toFixed(2),
        };
    });
    return { side: args.side, opponentLevel: args.opponentLevel, variant: args.variant, report, differ, aOnlyWins: aOnly, bOnlyWins: bOnly };
}

if (require.main === module) {
    const args = parseArgs(process.argv);
    console.log(JSON.stringify(run(args)));
}

module.exports = { run, seededRandomInt };
