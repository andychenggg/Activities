const {
    Decimal,
    allocateProportionally,
    bookSummary,
    decimalText,
    normalizeInputDecimal,
    positionSnapshot,
} = require('./stock-position-cost');

class RouteError extends Error {
    constructor(status, message, code = null) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function route(handler) {
    return (req, res, next) => {
        try {
            handler(req, res);
        } catch (error) {
            if (error instanceof RouteError) {
                return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
            }
            if (error.message?.includes('必须')) return res.status(400).json({ error: error.message });
            next(error);
        }
    };
}

function requiredText(value, label, maxLength) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new RouteError(400, `${label}不能为空`);
    if (Array.from(text).length > maxLength) throw new RouteError(400, `${label}不能超过 ${maxLength} 个字符`);
    return text;
}

function optionalNote(value) {
    if (value === undefined || value === null || value === '') return null;
    return requiredText(value, '备注', 500);
}

function normalizeTradedAt(value) {
    if (typeof value !== 'string' || !value.trim()) throw new RouteError(400, '请选择成交时间');
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) throw new RouteError(400, '成交时间无效');
    return new Date(timestamp).toISOString();
}

function normalizeMarket(value) {
    const market = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!['CN', 'HK', 'US', 'OTHER'].includes(market)) throw new RouteError(400, '市场必须为 CN、HK、US 或 OTHER');
    return market;
}

