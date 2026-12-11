#!/usr/bin/env node
const Database = require('better-sqlite3');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    LATEST_SCHEMA_VERSION,
    getCurrentVersion,
    getTableCounts,
    initializeFreshDatabase,
    runPendingMigrations,
    tableExists,
} = require('../migrations');

function parseArgs(argv) {
    const args = { status: false, dryRun: false, noBackup: false, checkpoint: false };
    for (let index = 0; index < argv.length; index += 1) {
        const value = argv[index];
        if (value === '--db') args.dbPath = argv[++index];
        else if (value === '--status') args.status = true;
        else if (value === '--dry-run') args.dryRun = true;
        else if (value === '--no-backup') args.noBackup = true;
        else if (value === '--checkpoint') args.checkpoint = true;
        else throw new Error(`未知参数: ${value}`);
    }
    return args;
}

function openDatabase(dbPath) {
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    return db;
}

function hasWalFiles(dbPath) {
    return fs.existsSync(`${dbPath}-wal`) || fs.existsSync(`${dbPath}-shm`);
}

function walHasPendingFrames(dbPath) {
    try {
        return fs.statSync(`${dbPath}-wal`).size > 0;
    } catch {
        return false;
    }
}

function removeDatabaseFiles(dbPath) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) fs.rmSync(`${dbPath}${suffix}`, { force: true });
}

// 快照必须是单个自包含的 .db 文件：合并并删除快照旁边的 -wal/-shm
function mergeSnapshotWal(targetPath) {
    const copy = new Database(targetPath);
    try {
        copy.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
        copy.close();
    }
    if (walHasPendingFrames(targetPath)) throw new Error(`快照 -wal 未能合并: ${targetPath}`);
    fs.rmSync(`${targetPath}-wal`, { force: true });
    fs.rmSync(`${targetPath}-shm`, { force: true });
}

// 得到来源库的一致性快照（单个 .db 文件）。WAL 模式下最新数据可能还在 -wal 里，
// 只复制 .db 会丢数据，所以：
// - 没有 -wal/-shm：库已正常关闭（或是旧的 rollback journal 模式），直接复制；
// - 有存活连接：只读连接 + SQLite backup API；
// - 只读连接打不开（例如 :ro 挂载且写入方已被强杀）：复制 .db 和 -wal，在副本上恢复后合并。
async function snapshotDatabase(sourcePath, targetPath) {
    removeDatabaseFiles(targetPath);
    if (!hasWalFiles(sourcePath)) {
        fs.copyFileSync(sourcePath, targetPath);
        return 'copy';
    }
    try {
        const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
        try {
            await source.backup(targetPath);
        } finally {
            source.close();
        }
        mergeSnapshotWal(targetPath);
        return 'backup';
    } catch {
        removeDatabaseFiles(targetPath);
        fs.copyFileSync(sourcePath, targetPath);
        if (fs.existsSync(`${sourcePath}-wal`)) fs.copyFileSync(`${sourcePath}-wal`, `${targetPath}-wal`);
        mergeSnapshotWal(targetPath);
        return 'copy-with-wal';
    }
}

// 把 -wal 合并回 .db。发布脚本在后端停止后、复制备份前调用，保证 .db 本身就是完整数据。
function checkpointDatabase(dbPath) {
    const db = new Database(dbPath, { fileMustExist: true });
    let result;
    try {
        [result] = db.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
        db.close();
    }
    if (result.busy) throw new Error('checkpoint 被占用：仍有连接在使用数据库');
    if (walHasPendingFrames(dbPath)) throw new Error('checkpoint 后 -wal 仍有未合并数据');
    return { busy: result.busy, log: result.log, checkpointed: result.checkpointed };
}

