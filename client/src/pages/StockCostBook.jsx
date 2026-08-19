import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Divider,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CallMergeOutlinedIcon from "@mui/icons-material/CallMergeOutlined";
import CallSplitOutlinedIcon from "@mui/icons-material/CallSplitOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import ReplayOutlinedIcon from "@mui/icons-material/ReplayOutlined";
import RestoreOutlinedIcon from "@mui/icons-material/RestoreOutlined";
import SwapVertOutlinedIcon from "@mui/icons-material/SwapVertOutlined";
import TrendingUpOutlinedIcon from "@mui/icons-material/TrendingUpOutlined";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api/api";
import {
    formatDecimal,
    formatMoney,
    isNegative,
    localDateTimeValue,
    MARKET_LABELS,
    STATE_COPY,
    toIsoDateTime,
} from "../utils/stockCost";

const errorText = (error, fallback) => error?.response?.data?.error || fallback;
const initialPositionForm = (defaultName = "仓位 1") => ({ name: defaultName, quantity: "", firstBuyPrice: "", tradedAt: localDateTimeValue(), note: "" });
const initialTradeForm = () => ({ price: "", tradedAt: localDateTimeValue(), note: "" });

function SummaryTile({ label, value, tone = "blue" }) {
    const colors = { blue: ["#d9e9f2", "#0b3345"], green: ["#bfe5db", "#087463"], gold: ["#f0d994", "#835f13"] };
    const [border, color] = colors[tone] || colors.blue;
    return <Paper elevation={0} sx={{ p: 2, border: "1px solid #d7e1e7", borderTop: `3px solid ${border}`, borderRadius: "8px" }}><Typography sx={{ color: "#718493", fontSize: 12, fontWeight: 800 }}>{label}</Typography><Typography sx={{ mt: 0.65, color, fontSize: { xs: 19, md: 23 }, fontWeight: 950 }}>{value}</Typography></Paper>;
}

function PositionCard({ position, currency, onOpen }) {
    const state = STATE_COPY[position.state] || STATE_COPY.transformed;
    const active = position.status === "active";
    return (
        <Paper elevation={0} sx={{ position: "relative", overflow: "hidden", border: "1px solid #d6e1e7", borderRadius: "8px", bgcolor: active ? "#fff" : "#f7f9fa" }}>
            <Box sx={{ position: "absolute", inset: "0 auto 0 0", width: 4, bgcolor: position.state === "held" ? "#15947c" : position.state === "not_bought" ? "#c58a13" : "#91a1ac" }} />
            <Box sx={{ p: 2.25 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1.5}>
                    <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ color: "#102735", fontSize: 18, fontWeight: 950 }}>{position.name}</Typography><Typography sx={{ mt: 0.3, color: "#82929d", fontSize: 12 }}>固定 {formatDecimal(position.fixed_quantity)} 股 · #{position.id}</Typography></Box>
                    <Chip size="small" label={state.label} color={state.color} variant={position.state === "held" ? "filled" : "outlined"} sx={{ fontWeight: 850 }} />
                </Stack>
                <Box sx={{ mt: 2, display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 1.5 }}>
                    <Box><Typography sx={{ color: "#82929d", fontSize: 11 }}>当前摊薄成本</Typography><Typography sx={{ mt: 0.25, color: isNegative(position.diluted_cost) ? "#b42318" : "#102735", fontWeight: 900 }}>{formatMoney(position.diluted_cost, currency)}</Typography></Box>
                    <Box><Typography sx={{ color: "#82929d", fontSize: 11 }}>净成本</Typography><Typography sx={{ mt: 0.25, color: isNegative(position.net_cost) ? "#087463" : "#102735", fontWeight: 900 }}>{formatMoney(position.net_cost, currency)}</Typography></Box>
                </Box>
                <Button fullWidth variant="text" onClick={() => onOpen(position.id)} sx={{ mt: 1.5, color: "#0a675a" }}>查看明细</Button>
            </Box>
        </Paper>
    );
}