function normalizeCurrency(value, market) {
    const defaults = { CN: 'CNY', HK: 'HKD', US: 'USD' };
    const currency = (typeof value === 'string' && value.trim() ? value.trim() : defaults[market] || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new RouteError(400, '币种必须是三位大写代码');
    return currency;
}

function safeJson(value) {
    if (!value) return {};
    try {
        return JSON.parse(value);
    } catch {
        return {};
    }
}

function registerStockPositionCostRoutes(app, { db, requireLogin, requireActiveMember }) {
    const getBook = (bookId, userId) => {
        const book = db.prepare(`SELECT * FROM stock_cost_books WHERE id = ? AND owner_id = ?`).get(bookId, userId);
        if (!book) throw new RouteError(404, '股票账本不存在');
        return book;
    };

    const getPosition = (positionId, userId) => {
        const position = db.prepare(`
            SELECT p.*, b.owner_id, b.market, b.symbol, b.name AS book_name, b.currency, b.status AS book_status
            FROM stock_cost_positions p
            JOIN stock_cost_books b ON b.id = p.book_id
            WHERE p.id = ? AND b.owner_id = ?
        `).get(positionId, userId);
        if (!position) throw new RouteError(404, '仓位不存在');
        return position;
    };

    const getTrades = positionId => db.prepare(`
        SELECT id, position_id, sequence_no, side, price, traded_at, note, entry_source, created_at, updated_at
        FROM stock_cost_trades WHERE position_id = ? ORDER BY sequence_no ASC
    `).all(positionId);

    const hasOutgoingOperation = positionId => Boolean(db.prepare(`
        SELECT 1
        FROM stock_cost_lineage l
        JOIN stock_cost_operations o ON o.id = l.operation_id
        WHERE l.source_position_id = ? AND o.status = 'active'
        LIMIT 1
    `).get(positionId));

    const snapshotFor = position => ({
        ...positionSnapshot(position, getTrades(position.id)),
        is_leaf: !hasOutgoingOperation(position.id),
    });

    const assertWritableBook = book => {
        if (book.status !== 'active') throw new RouteError(409, '归档股票不能修改，请先恢复');
    };

    const assertActiveLeaf = (position, snapshot) => {
        if (position.book_status !== 'active') throw new RouteError(409, '归档股票不能修改，请先恢复');
        if (position.status !== 'active') throw new RouteError(409, '该仓位当前不可修改');
        if (!snapshot.is_leaf) throw new RouteError(409, '已有后续分支的仓位不能修改');
    };

    const loadBookDetail = (bookId, userId, readOnly) => {
        const book = getBook(bookId, userId);
        const positions = db.prepare(`SELECT * FROM stock_cost_positions WHERE book_id = ? ORDER BY id ASC`).all(book.id)
            .map(position => snapshotFor(position));
        const operations = db.prepare(`
            SELECT id, book_id, operation_type, status, details_json, created_at, undone_at
            FROM stock_cost_operations WHERE book_id = ? ORDER BY id ASC
        `).all(book.id).map(operation => ({ ...operation, details: safeJson(operation.details_json) }));
        const lineage = db.prepare(`
            SELECT l.id, l.operation_id, l.source_position_id, source.name AS source_name,
                   l.target_position_id, target.name AS target_name, l.transferred_quantity,
                   l.transferred_total_buy, l.transferred_total_sell, l.transferred_profit_rate_basis
            FROM stock_cost_lineage l
            JOIN stock_cost_operations o ON o.id = l.operation_id
            JOIN stock_cost_positions source ON source.id = l.source_position_id
            JOIN stock_cost_positions target ON target.id = l.target_position_id
            WHERE o.book_id = ?
            ORDER BY l.operation_id ASC, l.id ASC
        `).all(book.id);
        return {
            ...book,
            read_only: readOnly,
            summary: bookSummary(positions),
            positions,
            operations,
            lineage,
        };
    };

    const validateTradeChronology = (tradedAt, previous, next) => {
        const timestamp = new Date(tradedAt).getTime();
        if (previous && timestamp < new Date(previous.traded_at).getTime()) {
            throw new RouteError(400, '成交时间不能早于上一笔交易');
        }
        if (next && timestamp > new Date(next.traded_at).getTime()) {
            throw new RouteError(400, '成交时间不能晚于下一笔交易');
        }
    };

    app.get('/stock-cost/books', requireLogin, route((req, res) => {
        const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const params = [req.userId];
        let condition = '';
        if (query) {
            condition = `AND (name LIKE ? OR symbol LIKE ?)`;
            params.push(`%${query}%`, `%${query.toUpperCase()}%`);
        }
        const books = db.prepare(`
            SELECT * FROM stock_cost_books
            WHERE owner_id = ? ${condition}
            ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, updated_at DESC, id DESC
        `).all(...params).map(book => {
            const positions = db.prepare(`SELECT * FROM stock_cost_positions WHERE book_id = ?`).all(book.id)
                .map(position => snapshotFor(position));
            return {
                ...book,
                read_only: !req.currentUser.membership.is_member,
                summary: bookSummary(positions),
            };
        });
        res.json({ items: books, read_only: !req.currentUser.membership.is_member });
    }));

    app.post('/stock-cost/books', requireLogin, requireActiveMember, route((req, res) => {
        const market = normalizeMarket(req.body.market);
        const symbol = requiredText(req.body.symbol, '股票代码', 24).toUpperCase();
        const name = req.body.name === undefined || req.body.name === null || !String(req.body.name).trim()
            ? symbol
            : requiredText(req.body.name, '股票名称', 80);
        const currency = normalizeCurrency(req.body.currency, market);
        try {
            const result = db.prepare(`
                INSERT INTO stock_cost_books (owner_id, market, symbol, name, currency)
                VALUES (?, ?, ?, ?, ?)
            `).run(req.userId, market, symbol, name, currency);
            res.status(201).json(loadBookDetail(result.lastInsertRowid, req.userId, false));
        } catch (error) {
            if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new RouteError(409, '该市场和代码的股票账本已存在');
            throw error;
        }
    }));

    app.get('/stock-cost/books/:bookId', requireLogin, route((req, res) => {
        res.json(loadBookDetail(req.params.bookId, req.userId, !req.currentUser.membership.is_member));
    }));

    app.patch('/stock-cost/books/:bookId', requireLogin, requireActiveMember, route((req, res) => {
        const book = getBook(req.params.bookId, req.userId);
        const nextName = req.body.name === undefined || req.body.name === null || !String(req.body.name).trim()
            ? book.symbol
            : requiredText(req.body.name, '股票名称', 80);
        const nextStatus = req.body.status === undefined ? book.status : req.body.status;
        if (!['active', 'archived'].includes(nextStatus)) throw new RouteError(400, '股票状态无效');
        db.prepare(`UPDATE stock_cost_books SET name = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .run(nextName, nextStatus, book.id);
        res.json(loadBookDetail(book.id, req.userId, false));
    }));

    app.post('/stock-cost/books/:bookId/positions', requireLogin, requireActiveMember, route((req, res) => {
        const book = getBook(req.params.bookId, req.userId);
        assertWritableBook(book);
        const existingPositionCount = db.prepare(`SELECT COUNT(*) AS count FROM stock_cost_positions WHERE book_id = ?`).get(book.id).count;
        const name = req.body.name === undefined || req.body.name === null || !String(req.body.name).trim()
            ? `仓位 ${Number(existingPositionCount) + 1}`
            : requiredText(req.body.name, '仓位名称', 60);
        const quantity = normalizeInputDecimal(req.body.quantity, '仓位数量');
        const price = normalizeInputDecimal(req.body.firstBuyPrice, '首次买入价格');
        const tradedAt = normalizeTradedAt(req.body.tradedAt);
        const note = optionalNote(req.body.note);

        const positionId = db.transaction(() => {
            const position = db.prepare(`
                INSERT INTO stock_cost_positions (book_id, name, fixed_quantity)
                VALUES (?, ?, ?)
            `).run(book.id, name, quantity);
            db.prepare(`
                INSERT INTO stock_cost_trades (position_id, sequence_no, side, price, traded_at, note)
                VALUES (?, 1, 'buy', ?, ?, ?)
            `).run(position.lastInsertRowid, price, tradedAt, note);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(book.id);
            return position.lastInsertRowid;
        })();
        res.status(201).json(snapshotFor(getPosition(positionId, req.userId)));
    }));

    app.get('/stock-cost/positions/:positionId', requireLogin, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        res.json({
            ...snapshotFor(position),
            book: {
                id: position.book_id,
                market: position.market,
                symbol: position.symbol,
                name: position.book_name,
                currency: position.currency,
            },
            read_only: !req.currentUser.membership.is_member,
        });
    }));

    app.delete('/stock-cost/positions/:positionId', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        const snapshot = snapshotFor(position);
        assertActiveLeaf(position, snapshot);
        if (position.created_from_operation_id) throw new RouteError(409, '分合仓产生的仓位不能直接删除');
        if (snapshot.trades.length !== 1 || snapshot.trades[0].side !== 'buy') {
            throw new RouteError(409, '只有尚无后续操作的新建仓位可以删除');
        }
        db.prepare(`DELETE FROM stock_cost_positions WHERE id = ?`).run(position.id);
        db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        res.json({ success: true });
    }));

    app.post('/stock-cost/positions/:positionId/trades', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        const snapshot = snapshotFor(position);
        assertActiveLeaf(position, snapshot);
        const side = req.body.side;
        if (side !== snapshot.next_trade_side) throw new RouteError(409, `下一笔交易必须是${snapshot.next_trade_side === 'buy' ? '买入' : '卖出'}`);
        const price = normalizeInputDecimal(req.body.price, '成交价格');
        const tradedAt = normalizeTradedAt(req.body.tradedAt);
        const note = optionalNote(req.body.note);
        const previous = snapshot.trades.at(-1);
        validateTradeChronology(tradedAt, previous, null);
        db.transaction(() => {
            db.prepare(`
                INSERT INTO stock_cost_trades (position_id, sequence_no, side, price, traded_at, note)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(position.id, snapshot.trades.length + 1, side, price, tradedAt, note);
            db.prepare(`UPDATE stock_cost_positions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        })();
        res.status(201).json(snapshotFor(getPosition(position.id, req.userId)));
    }));

    app.patch('/stock-cost/positions/:positionId/trades/:tradeId', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        const snapshot = snapshotFor(position);
        assertActiveLeaf(position, snapshot);
        const tradeIndex = snapshot.trades.findIndex(trade => Number(trade.id) === Number(req.params.tradeId));
        if (tradeIndex < 0) throw new RouteError(404, '交易记录不存在');
        const trade = snapshot.trades[tradeIndex];
        const price = req.body.price === undefined ? trade.price : normalizeInputDecimal(req.body.price, '成交价格');
        const tradedAt = req.body.tradedAt === undefined ? trade.traded_at : normalizeTradedAt(req.body.tradedAt);
        const note = req.body.note === undefined ? trade.note : optionalNote(req.body.note);
        validateTradeChronology(tradedAt, snapshot.trades[tradeIndex - 1], snapshot.trades[tradeIndex + 1]);
        db.transaction(() => {
            db.prepare(`
                UPDATE stock_cost_trades SET price = ?, traded_at = ?, note = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND position_id = ?
            `).run(price, tradedAt, note, trade.id, position.id);
            db.prepare(`UPDATE stock_cost_positions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        })();
        res.json(snapshotFor(getPosition(position.id, req.userId)));
    }));

    app.delete('/stock-cost/positions/:positionId/trades/:tradeId', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        const snapshot = snapshotFor(position);
        assertActiveLeaf(position, snapshot);
        const latest = snapshot.trades.at(-1);
        if (!latest || Number(latest.id) !== Number(req.params.tradeId)) throw new RouteError(409, '只能删除最后一笔交易');
        if (snapshot.trades.length === 1) throw new RouteError(409, '首次买入不能单独删除');
        db.transaction(() => {
            db.prepare(`DELETE FROM stock_cost_trades WHERE id = ? AND position_id = ?`).run(latest.id, position.id);
            db.prepare(`UPDATE stock_cost_positions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        })();
        res.json(snapshotFor(getPosition(position.id, req.userId)));
    }));

    app.post('/stock-cost/positions/:positionId/close', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        const snapshot = snapshotFor(position);
        assertActiveLeaf(position, snapshot);
        const now = new Date().toISOString();
        db.transaction(() => {
            if (snapshot.state === 'held') {
                const price = normalizeInputDecimal(req.body.price, '最终卖出价格');
                const tradedAt = normalizeTradedAt(req.body.tradedAt);
                validateTradeChronology(tradedAt, snapshot.trades.at(-1), null);
                db.prepare(`
                    INSERT INTO stock_cost_trades
                        (position_id, sequence_no, side, price, traded_at, note, entry_source)
                    VALUES (?, ?, 'sell', ?, ?, ?, 'close')
                `).run(position.id, snapshot.trades.length + 1, price, tradedAt, optionalNote(req.body.note));
            }
            db.prepare(`
                UPDATE stock_cost_positions SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?
            `).run(now, now, position.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        })();
        res.json(snapshotFor(getPosition(position.id, req.userId)));
    }));

    app.post('/stock-cost/positions/:positionId/reopen', requireLogin, requireActiveMember, route((req, res) => {
        const position = getPosition(req.params.positionId, req.userId);
        if (position.book_status !== 'active') throw new RouteError(409, '归档股票不能修改，请先恢复');
        if (position.status !== 'closed') throw new RouteError(409, '该仓位尚未平仓');
        if (hasOutgoingOperation(position.id)) throw new RouteError(409, '已有后续分支的仓位不能重新开启');
        const trades = getTrades(position.id);
        const latest = trades.at(-1);
        db.transaction(() => {
            if (latest?.entry_source === 'close') {
                db.prepare(`DELETE FROM stock_cost_trades WHERE id = ?`).run(latest.id);
            }
            db.prepare(`
                UPDATE stock_cost_positions SET status = 'active', closed_at = NULL, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(position.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(position.book_id);
        })();
        res.json(snapshotFor(getPosition(position.id, req.userId)));
    }));

    app.post('/stock-cost/books/:bookId/splits', requireLogin, requireActiveMember, route((req, res) => {
        const book = getBook(req.params.bookId, req.userId);
        assertWritableBook(book);
        const source = getPosition(req.body.sourcePositionId, req.userId);
        if (Number(source.book_id) !== Number(book.id)) throw new RouteError(400, '来源仓位不属于该股票');
        const sourceSnapshot = snapshotFor(source);
        assertActiveLeaf(source, sourceSnapshot);
        if (sourceSnapshot.state !== 'held') throw new RouteError(409, '只有持有中的仓位可以分仓');
        if (!Array.isArray(req.body.branches) || req.body.branches.length < 2) throw new RouteError(400, '分仓至少需要两个目标分支');
        const branches = req.body.branches.map(branch => ({
            name: requiredText(branch.name, '分支名称', 60),
            quantity: normalizeInputDecimal(branch.quantity, '分支数量'),
        }));
        const totalQuantity = branches.reduce((total, branch) => total.plus(branch.quantity), new Decimal(0));
        if (!totalQuantity.eq(sourceSnapshot.fixed_quantity)) throw new RouteError(400, '分支数量之和必须等于来源仓位数量');

        const quantities = branches.map(branch => branch.quantity);
        const totalBuys = allocateProportionally(sourceSnapshot.total_buy, quantities, sourceSnapshot.fixed_quantity);
        const totalSells = allocateProportionally(sourceSnapshot.total_sell, quantities, sourceSnapshot.fixed_quantity);
        const bases = allocateProportionally(sourceSnapshot.profit_rate_basis, quantities, sourceSnapshot.fixed_quantity);

        const operationId = db.transaction(() => {
            const operation = db.prepare(`
                INSERT INTO stock_cost_operations (book_id, operation_type, details_json)
                VALUES (?, 'split', ?)
            `).run(book.id, JSON.stringify({ sourcePositionId: source.id, branches }));
            branches.forEach((branch, index) => {
                const target = db.prepare(`
                    INSERT INTO stock_cost_positions
                        (book_id, name, fixed_quantity, opening_quantity, opening_total_buy,
                         opening_total_sell, opening_profit_rate_basis, created_from_operation_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `).run(
                    book.id, branch.name, branch.quantity, branch.quantity,
                    totalBuys[index], totalSells[index], bases[index], operation.lastInsertRowid,
                );
                db.prepare(`
                    INSERT INTO stock_cost_lineage
                        (operation_id, source_position_id, target_position_id, transferred_quantity,
                         transferred_total_buy, transferred_total_sell, transferred_profit_rate_basis)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(
                    operation.lastInsertRowid, source.id, target.lastInsertRowid, branch.quantity,
                    totalBuys[index], totalSells[index], bases[index],
                );
            });
            db.prepare(`UPDATE stock_cost_positions SET status = 'transformed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
                .run(source.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(book.id);
            return operation.lastInsertRowid;
        })();
        res.status(201).json({ operation_id: operationId, book: loadBookDetail(book.id, req.userId, false) });
    }));

    app.post('/stock-cost/books/:bookId/merges', requireLogin, requireActiveMember, route((req, res) => {
        const book = getBook(req.params.bookId, req.userId);
        assertWritableBook(book);
        const name = requiredText(req.body.name, '合仓名称', 60);
        const ids = Array.isArray(req.body.sourcePositionIds)
            ? [...new Set(req.body.sourcePositionIds.map(Number).filter(Number.isInteger))]
            : [];
        if (ids.length < 2) throw new RouteError(400, '合仓至少需要两个不同仓位');
        const sources = ids.map(id => getPosition(id, req.userId));
        const snapshots = sources.map(source => {
            if (Number(source.book_id) !== Number(book.id)) throw new RouteError(400, '只能合并同一股票的仓位');
            const snapshot = snapshotFor(source);
            assertActiveLeaf(source, snapshot);
            if (snapshot.state !== 'held') throw new RouteError(409, '只有持有中的仓位可以合仓');
            return snapshot;
        });
        const totals = snapshots.reduce((result, snapshot) => ({
            quantity: result.quantity.plus(snapshot.fixed_quantity),
            buy: result.buy.plus(snapshot.total_buy),
            sell: result.sell.plus(snapshot.total_sell),
            basis: result.basis.plus(snapshot.profit_rate_basis),
        }), { quantity: new Decimal(0), buy: new Decimal(0), sell: new Decimal(0), basis: new Decimal(0) });

        const operationId = db.transaction(() => {
            const operation = db.prepare(`
                INSERT INTO stock_cost_operations (book_id, operation_type, details_json)
                VALUES (?, 'merge', ?)
            `).run(book.id, JSON.stringify({ sourcePositionIds: ids, name }));
            const target = db.prepare(`
                INSERT INTO stock_cost_positions
                    (book_id, name, fixed_quantity, opening_quantity, opening_total_buy,
                     opening_total_sell, opening_profit_rate_basis, created_from_operation_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                book.id, name, decimalText(totals.quantity, 6), decimalText(totals.quantity, 6),
                decimalText(totals.buy), decimalText(totals.sell), decimalText(totals.basis), operation.lastInsertRowid,
            );
            snapshots.forEach(snapshot => {
                db.prepare(`
                    INSERT INTO stock_cost_lineage
                        (operation_id, source_position_id, target_position_id, transferred_quantity,
                         transferred_total_buy, transferred_total_sell, transferred_profit_rate_basis)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                `).run(
                    operation.lastInsertRowid, snapshot.id, target.lastInsertRowid, snapshot.fixed_quantity,
                    snapshot.total_buy, snapshot.total_sell, snapshot.profit_rate_basis,
                );
                db.prepare(`UPDATE stock_cost_positions SET status = 'transformed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
                    .run(snapshot.id);
            });
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(book.id);
            return operation.lastInsertRowid;
        })();
        res.status(201).json({ operation_id: operationId, book: loadBookDetail(book.id, req.userId, false) });
    }));

    app.post('/stock-cost/books/:bookId/operations/:operationId/undo', requireLogin, requireActiveMember, route((req, res) => {
        const book = getBook(req.params.bookId, req.userId);
        assertWritableBook(book);
        const operation = db.prepare(`
            SELECT * FROM stock_cost_operations WHERE id = ? AND book_id = ?
        `).get(req.params.operationId, book.id);
        if (!operation) throw new RouteError(404, '分合仓操作不存在');
        if (operation.status !== 'active') throw new RouteError(409, '该分合仓操作已撤销');
        const links = db.prepare(`SELECT * FROM stock_cost_lineage WHERE operation_id = ?`).all(operation.id);
        const sourceIds = [...new Set(links.map(link => link.source_position_id))];
        const targetIds = [...new Set(links.map(link => link.target_position_id))];
        if (targetIds.length === 0) throw new RouteError(409, '该操作缺少可恢复的目标分支');
        targetIds.forEach(targetId => {
            const target = db.prepare(`SELECT * FROM stock_cost_positions WHERE id = ?`).get(targetId);
            const tradeCount = db.prepare(`SELECT COUNT(*) AS count FROM stock_cost_trades WHERE position_id = ?`).get(targetId).count;
            if (!target || target.status !== 'active' || tradeCount > 0 || hasOutgoingOperation(targetId)) {
                throw new RouteError(409, '目标分支已有后续操作，不能撤销分合仓');
            }
        });

        db.transaction(() => {
            db.prepare(`DELETE FROM stock_cost_positions WHERE id IN (${targetIds.map(() => '?').join(',')})`).run(...targetIds);
            db.prepare(`
                UPDATE stock_cost_positions SET status = 'active', updated_at = CURRENT_TIMESTAMP
                WHERE id IN (${sourceIds.map(() => '?').join(',')})
            `).run(...sourceIds);
            db.prepare(`
                UPDATE stock_cost_operations SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?
            `).run(operation.id);
            db.prepare(`UPDATE stock_cost_books SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(book.id);
        })();
        res.json(loadBookDetail(book.id, req.userId, false));
    }));
}

module.exports = { registerStockPositionCostRoutes };
