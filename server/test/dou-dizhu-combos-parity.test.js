// 前端斗地主牌型预校验（client/src/utils/douDizhuCombos.js）必须与服务端 server/dou-dizhu-cards.js 完全一致。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const serverCards = require('../dou-dizhu-cards');

const RANK = { 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13, A: 14, 2: 15 };
function hand(text) {
    const used = new Map();
    return text.split(/\s+/).filter(Boolean).map(token => {
        if (token === 'SJ') return 52;
        if (token === 'BJ') return 53;
        const rank = RANK[token];
        const suit = used.get(rank) || 0;
        used.set(rank, suit + 1);
        return (rank - 3) * 4 + suit;
    });
}

function seeded(seed) {
    let value = seed;
    return max => { value = (value * 1103515245 + 12345) % 2147483648; return value % max; };
}

const CLIENT_FILE = path.join(__dirname, '../../client/src/utils/douDizhuCombos.js');
const loadClient = () => import(pathToFileURL(CLIENT_FILE).href);
// 发布预检只把 server 目录挂进容器，那里没有前端文件就跳过
const skip = fs.existsSync(CLIENT_FILE) ? false : '只挂载了 server 目录，找不到前端 douDizhuCombos.js';

test('client Dou Dizhu identify / resolvePlay match server on fixed combos and edge cases', { skip }, async () => {
    const client = await loadClient();
    const cases = [
        // 经典常见牌型与非法牌型
        [hand('3'), null, null, null],
        [hand('SJ BJ'), null, null, null],
        [hand('7 7'), null, serverCards.resolvePlay(hand('9 9'), null, null).combo, null],
        [hand('10 10'), null, serverCards.resolvePlay(hand('9 9'), null, null).combo, null],
        [hand('5 5 5 8'), null, null, null],
        [hand('5 5 5 8 8'), null, null, null],
        [hand('3 4 5 6 7'), null, null, null],
        [hand('10 J Q K A 2'), null, null, null],
        [hand('3 3 4 4 5 5'), null, null, null],
        [hand('4 4 4 5 5 5 7 9'), null, null, null],
        [hand('4 4 4 5 5 5 7 7 9 9'), null, null, null],
        [hand('6 6 6 6 3 9'), null, null, null],
        [hand('6 6 6 6 3 3 9 9'), null, null, null],
        [hand('6 6 6 6 SJ BJ'), null, null, null], // 带王炸非法
        [hand('6 6 6 3 3 3 3'), null, null, null],
        [hand('8 8 8 8'), null, serverCards.resolvePlay(hand('3 4 5 6 7'), null, null).combo, null],
        [hand('8 8 8 8'), null, serverCards.resolvePlay(hand('9 9 9 9'), null, null).combo, null],
        // 癞子玩法：软炸 vs 三带一多义选择、全癞子炸、指定 chosenKey、跟牌筛选
        [hand('8 8 8 5'), 5, null, null],
        [hand('8 8 8 5'), 5, null, 'bomb:8:1'],
        [hand('8 8 8 5'), 5, null, 'triple_single:8:1'],
        [hand('8 8 8 5'), 5, serverCards.resolvePlay(hand('7 7 7 3'), 5, null).combo, null],
        [hand('5 5 5 5'), 5, serverCards.resolvePlay(hand('A A A A'), 5, null).combo, null],
        [hand('5 5'), 5, null, null],
        [hand('3 4 5 6 7'), 5, null, null],
        [hand('3 4 6 7 5'), 5, null, null],
        [hand('4 4 4 5 5 5 7 8'), 5, null, null],
    ];
    for (const [cards, wildRank, lead, chosenKey] of cases) {
        assert.deepEqual(
            client.identify(cards, wildRank),
            serverCards.identify(cards, wildRank),
        );
        assert.deepEqual(
            client.resolvePlay(cards, wildRank, lead, chosenKey),
            serverCards.resolvePlay(cards, wildRank, lead, chosenKey),
        );
    }
});

test('client Dou Dizhu resolvePlay matches server on random classic and laizi hands', { skip }, async () => {
    const client = await loadClient();
    const randomInt = seeded(41);
    for (let round = 0; round < 160; round += 1) {
        const variant = round % 2 === 0 ? 'classic' : 'laizi';
        const wildRank = variant === 'laizi' ? serverCards.pickWildRank(randomInt) : null;
        const { hands } = serverCards.deal(variant, randomInt);
        const mine = hands[0];
        const other = hands[1];
        const otherPlays = serverCards.generatePlays(other, wildRank, null);
        const lead = round % 3 === 0 ? null : otherPlays[randomInt(otherPlays.length)].combo;

        // 1) 从自己的合法出法中挑一手，验证合法路径 & choices 一致
        const myPlays = serverCards.generatePlays(mine, wildRank, lead);
        if (myPlays.length) {
            const pick = myPlays[randomInt(myPlays.length)].cards;
            const sRes = serverCards.resolvePlay(pick, wildRank, lead);
            const cRes = client.resolvePlay(pick, wildRank, lead);
            assert.deepEqual(cRes, sRes);
            if (sRes.choices) {
                for (const choice of sRes.choices) {
                    assert.deepEqual(
                        client.resolvePlay(pick, wildRank, lead, choice.key),
                        serverCards.resolvePlay(pick, wildRank, lead, choice.key),
                    );
                }
            }
        }

        // 2) 随机抽子集（大概率非法或压不过），验证错误/合法结果完全一致
        for (let trial = 0; trial < 4; trial += 1) {
            const count = 1 + randomInt(Math.min(10, mine.length));
            const start = randomInt(mine.length - count + 1);
            const sample = mine.slice(start, start + count);
            assert.deepEqual(
                client.resolvePlay(sample, wildRank, lead),
                serverCards.resolvePlay(sample, wildRank, lead),
            );
        }
    }
});