export default function StockCostBook() {
    const { bookId } = useParams();
    const navigate = useNavigate();
    const [book, setBook] = useState(null);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState(null);
    const [selectedPositionId, setSelectedPositionId] = useState(null);
    const [positionOpen, setPositionOpen] = useState(false);
    const [positionForm, setPositionForm] = useState(initialPositionForm);
    const [tradeDialog, setTradeDialog] = useState(null);
    const [tradeForm, setTradeForm] = useState(initialTradeForm);
    const [closeOpen, setCloseOpen] = useState(false);
    const [closeForm, setCloseForm] = useState(initialTradeForm);
    const [splitOpen, setSplitOpen] = useState(false);
    const [splitSourceId, setSplitSourceId] = useState("");
    const [splitBranches, setSplitBranches] = useState([{ name: "分支 A", quantity: "" }, { name: "分支 B", quantity: "" }]);
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergeName, setMergeName] = useState("");
    const [mergeIds, setMergeIds] = useState([]);
    const [confirmAction, setConfirmAction] = useState(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        try {
            const { data } = await api.getStockCostBook(bookId);
            setBook(data);
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "股票仓位加载失败") });
        } finally {
            setLoading(false);
        }
    }, [bookId]);

    useEffect(() => { load(); }, [load]);

    const selectedPosition = useMemo(
        () => book?.positions.find(position => Number(position.id) === Number(selectedPositionId)) || null,
        [book, selectedPositionId],
    );
    const heldLeaves = useMemo(
        () => book?.positions.filter(position => position.status === "active" && position.state === "held" && position.is_leaf) || [],
        [book],
    );

    const mutate = async (request, successText, close = () => {}) => {
        setSaving(true);
        setMessage(null);
        try {
            await request();
            close();
            await load();
            setMessage({ type: "success", text: successText });
            return true;
        } catch (error) {
            if (error?.response?.data?.code === "membership_required") await load();
            setMessage({ type: error?.response?.data?.code === "membership_required" ? "warning" : "error", text: errorText(error, "操作失败") });
            return false;
        } finally {
            setSaving(false);
        }
    };

    const openTrade = (position, trade = null) => {
        setSelectedPositionId(position.id);
        setTradeDialog({ mode: trade ? "edit" : "add", trade, side: trade?.side || position.next_trade_side });
        setTradeForm(trade ? { price: trade.price, tradedAt: localDateTimeValue(new Date(trade.traded_at)), note: trade.note || "" } : initialTradeForm());
    };

    const saveTrade = () => {
        const tradedAt = toIsoDateTime(tradeForm.tradedAt);
        if (!tradedAt) return setMessage({ type: "error", text: "成交时间无效" });
        const payload = { price: tradeForm.price, tradedAt, note: tradeForm.note };
        return mutate(
            () => tradeDialog.mode === "add"
                ? api.addStockCostTrade(selectedPosition.id, { ...payload, side: tradeDialog.side })
                : api.updateStockCostTrade(selectedPosition.id, tradeDialog.trade.id, payload),
            tradeDialog.mode === "add" ? "交易已记录" : "交易已更新",
            () => setTradeDialog(null),
        );
    };

    const openPositionDialog = () => {
        setPositionForm(initialPositionForm(`仓位 ${(book?.positions.length || 0) + 1}`));
        setPositionOpen(true);
    };

    const createPosition = () => {
        const tradedAt = toIsoDateTime(positionForm.tradedAt);
        if (!tradedAt) return setMessage({ type: "error", text: "首次买入时间无效" });
        return mutate(
            () => api.createStockCostPosition(book.id, { ...positionForm, tradedAt }),
            "仓位已创建",
            () => { setPositionOpen(false); setPositionForm(initialPositionForm()); },
        );
    };

    const closePosition = () => {
        const payload = selectedPosition.state === "held"
            ? { price: closeForm.price, tradedAt: toIsoDateTime(closeForm.tradedAt), note: closeForm.note }
            : {};
        return mutate(() => api.closeStockCostPosition(selectedPosition.id, payload), "仓位已平仓", () => setCloseOpen(false));
    };

    const splitPosition = () => mutate(
        () => api.splitStockCostPosition(book.id, { sourcePositionId: Number(splitSourceId), branches: splitBranches }),
        "分仓已完成",
        () => { setSplitOpen(false); setSplitSourceId(""); },
    );

    const mergePositions = () => mutate(
        () => api.mergeStockCostPositions(book.id, { name: mergeName, sourcePositionIds: mergeIds }),
        "合仓已完成",
        () => setMergeOpen(false),
    );

    const operationCanUndo = operation => {
        if (operation.status !== "active") return false;
        const targetIds = book.lineage.filter(link => link.operation_id === operation.id).map(link => link.target_position_id);
        return targetIds.length > 0 && targetIds.every(id => {
            const position = book.positions.find(item => item.id === id);
            return position?.status === "active" && position.is_leaf && position.trades.length === 0;
        });
    };

    if (loading) return <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}><CircularProgress /></Box>;
    if (!book) return <Box sx={{ flex: 1, p: 4 }}><Alert severity="error">{message?.text || "股票账本不存在"}</Alert></Box>;

    const editable = !book.read_only && book.status === "active";
    const activePositions = book.positions.filter(position => position.status === "active");
    const historyPositions = book.positions.filter(position => position.status !== "active");

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#eef3f6", pb: 7 }}>
            <Box sx={{ color: "#fff", bgcolor: "#071d2b", borderBottom: "4px solid #15947c" }}>
                <Container maxWidth="lg" sx={{ py: { xs: 3, md: 4 } }}>
                    <Button color="inherit" startIcon={<ArrowBackIcon />} onClick={() => navigate("/investments/stock-cost")} sx={{ color: "#b9cbd3", mb: 1 }}>返回股票列表</Button>
                    <Stack direction={{ xs: "column", md: "row" }} alignItems={{ md: "flex-end" }} justifyContent="space-between" spacing={2.5}>
                        <Box><Stack direction="row" spacing={1} alignItems="center"><Chip size="small" label={MARKET_LABELS[book.market]} sx={{ bgcolor: "#163b49", color: "#bfe5db", fontWeight: 900 }} /><Typography sx={{ color: "#91aab5", fontWeight: 800 }}>{book.symbol} · {book.currency}</Typography></Stack><Typography component="h1" sx={{ mt: 0.7, fontSize: { xs: 30, md: 40 }, fontWeight: 950 }}>{book.name}</Typography></Box>
                        <Stack direction="row" flexWrap="wrap" gap={1}>
                            {editable && <Button variant="contained" startIcon={<AddIcon />} onClick={openPositionDialog} sx={{ bgcolor: "#d8a83e", color: "#172a31", "&:hover": { bgcolor: "#e3b851" } }}>新建仓位</Button>}
                            {!book.read_only && <Button variant="outlined" color="inherit" startIcon={book.status === "active" ? <ArchiveOutlinedIcon /> : <RestoreOutlinedIcon />} onClick={() => mutate(() => api.updateStockCostBook(book.id, { status: book.status === "active" ? "archived" : "active" }), book.status === "active" ? "股票已归档" : "股票已恢复")} sx={{ borderColor: "#55727e", color: "#c7d5db" }}>{book.status === "active" ? "归档" : "恢复"}</Button>}
                        </Stack>
                    </Stack>
                </Container>
            </Box>

            <Container maxWidth="lg" sx={{ mt: 2.5 }}>
                {message && <Alert severity={message.type} onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message.text}</Alert>}
                {book.read_only && <Alert icon={<LockOutlinedIcon />} severity="warning" sx={{ mb: 2 }}>当前会员状态仅允许查看历史，所有仓位记录和结算结果均已保留。</Alert>}
                {book.status === "archived" && <Alert severity="info" sx={{ mb: 2 }}>该股票已归档，恢复后才能继续记录。</Alert>}

                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))" }, gap: 1.5 }}>
                    <SummaryTile label="当前总持仓" value={`${formatDecimal(book.summary.total_quantity)} 股`} tone="green" />
                    <SummaryTile label="合并摊薄成本" value={formatMoney(book.summary.diluted_cost, book.currency)} tone="green" />
                    <SummaryTile label="持有 / 未买入" value={`${book.summary.held_position_count} / ${book.summary.not_bought_position_count}`} />
                    <SummaryTile label="已平仓利润" value={formatMoney(book.summary.closed_profit, book.currency)} tone="gold" />
                </Box>

                <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} justifyContent="space-between" spacing={1.5} sx={{ mt: 3, mb: 1.5 }}>
                    <Box><Typography sx={{ color: "#102735", fontSize: 22, fontWeight: 950 }}>当前仓位</Typography><Typography sx={{ mt: 0.25, color: "#718493", fontSize: 13 }}>每条分支保持固定数量，买入与卖出严格交替。</Typography></Box>
                    {editable && heldLeaves.length > 0 && <Stack direction="row" spacing={1}><Button variant="outlined" startIcon={<CallSplitOutlinedIcon />} onClick={() => { setSplitSourceId(heldLeaves[0].id); setSplitOpen(true); }}>分仓</Button><Button variant="outlined" startIcon={<CallMergeOutlinedIcon />} disabled={heldLeaves.length < 2} onClick={() => { setMergeIds([]); setMergeName(""); setMergeOpen(true); }}>合仓</Button></Stack>}
                </Stack>

                {activePositions.length === 0 ? <Paper elevation={0} sx={{ p: 5, textAlign: "center", border: "1px dashed #afc1cc" }}><TrendingUpOutlinedIcon sx={{ fontSize: 42, color: "#15947c" }} /><Typography sx={{ mt: 1, fontWeight: 900 }}>暂无当前仓位</Typography>{editable && <Button sx={{ mt: 1.5 }} onClick={openPositionDialog}>创建仓位</Button>}</Paper> : <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2,minmax(0,1fr))", lg: "repeat(3,minmax(0,1fr))" }, gap: 1.5 }}>{activePositions.map(position => <PositionCard key={position.id} position={position} currency={book.currency} onOpen={setSelectedPositionId} />)}</Box>}

                {book.operations.length > 0 && <Box sx={{ mt: 4 }}><Typography sx={{ color: "#102735", fontSize: 20, fontWeight: 950 }}>分支血缘</Typography><Stack spacing={1.25} sx={{ mt: 1.5 }}>{book.operations.map(operation => { const links = book.lineage.filter(link => link.operation_id === operation.id); return <Paper key={operation.id} elevation={0} sx={{ p: 2, border: "1px solid #d7e1e7", borderRadius: "8px", opacity: operation.status === "undone" ? 0.58 : 1 }}><Stack direction={{ xs: "column", md: "row" }} alignItems={{ md: "center" }} spacing={1.5}><Chip icon={operation.operation_type === "split" ? <CallSplitOutlinedIcon /> : <CallMergeOutlinedIcon />} label={operation.operation_type === "split" ? "分仓" : "合仓"} color={operation.status === "active" ? "success" : "default"} variant="outlined" /><Box sx={{ flex: 1 }}><Stack direction="row" flexWrap="wrap" alignItems="center" gap={0.75}>{links.length > 0 ? links.map(link => <Chip key={link.id} size="small" label={`${link.source_name} → ${link.target_name} · ${formatDecimal(link.transferred_quantity)} 股`} />) : <Typography color="text.secondary">该操作已撤销</Typography>}</Stack><Typography sx={{ mt: 0.6, color: "#82929d", fontSize: 12 }}>{new Date(operation.created_at).toLocaleString("zh-CN")}</Typography></Box>{editable && operationCanUndo(operation) && <Button startIcon={<ReplayOutlinedIcon />} onClick={() => setConfirmAction({ type: "undoOperation", operation })}>撤销</Button>}</Stack></Paper>; })}</Stack></Box>}

                {historyPositions.length > 0 && <Box sx={{ mt: 4 }}><Typography sx={{ color: "#102735", fontSize: 20, fontWeight: 950 }}>历史仓位</Typography><Box sx={{ mt: 1.5, display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3,minmax(0,1fr))" }, gap: 1.5 }}>{historyPositions.map(position => <PositionCard key={position.id} position={position} currency={book.currency} onOpen={setSelectedPositionId} />)}</Box></Box>}

                <Typography sx={{ mt: 4, color: "#82929d", fontSize: 12.5, textAlign: "center" }}>净成本 = 累计买入金额 − 累计卖出金额；本页面不连接券商或行情，不构成投资建议。</Typography>
            </Container>

            <Dialog open={Boolean(selectedPosition)} onClose={() => setSelectedPositionId(null)} fullWidth maxWidth="md">
                {selectedPosition && <><DialogTitle sx={{ fontWeight: 950 }}><Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}><Box>{selectedPosition.name}<Typography component="span" sx={{ ml: 1, color: "#82929d", fontSize: 13 }}>固定 {formatDecimal(selectedPosition.fixed_quantity)} 股</Typography></Box><Chip label={STATE_COPY[selectedPosition.state]?.label} color={STATE_COPY[selectedPosition.state]?.color} /></Stack></DialogTitle><DialogContent>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))" }, gap: 1.25, mt: 0.5 }}><SummaryTile label="当前数量" value={`${formatDecimal(selectedPosition.current_quantity)} 股`} /><SummaryTile label="摊薄成本" value={formatMoney(selectedPosition.diluted_cost, book.currency)} tone="green" /><SummaryTile label="净成本" value={formatMoney(selectedPosition.net_cost, book.currency)} /><SummaryTile label="利润率基数" value={formatMoney(selectedPosition.profit_rate_basis, book.currency)} tone="gold" /></Box>
                    {selectedPosition.state === "closed" && <Paper elevation={0} sx={{ mt: 2, p: 2.5, color: "#fff", background: "linear-gradient(120deg,#0b3345,#087463)", borderRadius: "8px" }}><Typography sx={{ color: "#bfe5db", fontSize: 12, fontWeight: 900 }}>FINAL SETTLEMENT</Typography><Stack direction={{ xs: "column", sm: "row" }} spacing={3} sx={{ mt: 1.2 }}><Box><Typography sx={{ color: "#b9d6d0", fontSize: 12 }}>最终利润</Typography><Typography sx={{ fontSize: 28, fontWeight: 950 }}>{formatMoney(selectedPosition.closed_profit, book.currency)}</Typography></Box><Box><Typography sx={{ color: "#b9d6d0", fontSize: 12 }}>利润率（首次买入基数）</Typography><Typography sx={{ fontSize: 28, fontWeight: 950 }}>{formatDecimal(selectedPosition.closed_profit_rate)}%</Typography></Box></Stack><Typography sx={{ mt: 1.5, color: "#b9d6d0", fontSize: 12 }}>累计买入 {formatMoney(selectedPosition.total_buy, book.currency)} · 累计卖出 {formatMoney(selectedPosition.total_sell, book.currency)}</Typography></Paper>}
                    {editable && selectedPosition.status === "active" && selectedPosition.is_leaf && <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 2 }}><Button variant="contained" startIcon={<SwapVertOutlinedIcon />} onClick={() => openTrade(selectedPosition)}>{selectedPosition.next_trade_side === "buy" ? "录入买入" : "录入卖出"}</Button><Button variant="outlined" onClick={() => { setCloseForm(initialTradeForm()); setCloseOpen(true); }}>平仓结算</Button>{selectedPosition.state === "held" && <Button variant="outlined" startIcon={<CallSplitOutlinedIcon />} onClick={() => { setSplitSourceId(selectedPosition.id); setSplitOpen(true); }}>分仓</Button>}{!selectedPosition.created_from_operation_id && selectedPosition.trades.length === 1 && <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={() => setConfirmAction({ type: "deletePosition", position: selectedPosition })}>删除仓位</Button>}</Stack>}
                    {editable && selectedPosition.status === "closed" && <Button sx={{ mt: 2 }} startIcon={<ReplayOutlinedIcon />} onClick={() => setConfirmAction({ type: "reopen", position: selectedPosition })}>撤销平仓</Button>}
                    <Divider sx={{ my: 2.5 }} /><Typography sx={{ color: "#102735", fontWeight: 950 }}>交易时间线</Typography><Stack spacing={1} sx={{ mt: 1.25 }}>{selectedPosition.trades.length === 0 ? <Typography color="text.secondary">该分支承接上游成本，尚无新的买卖记录。</Typography> : selectedPosition.trades.map((trade, index) => <Paper key={trade.id} elevation={0} sx={{ p: 1.5, border: "1px solid #e0e7eb", borderRadius: "8px" }}><Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} spacing={1.5}><Chip size="small" label={trade.side === "buy" ? "买入" : "卖出"} color={trade.side === "buy" ? "error" : "success"} /><Box sx={{ flex: 1 }}><Typography sx={{ fontWeight: 900 }}>{formatDecimal(trade.quantity)} 股 × {formatMoney(trade.price, book.currency)} = {formatMoney(trade.amount, book.currency)}</Typography><Typography sx={{ mt: 0.2, color: "#82929d", fontSize: 12 }}>{new Date(trade.traded_at).toLocaleString("zh-CN")}{trade.note ? ` · ${trade.note}` : ""}{trade.entry_source === "close" ? " · 平仓生成" : ""}</Typography></Box>{editable && selectedPosition.status === "active" && selectedPosition.is_leaf && <Stack direction="row"><Button size="small" startIcon={<EditOutlinedIcon />} onClick={() => openTrade(selectedPosition, trade)}>编辑</Button>{index === selectedPosition.trades.length - 1 && selectedPosition.trades.length > 1 && <Button size="small" color="error" onClick={() => setConfirmAction({ type: "deleteTrade", position: selectedPosition, trade })}>删除</Button>}</Stack>}</Stack></Paper>)}</Stack>
                </DialogContent><DialogActions><Button onClick={() => setSelectedPositionId(null)}>关闭</Button></DialogActions></>}
            </Dialog>

            <Dialog open={positionOpen} onClose={() => !saving && setPositionOpen(false)} fullWidth maxWidth="sm"><DialogTitle sx={{ fontWeight: 950 }}>新建固定仓位</DialogTitle><DialogContent><Stack spacing={2} sx={{ mt: 1 }}><TextField label="仓位名称" value={positionForm.name} onChange={event => setPositionForm({ ...positionForm, name: event.target.value })} helperText="已自动生成默认名称，也可以自行修改" /><TextField label="固定数量" value={positionForm.quantity} onChange={event => setPositionForm({ ...positionForm, quantity: event.target.value })} inputProps={{ inputMode: "decimal" }} helperText="后续每次买卖均使用这一数量" /><TextField label={`首次买入价格（${book.currency}）`} value={positionForm.firstBuyPrice} onChange={event => setPositionForm({ ...positionForm, firstBuyPrice: event.target.value })} inputProps={{ inputMode: "decimal" }} /><TextField label="成交时间" type="datetime-local" value={positionForm.tradedAt} onChange={event => setPositionForm({ ...positionForm, tradedAt: event.target.value })} InputLabelProps={{ shrink: true }} /><TextField label="备注（可选）" value={positionForm.note} onChange={event => setPositionForm({ ...positionForm, note: event.target.value })} multiline minRows={2} /></Stack></DialogContent><DialogActions><Button onClick={() => setPositionOpen(false)}>取消</Button><Button variant="contained" disabled={saving || !positionForm.quantity || !positionForm.firstBuyPrice} onClick={createPosition}>创建并买入</Button></DialogActions></Dialog>

            <Dialog open={Boolean(tradeDialog)} onClose={() => !saving && setTradeDialog(null)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 950 }}>{tradeDialog?.mode === "edit" ? "编辑交易" : `录入${tradeDialog?.side === "buy" ? "买入" : "卖出"}`}</DialogTitle><DialogContent><Stack spacing={2} sx={{ mt: 1 }}><TextField label={`成交价格（${book.currency}）`} value={tradeForm.price} onChange={event => setTradeForm({ ...tradeForm, price: event.target.value })} inputProps={{ inputMode: "decimal" }} /><TextField label="成交时间" type="datetime-local" value={tradeForm.tradedAt} onChange={event => setTradeForm({ ...tradeForm, tradedAt: event.target.value })} InputLabelProps={{ shrink: true }} /><TextField label="备注（可选）" value={tradeForm.note} onChange={event => setTradeForm({ ...tradeForm, note: event.target.value })} multiline minRows={2} /></Stack></DialogContent><DialogActions><Button onClick={() => setTradeDialog(null)}>取消</Button><Button variant="contained" disabled={saving || !tradeForm.price} onClick={saveTrade}>保存</Button></DialogActions></Dialog>

            <Dialog open={closeOpen} onClose={() => !saving && setCloseOpen(false)} fullWidth maxWidth="xs"><DialogTitle sx={{ fontWeight: 950 }}>平仓结算</DialogTitle><DialogContent><Typography color="text.secondary">{selectedPosition?.state === "held" ? "录入最终整仓卖出价格后完成结算。" : "当前仓位未买入，将直接冻结现有利润。"}</Typography>{selectedPosition?.state === "held" && <Stack spacing={2} sx={{ mt: 2 }}><TextField label={`最终卖出价格（${book.currency}）`} value={closeForm.price} onChange={event => setCloseForm({ ...closeForm, price: event.target.value })} /><TextField label="成交时间" type="datetime-local" value={closeForm.tradedAt} onChange={event => setCloseForm({ ...closeForm, tradedAt: event.target.value })} InputLabelProps={{ shrink: true }} /><TextField label="备注（可选）" value={closeForm.note} onChange={event => setCloseForm({ ...closeForm, note: event.target.value })} /></Stack>}</DialogContent><DialogActions><Button onClick={() => setCloseOpen(false)}>取消</Button><Button color="success" variant="contained" disabled={saving || (selectedPosition?.state === "held" && !closeForm.price)} onClick={closePosition}>确认平仓</Button></DialogActions></Dialog>

            <Dialog open={splitOpen} onClose={() => !saving && setSplitOpen(false)} fullWidth maxWidth="sm"><DialogTitle sx={{ fontWeight: 950 }}>分仓</DialogTitle><DialogContent><Stack spacing={2} sx={{ mt: 1 }}><FormControl><InputLabel>来源仓位</InputLabel><Select label="来源仓位" value={splitSourceId} onChange={event => setSplitSourceId(event.target.value)}>{heldLeaves.map(position => <MenuItem key={position.id} value={position.id}>{position.name} · {formatDecimal(position.fixed_quantity)} 股</MenuItem>)}</Select></FormControl>{splitBranches.map((branch, index) => <Stack key={index} direction={{ xs: "column", sm: "row" }} spacing={1}><TextField fullWidth label={`分支 ${index + 1} 名称`} value={branch.name} onChange={event => setSplitBranches(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} /><TextField fullWidth label="数量" value={branch.quantity} onChange={event => setSplitBranches(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} />{splitBranches.length > 2 && <Button color="error" onClick={() => setSplitBranches(current => current.filter((_, itemIndex) => itemIndex !== index))}><CloseOutlinedIcon /></Button>}</Stack>)}<Button startIcon={<AddIcon />} onClick={() => setSplitBranches(current => [...current, { name: `分支 ${current.length + 1}`, quantity: "" }])}>新增分支</Button><Alert severity="info">所有分支数量之和必须等于来源仓位数量，净成本和利润率基数会按数量比例分配。</Alert></Stack></DialogContent><DialogActions><Button onClick={() => setSplitOpen(false)}>取消</Button><Button variant="contained" disabled={saving || !splitSourceId || splitBranches.some(branch => !branch.name || !branch.quantity)} onClick={splitPosition}>确认分仓</Button></DialogActions></Dialog>

            <Dialog open={mergeOpen} onClose={() => !saving && setMergeOpen(false)} fullWidth maxWidth="sm"><DialogTitle sx={{ fontWeight: 950 }}>合并仓位</DialogTitle><DialogContent><Stack spacing={1.5} sx={{ mt: 1 }}><TextField label="合仓后名称" value={mergeName} onChange={event => setMergeName(event.target.value)} />{heldLeaves.map(position => <FormControlLabel key={position.id} control={<Checkbox checked={mergeIds.includes(position.id)} onChange={event => setMergeIds(current => event.target.checked ? [...current, position.id] : current.filter(id => id !== position.id))} />} label={`${position.name} · ${formatDecimal(position.fixed_quantity)} 股 · 成本 ${formatMoney(position.diluted_cost, book.currency)}`} />)}<Alert severity="info">合仓后来源分支转为只读历史，新分支承接全部数量、净成本和利润率基数。</Alert></Stack></DialogContent><DialogActions><Button onClick={() => setMergeOpen(false)}>取消</Button><Button variant="contained" disabled={saving || !mergeName.trim() || mergeIds.length < 2} onClick={mergePositions}>确认合仓</Button></DialogActions></Dialog>

            <Dialog open={Boolean(confirmAction)} onClose={() => !saving && setConfirmAction(null)}><DialogTitle sx={{ fontWeight: 950 }}>{({ deletePosition: "删除仓位", deleteTrade: "删除交易", reopen: "撤销平仓", undoOperation: "撤销分合仓" })[confirmAction?.type]}</DialogTitle><DialogContent><Typography color="text.secondary">{confirmAction?.type === "deletePosition" ? "该仓位及首次买入记录将被删除，确认继续吗？" : confirmAction?.type === "deleteTrade" ? "仅最后一笔交易可以删除，删除后仓位状态和成本会重新计算。" : confirmAction?.type === "reopen" ? "仓位将恢复到平仓前状态；由平仓生成的最后卖出记录会一并移除。" : "空目标分支会被删除，来源仓位恢复为可操作状态。"}</Typography></DialogContent><DialogActions><Button onClick={() => setConfirmAction(null)}>取消</Button><Button color={confirmAction?.type?.startsWith("delete") ? "error" : "primary"} variant="contained" disabled={saving} onClick={() => { const action = confirmAction; if (action.type === "deletePosition") mutate(() => api.deleteStockCostPosition(action.position.id), "仓位已删除", () => { setConfirmAction(null); setSelectedPositionId(null); }); if (action.type === "deleteTrade") mutate(() => api.deleteStockCostTrade(action.position.id, action.trade.id), "最后一笔交易已删除", () => setConfirmAction(null)); if (action.type === "reopen") mutate(() => api.reopenStockCostPosition(action.position.id), "平仓已撤销", () => setConfirmAction(null)); if (action.type === "undoOperation") mutate(() => api.undoStockCostOperation(book.id, action.operation.id), "分合仓操作已撤销", () => setConfirmAction(null)); }}>确认</Button></DialogActions></Dialog>
        </Box>
    );
}