async function withSnapshot(sourcePath, callback) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-snapshot-'));
    try {
        const snapshotPath = path.join(tempDir, path.basename(sourcePath));
        const method = await snapshotDatabase(sourcePath, snapshotPath);
        return await callback(snapshotPath, method);
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

function migrate(dbPath) {
    const db = openDatabase(dbPath);
    const beforeCounts = getTableCounts(db);
    const beforeTables = Object.fromEntries(Object.keys(beforeCounts).map(table => [table, tableExists(db, table)]));
    const beforeVersion = getCurrentVersion(db);

    if (!tableExists(db, 'users')) {
        db.transaction(() => initializeFreshDatabase(db))();
    } else {
        runPendingMigrations(db);
    }

    const afterVersion = getCurrentVersion(db);
    const afterCounts = getTableCounts(db);
    const integrity = db.pragma('integrity_check', { simple: true });
    const foreignKeyIssues = db.pragma('foreign_key_check');
    db.close();

    if (integrity !== 'ok') throw new Error(`integrity_check 失败: ${integrity}`);
    if (foreignKeyIssues.length > 0) throw new Error(`foreign_key_check 发现 ${foreignKeyIssues.length} 个问题`);

    for (const [table, count] of Object.entries(beforeCounts).filter(([table]) => beforeTables[table])) {
        if (afterCounts[table] !== count) {
            throw new Error(`迁移前后 ${table} 行数不一致: ${count} -> ${afterCounts[table]}`);
        }
    }

    return { beforeVersion, afterVersion, beforeCounts, afterCounts };
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const configuredPath = args.dbPath || process.env.DB_PATH;
    if (!configuredPath) throw new Error('请通过 --db 或 DB_PATH 指定数据库路径');

    const sourcePath = path.resolve(configuredPath);
    if (args.checkpoint) {
        if (!fs.existsSync(sourcePath)) throw new Error(`数据库不存在: ${sourcePath}`);
        const result = checkpointDatabase(sourcePath);
        console.log(JSON.stringify({ mode: 'checkpoint', dbPath: sourcePath, ...result }, null, 2));
        return;
    }

    if (args.status) {
        if (!fs.existsSync(sourcePath)) {
            console.log(`数据库不存在，将初始化为版本 ${LATEST_SCHEMA_VERSION}: ${sourcePath}`);
            return;
        }
        // 在快照上检查：来源目录可能是 :ro 挂载，WAL 库在没有 -shm 时无法只读打开
        const status = await withSnapshot(sourcePath, (snapshotPath) => {
            const db = new Database(snapshotPath, { fileMustExist: true });
            try {
                db.pragma('foreign_keys = ON');
                return {
                    currentVersion: getCurrentVersion(db),
                    latestVersion: LATEST_SCHEMA_VERSION,
                    counts: getTableCounts(db),
                    integrityCheck: db.pragma('integrity_check', { simple: true }),
                    foreignKeyIssueCount: db.pragma('foreign_key_check').length,
                };
            } finally {
                db.close();
            }
        });
        console.log(JSON.stringify({ dbPath: sourcePath, ...status }, null, 2));
        return;
    }

    if (args.dryRun) {
        if (!fs.existsSync(sourcePath)) throw new Error(`数据库不存在: ${sourcePath}`);
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-migration-'));
        const candidatePath = path.join(tempDir, path.basename(sourcePath));
        const snapshotMethod = await snapshotDatabase(sourcePath, candidatePath);
        const result = migrate(candidatePath);
        console.log(JSON.stringify({ mode: 'dry-run', sourcePath, candidatePath, snapshotMethod, ...result }, null, 2));
        return;
    }

    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    if (fs.existsSync(sourcePath) && !args.noBackup) {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..+/, '');
        const backupPath = `${sourcePath}.bak.${stamp}`;
        await snapshotDatabase(sourcePath, backupPath);
        console.log(`已创建备份: ${backupPath}`);
    }

    const result = migrate(sourcePath);
    console.log(JSON.stringify({ mode: 'apply', dbPath: sourcePath, ...result }, null, 2));
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`数据库迁移失败: ${error.message}`);
        process.exit(1);
    });
}

module.exports = { checkpointDatabase, snapshotDatabase };
