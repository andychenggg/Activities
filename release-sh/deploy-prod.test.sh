#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_SCRIPT="$SCRIPT_DIR/deploy-prod.sh"

assert_file_equals() {
    local path="$1"
    local expected="$2"
    [[ -f "$path" ]] || { printf '缺少文件: %s\n' "$path" >&2; return 1; }
    [[ "$(<"$path")" == "$expected" ]] \
        || { printf '文件内容不符: %s\n' "$path" >&2; return 1; }
}

assert_manifest_status() {
    local expected="$1"
    grep -q "^STATUS=$expected$" "$MANIFEST_FILE" \
        || { printf 'Manifest 状态不符: %s\n' "$MANIFEST_FILE" >&2; return 1; }
}

verify_case() {
    local command_status=$?
    local result=0
    trap - EXIT
    set +e

    if [[ "$EXPECT_FAILURE" == 1 ]]; then
        (( command_status != 0 )) || { printf '场景应失败但成功: %s\n' "$SCENARIO" >&2; result=1; }
        assert_file_equals "$PROD_DB" old-db || result=1
        # 失败库的 WAL 不能留在原处，否则会被重放到恢复后的备份上
        [[ ! -e "$PROD_DB-wal" && ! -e "$PROD_DB-shm" ]] \
            || { printf '恢复后仍残留 -wal/-shm: %s\n' "$SCENARIO" >&2; result=1; }
        assert_file_equals "$PROD_DB-wal.failed.$RELEASE_ID" stale-wal || result=1
        assert_file_equals "$CASE_ROOT/backend-state" old-backend || result=1
        [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$CASE_ROOT/web/old-dist")" ]] || result=1
        if [[ "$EXPECT_ROLLBACK_INCOMPLETE" == 1 ]]; then
            [[ -e "$MAINTENANCE_FLAG" ]] || result=1
            assert_manifest_status failed_rollback_incomplete || result=1
        else
            [[ ! -e "$MAINTENANCE_FLAG" ]] || result=1
            assert_manifest_status failed_rolled_back || result=1
        fi
    else
        (( command_status == 0 )) || { printf '场景意外失败: %s\n' "$SCENARIO" >&2; result=1; }
        [[ ! -e "$MAINTENANCE_FLAG" ]] || result=1
        case "$SCENARIO" in
            check)
                assert_file_equals "$PROD_DB" old-db || result=1
                assert_file_equals "$CASE_ROOT/backend-state" old-backend || result=1
                [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$CASE_ROOT/web/old-dist")" ]] || result=1
                ;;
            frontend)
                assert_manifest_status success || result=1
                assert_file_equals "$PROD_DB" old-db || result=1
                assert_file_equals "$CASE_ROOT/backend-state" old-backend || result=1
                [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$NEW_FRONTEND_TARGET")" ]] || result=1
                ;;
            backend_no_migration)
                assert_manifest_status success || result=1
                assert_file_equals "$PROD_DB" old-db || result=1
                assert_file_equals "$CASE_ROOT/backend-state" new-backend || result=1
                [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$CASE_ROOT/web/old-dist")" ]] || result=1
                ;;
            all)
                assert_manifest_status success || result=1
                assert_file_equals "$PROD_DB" migrated-db || result=1
                assert_file_equals "$CASE_ROOT/backend-state" new-backend || result=1
                [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$NEW_FRONTEND_TARGET")" ]] || result=1
                ;;
            rollback)
                assert_manifest_status success || result=1
                assert_file_equals "$PROD_DB" old-db || result=1
                assert_file_equals "$CASE_ROOT/backend-state" old-backend || result=1
                [[ "$(readlink -f "$FRONTEND_CURRENT")" == "$(readlink -f "$CASE_ROOT/web/old-dist")" ]] || result=1
                ;;
        esac
    fi

    rm -rf "$CASE_ROOT"
    if (( result == 0 )); then
        printf 'PASS %s\n' "$SCENARIO"
    fi
    exit "$result"
}

