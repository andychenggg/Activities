#!/usr/bin/env node
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const { LATEST_SCHEMA_VERSION, getCurrentVersion } = require('../migrations');

const configuredPath = process.argv[2] || process.env.DB_PATH;
if (!configuredPath) {
    console.error('请指定数据库路径');
    process.exit(1);
}

const dbPath = path.resolve(configuredPath);
if (!fs.existsSync(dbPath)) {
    console.log(`数据库尚不存在，新服务将初始化版本 ${LATEST_SCHEMA_VERSION}`);
    process.exit(0);
}

const db = new Database(dbPath, { readonly: true, fileMustExist: true });
const currentVersion = getCurrentVersion(db);
db.close();

if (currentVersion < LATEST_SCHEMA_VERSION) {
    console.error(`数据库版本 ${currentVersion} 落后于应用要求的 ${LATEST_SCHEMA_VERSION}，请先执行显式迁移。`);
    process.exit(2);
}

console.log(`数据库版本检查通过: ${currentVersion}`);
