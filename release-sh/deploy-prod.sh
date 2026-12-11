#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVER_DIR="$REPO_ROOT/server"
CLIENT_DIR="$REPO_ROOT/client"
COMPOSE_FILE="$REPO_ROOT/docker-compose.yml"
PROD_DB="${SCOREHUB_PROD_DB:-$SERVER_DIR/db-data/accounting.db}"
WEB_ROOT="${SCOREHUB_WEB_ROOT:-/var/www/activities}"
FRONTEND_RELEASES="$WEB_ROOT/releases"
FRONTEND_CURRENT="$WEB_ROOT/current"
MAINTENANCE_FLAG="$WEB_ROOT/maintenance.flag"
# 站点文件沿用已启用的 flowbyte.online 路径（sites-enabled 软链指向它），内容为新模板：
# 主站 www.flowbyte.page，旧域名 flowbyte.online 全部 301 跳转。
NGINX_SITE="${SCOREHUB_NGINX_SITE:-/etc/nginx/sites-available/flowbyte.online}"
NGINX_TEMPLATE="$SCRIPT_DIR/nginx/flowbyte.page.conf"
STATE_ROOT="${SCOREHUB_STATE_ROOT:-/var/lib/scorehub-deploy}"
MANIFEST_DIR="$STATE_ROOT/releases"
BACKUP_ROOT="${SCOREHUB_BACKUP_ROOT:-/var/backups/scorehub}"
LOG_ROOT="${SCOREHUB_LOG_ROOT:-/var/log/scorehub-deploy}"
LOCK_FILE="$STATE_ROOT/deploy.lock"
BACKEND_URL="${SCOREHUB_BACKEND_URL:-http://127.0.0.1:3001}"
PUBLIC_HOST="${SCOREHUB_PUBLIC_HOST:-www.flowbyte.page}"
PUBLIC_URL="${SCOREHUB_PUBLIC_URL:-https://$PUBLIC_HOST}"
HEALTH_ATTEMPTS="${SCOREHUB_HEALTH_ATTEMPTS:-30}"
HEALTH_INTERVAL="${SCOREHUB_HEALTH_INTERVAL:-2}"
MODE="${1:-all}"

case "$MODE" in
    all|frontend|backend|check|status|rollback) ;;
    *)
        echo "用法: $0 [all|frontend|backend|check|status|rollback]" >&2
        exit 2
        ;;
esac

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-activities}"

RELEASE_ID=""
MANIFEST_FILE=""
PREVIOUS_BACKEND_IMAGE_ID=""
PREVIOUS_BACKEND_TAG=""
PREVIOUS_FRONTEND_TARGET=""
NEW_FRONTEND_TARGET=""
DB_BACKUP=""
DB_MIGRATION_STARTED=0
BACKEND_STOPPED=0
BACKEND_CHANGED=0
FRONTEND_CHANGED=0
MAINTENANCE_ACTIVE=0
DEPLOYMENT_ACTIVE=0

log() {
    printf '==> %s\n' "$*"
}

fail() {
    printf '错误: %s\n' "$*" >&2
    return 1
}

require_command() {
    command -v "$1" >/dev/null 2>&1 || fail "缺少命令: $1"
}

require_root() {
    [[ "$EUID" -eq 0 ]] || fail "生产发布必须使用 root 执行"
}

require_clean_worktree() {
    [[ -z "$(git -C "$REPO_ROOT" status --porcelain)" ]] || fail "Git 工作区不干净，请先提交或清理改动"
}

node_server() {
    docker run --rm \
        -v "$SERVER_DIR:/app" \
        -w /app \
        node:20 "$@"
}

node_client() {
    docker run --rm \
        -v "$REPO_ROOT:/workspace" \
        -w /workspace/client \
        node:20 "$@"
}

compose() {
    docker compose -f "$COMPOSE_FILE" "$@"
}

backend_container_id() {
    compose ps -q server 2>/dev/null || true
}

database_status() {
    local db_path="${1:-$PROD_DB}"
    local db_dir db_name
    db_dir="$(dirname "$db_path")"
    db_name="$(basename "$db_path")"
    docker run --rm \
        -v "$SERVER_DIR:/app:ro" \
        -v "$db_dir:/database:ro" \
        -w /app \
        node:20 \
        node scripts/migrate-db.js --db "/database/$db_name" --status
}