run_case() {
    SCENARIO="$1"
    CASE_ROOT="$(mktemp -d)"
    EXPECT_FAILURE=0
    EXPECT_ROLLBACK_INCOMPLETE=0
    MODE="$SCENARIO"

    case "$SCENARIO" in
        check) MODE=check ;;
        frontend) MODE=frontend ;;
        backend_no_migration) MODE=backend ;;
        all) MODE=all ;;
        rollback) MODE=rollback ;;
        migration_failure|backend_start_failure|frontend_health_failure|rollback_restore_failure)
            MODE=all
            EXPECT_FAILURE=1
            ;;
        *) printf '未知测试场景: %s\n' "$SCENARIO" >&2; exit 2 ;;
    esac

    # shellcheck disable=SC1090
    source "$DEPLOY_SCRIPT" "$MODE"

    WEB_ROOT="$CASE_ROOT/web"
    FRONTEND_RELEASES="$WEB_ROOT/releases"
    FRONTEND_CURRENT="$WEB_ROOT/current"
    MAINTENANCE_FLAG="$WEB_ROOT/maintenance.flag"
    STATE_ROOT="$CASE_ROOT/state"
    MANIFEST_DIR="$STATE_ROOT/releases"
    BACKUP_ROOT="$CASE_ROOT/backups"
    LOG_ROOT="$CASE_ROOT/logs"
    LOCK_FILE="$STATE_ROOT/deploy.lock"
    PROD_DB="$CASE_ROOT/database/accounting.db"
    CLIENT_DIR="$CASE_ROOT/client"
    RELEASE_ID=test-release
    MANIFEST_FILE="$MANIFEST_DIR/$RELEASE_ID.env"

    mkdir -p "$WEB_ROOT/old-dist" "$FRONTEND_RELEASES" "$MANIFEST_DIR" \
        "$BACKUP_ROOT" "$LOG_ROOT" "$(dirname "$PROD_DB")" "$CLIENT_DIR/dist/assets"
    printf 'old-db' > "$PROD_DB"
    printf 'old-backend' > "$CASE_ROOT/backend-state"
    printf '<script src="/assets/app.js"></script>' > "$WEB_ROOT/old-dist/index.html"
    printf '<script src="/assets/app.js"></script>' > "$CLIENT_DIR/dist/index.html"
    printf 'asset' > "$CLIENT_DIR/dist/assets/app.js"
    ln -s "$WEB_ROOT/old-dist" "$FRONTEND_CURRENT"
    : > "$MANIFEST_FILE"

    if [[ "$SCENARIO" == rollback ]]; then
        mkdir -p "$WEB_ROOT/new-dist"
        cp -a "$WEB_ROOT/old-dist/." "$WEB_ROOT/new-dist/"
        ln -sfn "$WEB_ROOT/new-dist" "$FRONTEND_CURRENT"
        printf 'new-backend' > "$CASE_ROOT/backend-state"
        {
            printf 'STATUS=success\n'
            printf 'PREVIOUS_BACKEND_TAG=activities-server:old-release\n'
            printf 'PREVIOUS_FRONTEND_TARGET=%q\n' "$WEB_ROOT/old-dist"
        } > "$MANIFEST_DIR/20260714000000-source.env"
    fi

    require_root() { :; }
    preflight_commands() { :; }
    require_clean_worktree() { :; }
    acquire_lock() { :; }
    check_disk_space() { :; }
    check_nginx_template() { :; }
    test_backend() { :; }
    build_frontend() { :; }
    build_backend_image() { :; }
    ensure_nginx_release_layout() { :; }
    dry_run_pending_migrations() { :; }
    confirm_pending_migration() { :; }
    prune_frontend_releases() { :; }
    prune_backend_images() { :; }
    curl() { :; }
    nginx() { :; }
    database_status() { printf '{"currentVersion":0,"latestVersion":2}\n'; }

    initialize_release() {
        : > "$MANIFEST_FILE"
        write_manifest_value RELEASE_ID "$RELEASE_ID"
        write_manifest_value MODE "$MODE"
    }

    inspect_database() {
        DB_LATEST_VERSION=2
        if [[ "$SCENARIO" == backend_no_migration || "$SCENARIO" == frontend ]]; then
            DB_CURRENT_VERSION=2
        else
            DB_CURRENT_VERSION=0
        fi
    }

    capture_previous_release() {
        PREVIOUS_FRONTEND_TARGET="$(readlink -f "$FRONTEND_CURRENT")"
        PREVIOUS_BACKEND_TAG=activities-server:rollback-test-release
        write_manifest_value PREVIOUS_FRONTEND_TARGET "$PREVIOUS_FRONTEND_TARGET"
        write_manifest_value PREVIOUS_BACKEND_TAG "$PREVIOUS_BACKEND_TAG"
    }

    activate_maintenance() {
        touch "$MAINTENANCE_FLAG"
        MAINTENANCE_ACTIVE=1
    }

    backup_database() {
        DB_BACKUP="$BACKUP_ROOT/$RELEASE_ID/accounting.db"
        mkdir -p "$(dirname "$DB_BACKUP")"
        cp "$PROD_DB" "$DB_BACKUP"
        write_manifest_value DB_BACKUP "$DB_BACKUP"
    }

    apply_pending_migrations() {
        (( DB_CURRENT_VERSION < DB_LATEST_VERSION )) || return 0
        DB_MIGRATION_STARTED=1
        printf 'migrated-db' > "$PROD_DB"
        printf 'stale-wal' > "$PROD_DB-wal"
        printf 'stale-shm' > "$PROD_DB-shm"
        [[ "$SCENARIO" != migration_failure ]]
    }

    start_backend_image() {
        BACKEND_CHANGED=1
        [[ "$SCENARIO" != backend_start_failure && "$SCENARIO" != rollback_restore_failure ]] || return 1
        printf 'new-backend' > "$CASE_ROOT/backend-state"
    }

    wait_for_backend() { :; }

    compose() {
        if [[ "$1" == up && "${SCOREHUB_IMAGE_TAG:-}" == old-release ]]; then
            printf 'old-backend' > "$CASE_ROOT/backend-state"
        fi
        if [[ "$1" == up && "${SCOREHUB_IMAGE_TAG:-}" == rollback-test-release ]]; then
            if [[ "$SCENARIO" == rollback_restore_failure ]]; then
                EXPECT_ROLLBACK_INCOMPLETE=1
                return 1
            fi
            printf 'old-backend' > "$CASE_ROOT/backend-state"
        fi
    }

    check_frontend() {
        if [[ "$SCENARIO" == frontend_health_failure ]]; then
            fail "模拟前端内容校验失败"
        fi
    }

    trap verify_case EXIT
    if [[ "$MODE" == check ]]; then
        run_check
    elif [[ "$MODE" == rollback ]]; then
        run_rollback
    else
        run_deploy
    fi
}

