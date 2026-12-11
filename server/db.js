const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const {
    LATEST_SCHEMA_VERSION,
    getCurrentVersion,
    initializeFreshDatabase,
    tableExists,
} = require('./migrations');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'db', 'database.sqlite');
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
// WAL：读请求不再被写事务阻塞（线上对局 1 秒一次轮询，且轮询本身可能推进状态写库）。
// WAL 模式下数据可能还在 `-wal` 文件里：备份或复制必须用 backup API 或先 checkpoint，
// 不能只复制 .db 文件（见 server/scripts/migrate-db.js 的 snapshotDatabase/--checkpoint）。
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
// WAL 下 NORMAL 不会在进程崩溃时丢数据，只在断电时可能丢最后几笔已提交事务。
db.pragma('synchronous = NORMAL');

if (!tableExists(db, 'users')) {
    db.transaction(() => initializeFreshDatabase(db))();
} else {
    const currentVersion = getCurrentVersion(db);
    if (currentVersion < LATEST_SCHEMA_VERSION) {
        db.close();
        throw new Error(
            `数据库版本 ${currentVersion} 落后于应用要求的 ${LATEST_SCHEMA_VERSION}。` +
            `请先执行 node server/scripts/migrate-db.js --db ${dbPath}`
        );
    }
}

function ensureUser({ username, password, role }) {
    const existing = db.prepare(`SELECT id FROM users WHERE username = ?`).get(username);
    if (existing) return;

    const hashed = bcrypt.hashSync(password, 10);
    db.prepare(`
        INSERT INTO users (username, password, role, nickname, created_at, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(username, hashed, role, username);
    console.log(`Initialized default user ${username} (${role})`);
}

const seedPath = process.env.USERS_SEED_PATH || path.join(__dirname, 'users.seed.json');
if (fs.existsSync(seedPath)) {
    try {
        const seedData = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
        if (Array.isArray(seedData)) {
            seedData.forEach(item => {
                if (!item || !item.username || !item.password) return;
                ensureUser({
                    username: item.username,
                    password: item.password,
                    role: item.role || 'user',
                });
            });
        } else {
            console.warn(`用户种子文件不是数组: ${seedPath}`);
        }
    } catch (error) {
        console.error(`读取用户种子文件失败: ${seedPath}`, error);
    }
} else {
    console.log(`未找到用户种子文件，跳过初始化: ${seedPath}`);
}

module.exports = db;