json_field() {
    local field="$1"
    node -e "let s=''; process.stdin.on('data', d => s += d); process.stdin.on('end', () => { const value = JSON.parse(s)[process.argv[1]]; process.stdout.write(String(value ?? '')); });" "$field"
}

write_manifest_value() {
    local key="$1"
    local value="$2"
    printf '%s=%q\n' "$key" "$value" >> "$MANIFEST_FILE"
}

set_manifest_status() {
    local value="$1"
    printf 'STATUS=%q\n' "$value" >> "$MANIFEST_FILE"
}

initialize_release() {
    local commit
    commit="$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD)"
    RELEASE_ID="$(date -u +%Y%m%d%H%M%S)-$commit"
    mkdir -p "$MANIFEST_DIR" "$BACKUP_ROOT" "$LOG_ROOT"
    MANIFEST_FILE="$MANIFEST_DIR/$RELEASE_ID.env"
    : > "$MANIFEST_FILE"
    write_manifest_value RELEASE_ID "$RELEASE_ID"
    write_manifest_value GIT_COMMIT "$(git -C "$REPO_ROOT" rev-parse HEAD)"
    write_manifest_value MODE "$MODE"
    write_manifest_value STARTED_AT "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"

    exec > >(tee -a "$LOG_ROOT/$RELEASE_ID.log") 2>&1
    log "Release: $RELEASE_ID"
}

acquire_lock() {
    mkdir -p "$STATE_ROOT"
    exec 9>"$LOCK_FILE"
    flock -n 9 || fail "已有另一个生产发布正在运行"
}

preflight_commands() {
    local command
    for command in git docker curl sha256sum flock nginx node systemctl; do
        require_command "$command"
    done
    docker compose version >/dev/null
    docker info >/dev/null
}

check_disk_space() {
    local minimum_kb=$((5 * 1024 * 1024))
    local label path existing available_kb available_human
    while read -r label path; do
        existing="$path"
        while [[ ! -e "$existing" && "$existing" != / ]]; do
            existing="$(dirname "$existing")"
        done
        available_kb="$(df -Pk "$existing" | awk 'NR == 2 { print $4 }')"
        available_human="$(df -hP "$existing" | awk 'NR == 2 { print $4 }')"
        (( available_kb >= minimum_kb )) \
            || fail "$label 所在文件系统可用空间不足 5GB: $available_human"
        log "$label 磁盘空间检查通过: $available_human available"
    done <<EOF
仓库 $REPO_ROOT
生产数据库 $(dirname "$PROD_DB")
前端发布 $WEB_ROOT
数据库备份 $BACKUP_ROOT
发布状态 $STATE_ROOT
发布日志 $LOG_ROOT
EOF
}

check_nginx_template() {
    local test_config
    test_config="$(mktemp)"
    printf 'events {}\nhttp {\n    include %s;\n}\n' "$NGINX_TEMPLATE" > "$test_config"
    if ! nginx -t -c "$test_config"; then
        rm -f "$test_config"
        fail "仓库中的 Nginx 生产配置校验失败"
    fi
    rm -f "$test_config"
}

test_backend() {
    log "安装后端依赖并运行测试"
    node_server npm ci --no-fund --no-audit
    node_server npm test
}

build_frontend() {
    log "安装前端依赖并运行 lint/build"
    node_client npm ci --no-fund --no-audit
    node_client npm run lint
    node_client npm run build
}

inspect_database() {
    [[ -f "$PROD_DB" ]] || fail "生产数据库不存在: $PROD_DB"
    local status current latest integrity foreign_key_issues
    status="$(database_status)"
    current="$(printf '%s' "$status" | json_field currentVersion)"
    latest="$(printf '%s' "$status" | json_field latestVersion)"
    integrity="$(printf '%s' "$status" | json_field integrityCheck)"
    foreign_key_issues="$(printf '%s' "$status" | json_field foreignKeyIssueCount)"
    printf '%s\n' "$status"
    [[ "$integrity" == "ok" ]] || fail "生产数据库 integrity_check 失败: $integrity"
    [[ "$foreign_key_issues" == "0" ]] || fail "生产数据库存在 $foreign_key_issues 个外键问题"
    log "生产数据库 schema: $current -> $latest"

    DB_CURRENT_VERSION="$current"
    DB_LATEST_VERSION="$latest"
    (( DB_CURRENT_VERSION <= DB_LATEST_VERSION )) \
        || fail "生产数据库版本 $DB_CURRENT_VERSION 高于当前代码版本 $DB_LATEST_VERSION，拒绝发布"
}