verify_nginx_reload_failure() {
    local command_status=$?
    local result=0
    trap - EXIT
    set +e
    (( command_status != 0 )) || result=1
    [[ "$(<"$NGINX_SITE")" == old-nginx ]] || result=1
    [[ "$(<"$BACKUP_ROOT/$RELEASE_ID/nginx-site.conf")" == old-nginx ]] || result=1
    [[ ! -e "$FRONTEND_CURRENT" && ! -L "$FRONTEND_CURRENT" ]] || result=1
    rm -rf "$CASE_ROOT"
    if (( result == 0 )); then
        printf 'PASS nginx_reload_failure\n'
    fi
    exit "$result"
}

run_nginx_reload_failure() {
    CASE_ROOT="$(mktemp -d)"
    # shellcheck disable=SC1090
    source "$DEPLOY_SCRIPT" all
    WEB_ROOT="$CASE_ROOT/web"
    FRONTEND_RELEASES="$WEB_ROOT/releases"
    FRONTEND_CURRENT="$WEB_ROOT/current"
    BACKUP_ROOT="$CASE_ROOT/backups"
    RELEASE_ID=test-nginx
    MANIFEST_FILE="$CASE_ROOT/manifest.env"
    NGINX_SITE="$CASE_ROOT/site.conf"
    NGINX_TEMPLATE="$CASE_ROOT/template.conf"
    mkdir -p "$WEB_ROOT/dist" "$BACKUP_ROOT"
    printf 'old-nginx' > "$NGINX_SITE"
    printf 'new-nginx' > "$NGINX_TEMPLATE"
    : > "$MANIFEST_FILE"
    nginx() { :; }
    systemctl() { return 1; }
    trap verify_nginx_reload_failure EXIT
    ensure_nginx_release_layout
}

if [[ "${1:-}" == --case ]]; then
    run_case "$2"
    exit 0
fi

if [[ "${1:-}" == --nginx-reload-failure ]]; then
    run_nginx_reload_failure
    exit 0
fi

for scenario in check frontend backend_no_migration all rollback migration_failure backend_start_failure frontend_health_failure rollback_restore_failure; do
    "$0" --case "$scenario"
done
"$0" --nginx-reload-failure
