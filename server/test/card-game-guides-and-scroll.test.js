const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const CLIENT_SRC = path.join(__dirname, '../../client/src');
const CLIENT_PUBLIC = path.join(__dirname, '../../client/public');
// 发布预检只把 server 目录挂进容器，没有挂载 client 目录时跳过
const skip = fs.existsSync(CLIENT_SRC) ? false : '只挂载了 server 目录，找不到前端源码';

const EXPECTED_TABS = [
    ['rules', '游戏规则'],
    ['offline', '线下记分'],
    ['online', '线上对局'],
    ['faq', '常见问题'],
];

const CARD_GUIDES = [
    {
        name: '锄大D',
        file: 'components/bigTwo/BigTwoGuide.jsx',
        imageDir: 'guide/big-two',
    },
    {
        name: '斗地主',
        file: 'components/douDizhu/DouDizhuGuide.jsx',
        imageDir: 'guide/dou-dizhu',
    },
    {
        name: '德州扑克',
        file: 'components/texasHoldem/TexasHoldemGuide.jsx',
        imageDir: 'guide/texas-holdem',
    },
    {
        name: '掼蛋',
        file: 'components/guandan/GuandanGuide.jsx',
        imageDir: 'guide/guandan',
    },
];

test('掼蛋列表页与详情页在 AuthenticatedLayout 下具备独立滚动容器且不使用裸 100vh', { skip }, () => {
    for (const rel of ['pages/GuandanHome.jsx', 'pages/GuandanGame.jsx']) {
        const source = fs.readFileSync(path.join(CLIENT_SRC, rel), 'utf8');
        assert.match(source, /overflowY:\s*["']auto["']/, `${rel} 必须声明 overflowY: "auto" 以支持在 AuthenticatedLayout 内滚动`);
        assert.doesNotMatch(source, /100vh/, `${rel} 不得直接使用裸 100vh`);
    }
});

test('四个牌桌游戏指南均严格按顺序包含「游戏规则」「线下记分」「线上对局」「常见问题」四类且图片均存在', { skip }, () => {
    for (const item of CARD_GUIDES) {
        const source = fs.readFileSync(path.join(CLIENT_SRC, item.file), 'utf8');
        const tabsBlockMatch = source.match(/const\s+MODE_TABS\s*=\s*\[([\s\S]*?)\];/);
        assert.ok(tabsBlockMatch, `${item.name} (${item.file}) 必须定义 MODE_TABS`);

        const entries = [...tabsBlockMatch[1].matchAll(/value:\s*["']([^"']+)["']\s*,\s*label:\s*["']([^"']+)["']/g)]
            .map((m) => [m[1], m[2]]);
        assert.deepEqual(
            entries,
            EXPECTED_TABS,
            `${item.name} (${item.file}) 的 MODE_TABS 必须严格为四分类且顺序一致`
        );

        // 核对指南中引用的所有截图文件均真实存在
        const imageNames = new Set();
        for (const m of source.matchAll(/\bimage:\s*["']([^"']+)["']/g)) {
            imageNames.add(m[1]);
        }
        for (const m of source.matchAll(/\[\s*["']([a-z0-9-]+)["']\s*,\s*["'][^"']+["']\s*\]/g)) {
            if (fs.existsSync(path.join(CLIENT_PUBLIC, item.imageDir, `${m[1]}.jpg`)) || m[1].startsWith('step-') || m[1].startsWith('online-')) {
                imageNames.add(m[1]);
            }
        }
        for (const m of source.matchAll(/<Shot\s+name=["']([^"']+)["']/g)) {
            imageNames.add(m[1]);
        }

        assert.ok(imageNames.size > 0, `${item.name} (${item.file}) 应包含真实指南截图引用`);
        for (const imgName of imageNames) {
            const fullPath = path.join(CLIENT_PUBLIC, item.imageDir, `${imgName}.jpg`);
            assert.ok(fs.existsSync(fullPath), `${item.name} 指南截图缺失: ${item.imageDir}/${imgName}.jpg`);
        }
    }

    const guandanSource = fs.readFileSync(path.join(CLIENT_SRC, 'components/guandan/GuandanGuide.jsx'), 'utf8');
    assert.doesNotMatch(guandanSource, /暂无线下记分/, '掼蛋线下记分已上线，指南不应再显示「暂无」占位');
    for (const name of ['offline-create', 'offline-lobby', 'offline-record', 'offline-proposal', 'offline-history', 'offline-summary']) {
        assert.ok(guandanSource.includes(name), `掼蛋指南「线下记分」应引用截图 ${name}`);
        assert.ok(fs.existsSync(path.join(CLIENT_PUBLIC, 'guide/guandan', `${name}.jpg`)), `掼蛋指南截图缺失: ${name}.jpg`);
    }
});