dry_run_pending_migrations() {
    if (( DB_CURRENT_VERSION >= DB_LATEST_VERSION )); then
        log "数据库已是最新版本，无需 migration"
        return
    fi

    log "在临时副本演练 migration: $DB_CURRENT_VERSION -> $DB_LATEST_VERSION"
    "$SERVER_DIR/scripts/validate-production-copy.sh" "$PROD_DB"
}

confirm_pending_migration() {
    if (( DB_CURRENT_VERSION >= DB_LATEST_VERSION )); then
        return
    fi
    [[ -t 0 ]] || fail "存在待执行 migration，非交互环境拒绝继续"

    local expected answer
    expected="MIGRATE PROD $DB_LATEST_VERSION"
    printf '即将迁移生产数据库，请输入 %s 继续: ' "$expected"
    read -r answer
    [[ "$answer" == "$expected" ]] || fail "确认文本不匹配，已取消"
}

build_backend_image() {
    log "构建后端镜像 activities-server:$RELEASE_ID"
    SCOREHUB_IMAGE_TAG="$RELEASE_ID" compose build server
}

stage_frontend_release() {
    NEW_FRONTEND_TARGET="$FRONTEND_RELEASES/$RELEASE_ID/dist"
    log "暂存前端 release: $NEW_FRONTEND_TARGET"
    install -d -m 0755 "$NEW_FRONTEND_TARGET"
    cp -a "$CLIENT_DIR/dist/." "$NEW_FRONTEND_TARGET/"
    find "$NEW_FRONTEND_TARGET" -type d -exec chmod 0755 {} +
    find "$NEW_FRONTEND_TARGET" -type f -exec chmod 0644 {} +
    write_manifest_value NEW_FRONTEND_TARGET "$NEW_FRONTEND_TARGET"
}

ensure_nginx_release_layout() {
    local initialize_current=0
    install -d -m 0755 "$WEB_ROOT" "$FRONTEND_RELEASES"
    chmod 0755 "$WEB_ROOT" "$FRONTEND_RELEASES"
    find "$FRONTEND_RELEASES" -mindepth 1 -maxdepth 1 -type d -exec chmod 0755 {} +

    if [[ -e "$FRONTEND_CURRENT" && ! -L "$FRONTEND_CURRENT" ]]; then
        fail "前端 current 已存在但不是符号链接: $FRONTEND_CURRENT"
    fi
    if [[ -L "$FRONTEND_CURRENT" && ! -e "$FRONTEND_CURRENT" ]]; then
        fail "前端 current 是失效符号链接: $FRONTEND_CURRENT"
    fi
    if [[ ! -L "$FRONTEND_CURRENT" ]]; then
        [[ -d "$WEB_ROOT/dist" ]] || fail "首次初始化需要现有前端目录: $WEB_ROOT/dist"
        initialize_current=1
    fi

    if cmp -s "$NGINX_TEMPLATE" "$NGINX_SITE"; then
        if (( initialize_current == 1 )); then
            ln -s "$WEB_ROOT/dist" "$FRONTEND_CURRENT"
        fi
        if ! nginx -t; then
            (( initialize_current == 0 )) || rm -f "$FRONTEND_CURRENT"
            fail "Nginx 当前配置校验失败"
        fi
        return
    fi

    [[ -f "$NGINX_SITE" ]] || fail "Nginx 站点配置不存在: $NGINX_SITE"
    local nginx_backup="$BACKUP_ROOT/$RELEASE_ID/nginx-site.conf"
    mkdir -p "$(dirname "$nginx_backup")"
    cp -a "$NGINX_SITE" "$nginx_backup"
    if (( initialize_current == 1 )); then
        ln -s "$WEB_ROOT/dist" "$FRONTEND_CURRENT"
    fi
    install -m 0644 "$NGINX_TEMPLATE" "$NGINX_SITE"
    if ! nginx -t; then
        cp -a "$nginx_backup" "$NGINX_SITE"
        (( initialize_current == 0 )) || rm -f "$FRONTEND_CURRENT"
        nginx -t || true
        fail "Nginx 新配置校验失败，已恢复原配置"
    fi
    if ! systemctl reload nginx; then
        cp -a "$nginx_backup" "$NGINX_SITE"
        (( initialize_current == 0 )) || rm -f "$FRONTEND_CURRENT"
        if nginx -t; then
            systemctl reload nginx || true
        fi
        fail "Nginx reload 失败，已恢复发布前配置"
    fi
    write_manifest_value NGINX_BACKUP "$nginx_backup"
    log "Nginx 已切换到 release 目录布局"
}

