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
    const args = { status: false, dryRun: false, noBackup: false };
    for (let index = 0; index < argv.length; index += 1) {
        const value = argv[index];
        if (value === '--db') args.dbPath = argv[++index];
        else if (value === '--status') args.status = true;
        else if (value === '--dry-run') args.dryRun = true;
        else if (value === '--no-backup') args.noBackup = true;
        else throw new Error(`未知参数: ${value}`);
    }
    return args;
}

function openDatabase(dbPath) {
    const db = new Database(dbPath);
    db.pragma('foreign_keys = ON');
    return db;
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

function main() {
    const args = parseArgs(process.argv.slice(2));
    const configuredPath = args.dbPath || process.env.DB_PATH;
    if (!configuredPath) throw new Error('请通过 --db 或 DB_PATH 指定数据库路径');

    const sourcePath = path.resolve(configuredPath);
    if (args.status) {
        if (!fs.existsSync(sourcePath)) {
            console.log(`数据库不存在，将初始化为版本 ${LATEST_SCHEMA_VERSION}: ${sourcePath}`);
            return;
        }
        const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
        db.pragma('foreign_keys = ON');
        const integrityCheck = db.pragma('integrity_check', { simple: true });
        const foreignKeyIssueCount = db.pragma('foreign_key_check').length;
        console.log(JSON.stringify({
            dbPath: sourcePath,
            currentVersion: getCurrentVersion(db),
            latestVersion: LATEST_SCHEMA_VERSION,
            counts: getTableCounts(db),
            integrityCheck,
            foreignKeyIssueCount,
        }, null, 2));
        db.close();
        return;
    }

    if (args.dryRun) {
        if (!fs.existsSync(sourcePath)) throw new Error(`数据库不存在: ${sourcePath}`);
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scorehub-migration-'));
        const candidatePath = path.join(tempDir, path.basename(sourcePath));
        fs.copyFileSync(sourcePath, candidatePath);
        const result = migrate(candidatePath);
        console.log(JSON.stringify({ mode: 'dry-run', sourcePath, candidatePath, ...result }, null, 2));
        return;
    }

    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    if (fs.existsSync(sourcePath) && !args.noBackup) {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').replace(/\..+/, '');
        const backupPath = `${sourcePath}.bak.${stamp}`;
        fs.copyFileSync(sourcePath, backupPath);
        console.log(`已创建备份: ${backupPath}`);
    }

    const result = migrate(sourcePath);
    console.log(JSON.stringify({ mode: 'apply', dbPath: sourcePath, ...result }, null, 2));
}

try {
    main();
} catch (error) {
    console.error(`数据库迁移失败: ${error.message}`);
    process.exit(1);
}