activate_maintenance() {
    touch "$MAINTENANCE_FLAG"
    MAINTENANCE_ACTIVE=1
    local code
    code="$(curl --silent --output /dev/null --write-out '%{http_code}' \
        --resolve "$PUBLIC_HOST:443:127.0.0.1" \
        "$PUBLIC_URL/api/" || true)"
    [[ "$code" == "503" ]] || fail "维护状态校验失败，HTTP=$code"
    log "API 已进入维护状态"
}

deactivate_maintenance() {
    if rm -f "$MAINTENANCE_FLAG"; then
        MAINTENANCE_ACTIVE=0
        return 0
    fi
    return 1
}

capture_previous_release() {
    if [[ "$MODE" == "frontend" || "$MODE" == "all" || "$MODE" == "rollback" ]]; then
        PREVIOUS_FRONTEND_TARGET="$(readlink -f "$FRONTEND_CURRENT")"
    fi

    if [[ "$MODE" == "backend" || "$MODE" == "all" || "$MODE" == "rollback" ]]; then
        local container_id
        container_id="$(compose ps -q server)"
        if [[ -n "$container_id" ]]; then
            PREVIOUS_BACKEND_IMAGE_ID="$(docker inspect "$container_id" --format '{{.Image}}')"
        fi
    fi

    if [[ -n "$PREVIOUS_BACKEND_IMAGE_ID" ]]; then
        PREVIOUS_BACKEND_TAG="activities-server:rollback-$RELEASE_ID"
        docker tag "$PREVIOUS_BACKEND_IMAGE_ID" "$PREVIOUS_BACKEND_TAG"
    fi

    write_manifest_value PREVIOUS_FRONTEND_TARGET "$PREVIOUS_FRONTEND_TARGET"
    write_manifest_value PREVIOUS_BACKEND_TAG "$PREVIOUS_BACKEND_TAG"
}

# 数据库是 WAL 模式：后端停止后 -wal 里可能还有未合并的数据（旧镜像被 SIGKILL 时尤其如此）。
# 复制 .db 之前必须先 checkpoint，并确认 -wal 已不存在或为空，否则备份会缺数据。
checkpoint_database() {
    local db_dir db_name
    db_dir="$(dirname "$PROD_DB")"
    db_name="$(basename "$PROD_DB")"
    docker run --rm \
        -v "$SERVER_DIR:/app:ro" \
        -v "$db_dir:/database" \
        -w /app \
        node:20 \
        node scripts/migrate-db.js --db "/database/$db_name" --checkpoint
}

ensure_database_files_merged() {
    if [[ -s "$PROD_DB-wal" ]]; then
        fail "数据库 -wal 仍有未合并数据，拒绝复制备份: $PROD_DB-wal"
    fi
}

# 回滚恢复前把失败库的 -wal/-shm 移走：留在原地会被重放到恢复后的备份上
move_database_wal_files() {
    local suffix="$1"
    local file
    for file in "$PROD_DB-wal" "$PROD_DB-shm"; do
        [[ -e "$file" ]] || continue
        mv -f "$file" "$file.$suffix" || return 1
    done
}

backup_database() {
    local backup_dir="$BACKUP_ROOT/$RELEASE_ID"
    local backup_status backup_version integrity foreign_key_issues
    mkdir -p "$backup_dir"
    DB_BACKUP="$backup_dir/accounting.db"
    checkpoint_database > "$backup_dir/checkpoint.json" \
        || { cat "$backup_dir/checkpoint.json"; fail "数据库 checkpoint 失败"; }
    ensure_database_files_merged
    cp -p "$PROD_DB" "$DB_BACKUP"
    sha256sum "$PROD_DB" "$DB_BACKUP" > "$backup_dir/accounting.db.sha256"
    [[ "$(sha256sum "$PROD_DB" | awk '{print $1}')" == "$(sha256sum "$DB_BACKUP" | awk '{print $1}')" ]] \
        || fail "数据库备份 SHA-256 校验失败"
    backup_status="$(database_status "$DB_BACKUP")"
    printf '%s\n' "$backup_status" > "$backup_dir/database-before.json"
    backup_version="$(printf '%s' "$backup_status" | json_field currentVersion)"
    integrity="$(printf '%s' "$backup_status" | json_field integrityCheck)"
    foreign_key_issues="$(printf '%s' "$backup_status" | json_field foreignKeyIssueCount)"
    [[ "$backup_version" == "$DB_CURRENT_VERSION" ]] \
        || fail "数据库备份版本与发布预检不一致: $backup_version != $DB_CURRENT_VERSION"
    [[ "$integrity" == "ok" ]] || fail "数据库备份 integrity_check 失败: $integrity"
    [[ "$foreign_key_issues" == "0" ]] \
        || fail "数据库备份存在 $foreign_key_issues 个外键问题"
    write_manifest_value DB_BACKUP "$DB_BACKUP"
    write_manifest_value DB_VERSION_BEFORE "$DB_CURRENT_VERSION"
    log "数据库备份完成: $DB_BACKUP"
}

apply_pending_migrations() {
    if (( DB_CURRENT_VERSION >= DB_LATEST_VERSION )); then
        return
    fi

    DB_MIGRATION_STARTED=1
    log "执行生产 migration: $DB_CURRENT_VERSION -> $DB_LATEST_VERSION"
    local migration_result="$BACKUP_ROOT/$RELEASE_ID/migration-apply.json"
    local db_dir db_name
    db_dir="$(dirname "$PROD_DB")"
    db_name="$(basename "$PROD_DB")"
    if ! docker run --rm \
        -v "$SERVER_DIR:/app:ro" \
        -v "$db_dir:/database" \
        -w /app \
        node:20 \
        node scripts/migrate-db.js \
        --db "/database/$db_name" \
        --no-backup > "$migration_result"; then
        cat "$migration_result"
        return 1
    fi
    cat "$migration_result"

    local after_status after_version
    after_status="$(database_status "$PROD_DB")"
    after_version="$(printf '%s' "$after_status" | json_field currentVersion)"
    [[ "$after_version" == "$DB_LATEST_VERSION" ]] || fail "迁移后 schema 版本异常: $after_version"
    printf '%s\n' "$after_status" > "$BACKUP_ROOT/$RELEASE_ID/database-after.json"
    write_manifest_value DB_VERSION_AFTER "$after_version"
}

start_backend_image() {
    local image_tag="$1"
    BACKEND_CHANGED=1
    SCOREHUB_IMAGE_TAG="$image_tag" compose up -d --no-build --force-recreate server
}

wait_for_backend() {
    local attempt
    for attempt in $(seq 1 "$HEALTH_ATTEMPTS"); do
        if curl -fsS "$BACKEND_URL/" >/dev/null \
            && curl -fsS "$BACKEND_URL/auth/status" >/dev/null; then
            log "后端健康检查通过"
            return
        fi
        sleep "$HEALTH_INTERVAL"
    done
    printf '错误: 后端健康检查超时\n' >&2
    return 1
}

switch_frontend() {
    local temp_link="$WEB_ROOT/.current.$RELEASE_ID"
    ln -s "$NEW_FRONTEND_TARGET" "$temp_link"
    replace_release_link "$temp_link" "$FRONTEND_CURRENT"
    FRONTEND_CHANGED=1
}

replace_release_link() {
    local source="$1"
    local target="$2"
    # GNU mv 的 -T 在 macOS 不可用；Linux 保持原子替换，其他平台安全替换现有链接。
    if mv -Tf "$source" "$target" 2>/dev/null; then
        return 0
    fi
    [[ ! -e "$target" && ! -L "$target" ]] || rm -f "$target"
    mv -f "$source" "$target"
}

check_frontend() {
    local current_target
    current_target="$(readlink -f "$FRONTEND_CURRENT")"
    local home_response deep_response
    home_response="$(mktemp)"
    deep_response="$(mktemp)"
    if ! curl -fsS --resolve "$PUBLIC_HOST:443:127.0.0.1" \
        "$PUBLIC_URL/" > "$home_response"; then
        rm -f "$home_response" "$deep_response"
        return 1
    fi
    if ! curl -fsS --resolve "$PUBLIC_HOST:443:127.0.0.1" \
        "$PUBLIC_URL/settings/profile" > "$deep_response"; then
        rm -f "$home_response" "$deep_response"
        return 1
    fi
    if ! cmp -s "$current_target/index.html" "$home_response" \
        || ! cmp -s "$current_target/index.html" "$deep_response"; then
        rm -f "$home_response" "$deep_response"
        fail "Nginx 未返回当前 release 的前端入口"
    fi
    rm -f "$home_response" "$deep_response"

    local asset
    asset="$(grep -Eo "/assets/[^\"' ]+" "$current_target/index.html" | head -n 1 || true)"
    [[ -n "$asset" ]] || fail "当前前端入口没有可验证的静态资源"
    curl -fsS --resolve "$PUBLIC_HOST:443:127.0.0.1" \
        "$PUBLIC_URL$asset" >/dev/null
    log "前端健康检查通过"
}

rollback_failed_release() {
    local reason="$1"
    local rollback_incomplete=0
    local maintenance_required=0
    trap - ERR
    set +e
    log "发布失败，开始自动回滚: $reason"

    rollback_step_failed() {
        rollback_incomplete=1
        log "自动回滚步骤失败: $1"
    }

    if (( BACKEND_STOPPED == 1 || BACKEND_CHANGED == 1 || DB_MIGRATION_STARTED == 1 )); then
        maintenance_required=1
        if touch "$MAINTENANCE_FLAG"; then
            MAINTENANCE_ACTIVE=1
        else
            rollback_step_failed "无法创建维护标记"
        fi
    fi

    if (( FRONTEND_CHANGED == 1 )) && [[ -n "$PREVIOUS_FRONTEND_TARGET" ]]; then
        local rollback_link="$WEB_ROOT/.rollback.$RELEASE_ID"
        ln -s "$PREVIOUS_FRONTEND_TARGET" "$rollback_link" \
            || rollback_step_failed "无法创建旧前端临时链接"
        replace_release_link "$rollback_link" "$FRONTEND_CURRENT" \
            || rollback_step_failed "无法恢复旧前端链接"
    fi

    if (( DB_MIGRATION_STARTED == 1 )) && [[ -f "$DB_BACKUP" ]]; then
        if compose stop server >/dev/null 2>&1; then
            cp -p "$PROD_DB" "$PROD_DB.failed.$RELEASE_ID" \
                || rollback_step_failed "无法保留失败数据库副本"
            move_database_wal_files "failed.$RELEASE_ID" \
                || rollback_step_failed "无法移走失败数据库的 -wal/-shm"
            cp -p "$DB_BACKUP" "$PROD_DB" \
                || rollback_step_failed "无法恢复数据库备份"
            if [[ "$(sha256sum "$PROD_DB" | awk '{print $1}')" \
                != "$(sha256sum "$DB_BACKUP" | awk '{print $1}')" ]]; then
                rollback_step_failed "恢复后的数据库 SHA-256 不匹配"
            fi
            database_status "$PROD_DB" \
                > "$BACKUP_ROOT/$RELEASE_ID/database-restored.json" \
                || rollback_step_failed "恢复后的数据库状态检查失败"
        else
            rollback_step_failed "无法确认后端已停止"
            log "无法确认后端已停止，已跳过数据库覆盖恢复"
        fi
    elif (( DB_MIGRATION_STARTED == 1 )); then
        rollback_step_failed "数据库 migration 已开始但备份不可用"
        log "数据库 migration 已开始但备份不可用，无法自动恢复"
    fi

    if (( BACKEND_STOPPED == 1 || BACKEND_CHANGED == 1 )) && [[ -n "$PREVIOUS_BACKEND_TAG" ]]; then
        SCOREHUB_IMAGE_TAG="${PREVIOUS_BACKEND_TAG#activities-server:}" \
            compose up -d --no-build --force-recreate server \
            || rollback_step_failed "无法启动上一版后端"
        if ! wait_for_backend; then
            rollback_step_failed "上一版后端健康检查失败"
        fi
    elif (( BACKEND_CHANGED == 1 )); then
        compose stop server >/dev/null 2>&1 \
            || rollback_step_failed "无法停止失败的新后端"
    fi

    if (( rollback_incomplete == 0 && MAINTENANCE_ACTIVE == 1 )); then
        deactivate_maintenance || rollback_step_failed "无法解除维护标记"
    fi
    if (( rollback_incomplete == 0 )); then
        set_manifest_status failed_rolled_back
        log "自动回滚完成，请检查日志: $LOG_ROOT/$RELEASE_ID.log"
    else
        if (( maintenance_required == 1 )); then
            if touch "$MAINTENANCE_FLAG"; then
                MAINTENANCE_ACTIVE=1
            fi
        fi
        set_manifest_status failed_rollback_incomplete
        log "自动回滚未完整完成，API 将保持维护状态；请立即人工检查: $LOG_ROOT/$RELEASE_ID.log"
    fi
}

on_error() {
    local exit_code=$?
    local line="$1"
    if (( DEPLOYMENT_ACTIVE == 1 )); then
        rollback_failed_release "line $line, exit $exit_code"
    elif (( MAINTENANCE_ACTIVE == 1 )); then
        deactivate_maintenance
    fi
    exit "$exit_code"
}

trap 'on_error $LINENO' ERR

prune_frontend_releases() {
    mapfile -t releases < <(find "$FRONTEND_RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r)
    local index name path current_target previous_target
    current_target="$(readlink -f "$FRONTEND_CURRENT" 2>/dev/null || true)"
    previous_target="$PREVIOUS_FRONTEND_TARGET"
    for (( index=3; index<${#releases[@]}; index++ )); do
        name="${releases[$index]}"
        path="$FRONTEND_RELEASES/$name"
        [[ "$path/dist" == "$current_target" || "$path/dist" == "$previous_target" ]] && continue
        rm -rf "$path"
    done
}

prune_backend_images() {
    mapfile -t tags < <(docker image ls activities-server --format '{{.Tag}}' \
        | grep -E '^[0-9]{14}-[0-9a-f]{12}$' | sort -r || true)
    local index
    for (( index=3; index<${#tags[@]}; index++ )); do
        docker image rm "activities-server:${tags[$index]}" >/dev/null 2>&1 || true
    done

    mapfile -t tags < <(docker image ls activities-server --format '{{.Tag}}' \
        | grep -E '^rollback-[0-9]{14}-[0-9a-f]{12}$' | sort -r || true)
    for (( index=3; index<${#tags[@]}; index++ )); do
        docker image rm "activities-server:${tags[$index]}" >/dev/null 2>&1 || true
    done
}

show_status() {
    preflight_commands
    local db_status current_frontend backend_image container_id
    db_status="$(database_status)"
    if [[ -L "$FRONTEND_CURRENT" ]]; then
        current_frontend="$(readlink -f "$FRONTEND_CURRENT")"
    else
        current_frontend="$WEB_ROOT/dist (legacy)"
    fi
    container_id="$(backend_container_id)"
    if [[ -n "$container_id" ]]; then
        backend_image="$(docker inspect "$container_id" --format '{{.Config.Image}} ({{.Image}})')"
    else
        backend_image=stopped
    fi
    printf 'Git commit: %s\n' "$(git -C "$REPO_ROOT" rev-parse HEAD)"
    printf 'Frontend: %s\n' "$current_frontend"
    printf 'Backend: %s\n' "$backend_image"
    printf 'Database:\n%s\n' "$db_status"
}

run_check() {
    require_root
    preflight_commands
    require_clean_worktree
    check_disk_space
    nginx -t
    check_nginx_template
    test_backend
    build_frontend
    inspect_database
    dry_run_pending_migrations
    log "只读生产检查完成，未迁移数据库、切换前端或重启容器"
}

run_deploy() {
    require_root
    preflight_commands
    require_clean_worktree
    acquire_lock
    initialize_release
    check_disk_space

    if [[ "$MODE" == "backend" || "$MODE" == "all" ]]; then
        test_backend
        inspect_database
        dry_run_pending_migrations
        confirm_pending_migration
        build_backend_image
    fi
    if [[ "$MODE" == "frontend" || "$MODE" == "all" ]]; then
        build_frontend
        stage_frontend_release
    fi
    ensure_nginx_release_layout

    capture_previous_release
    DEPLOYMENT_ACTIVE=1

    if [[ "$MODE" == "backend" || "$MODE" == "all" ]]; then
        activate_maintenance
        BACKEND_STOPPED=1
        compose stop server
        backup_database
        apply_pending_migrations
        start_backend_image "$RELEASE_ID"
        wait_for_backend
    fi

    if [[ "$MODE" == "frontend" || "$MODE" == "all" ]]; then
        switch_frontend
        check_frontend
    fi

    if (( MAINTENANCE_ACTIVE == 1 )); then
        deactivate_maintenance
        curl -fsS --resolve "$PUBLIC_HOST:443:127.0.0.1" \
            "$PUBLIC_URL/api/auth/status" >/dev/null
    fi

    DEPLOYMENT_ACTIVE=0
    set_manifest_status success
    write_manifest_value COMPLETED_AT "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    prune_frontend_releases
    prune_backend_images
    log "生产发布完成: $RELEASE_ID"
    log "Manifest: $MANIFEST_FILE"
}

run_rollback() {
    require_root
    preflight_commands
    require_clean_worktree
    acquire_lock

    local latest_manifest
    latest_manifest="$(grep -l '^STATUS=success$' "$MANIFEST_DIR"/*.env 2>/dev/null | sort -r | head -n 1 || true)"
    [[ -n "$latest_manifest" ]] || fail "没有可回滚的成功 release"

    local target_backend_tag target_frontend_target
    # shellcheck disable=SC1090
    source "$latest_manifest"
    target_backend_tag="${PREVIOUS_BACKEND_TAG:-}"
    target_frontend_target="${PREVIOUS_FRONTEND_TARGET:-}"
    [[ -n "$target_backend_tag" || -n "$target_frontend_target" ]] \
        || fail "该 release 没有记录上一版本"
    [[ -z "$target_frontend_target" || -d "$target_frontend_target" ]] \
        || fail "上一版前端目录不存在: $target_frontend_target"

    RELEASE_ID="rollback-$(date -u +%Y%m%d%H%M%S)"
    MANIFEST_FILE="$MANIFEST_DIR/$RELEASE_ID.env"
    : > "$MANIFEST_FILE"
    write_manifest_value RELEASE_ID "$RELEASE_ID"
    write_manifest_value MODE rollback
    write_manifest_value SOURCE_MANIFEST "$latest_manifest"
    exec > >(tee -a "$LOG_ROOT/$RELEASE_ID.log") 2>&1

    ensure_nginx_release_layout
    MODE=rollback
    PREVIOUS_BACKEND_TAG=""
    PREVIOUS_FRONTEND_TARGET=""
    capture_previous_release
    DEPLOYMENT_ACTIVE=1
    activate_maintenance
    if [[ -n "$target_backend_tag" ]]; then
        BACKEND_CHANGED=1
        SCOREHUB_IMAGE_TAG="${target_backend_tag#activities-server:}" \
            compose up -d --no-build --force-recreate server
        wait_for_backend
    fi
    if [[ -n "$target_frontend_target" ]]; then
        local rollback_link="$WEB_ROOT/.rollback.$RELEASE_ID"
        ln -s "$target_frontend_target" "$rollback_link"
        replace_release_link "$rollback_link" "$FRONTEND_CURRENT"
        FRONTEND_CHANGED=1
    fi
    deactivate_maintenance
    check_frontend
    DEPLOYMENT_ACTIVE=0
    set_manifest_status success
    log "应用代码已回滚；数据库没有降级或恢复"
}

main() {
    case "$MODE" in
        status) show_status ;;
        check) run_check ;;
        rollback) run_rollback ;;
        all|frontend|backend) run_deploy ;;
    esac
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
