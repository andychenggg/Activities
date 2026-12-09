import { useCallback, useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    InputLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tab,
    Tabs,
    TextField,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArchiveOutlinedIcon from "@mui/icons-material/ArchiveOutlined";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import ManageSearchOutlinedIcon from "@mui/icons-material/ManageSearchOutlined";
import RestoreOutlinedIcon from "@mui/icons-material/RestoreOutlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import { formatDecimal, formatMoney, MARKET_CURRENCIES, MARKET_LABELS } from "../utils/stockCost";
import SiteFooter from "../components/SiteFooter";

const emptyForm = { market: "CN", symbol: "", name: "", currency: "CNY" };
const errorText = (error, fallback) => error?.response?.data?.error || fallback;

function Metric({ label, value, accent = "#d6e5f1" }) {
    return (
        <Box sx={{ pl: 1.5, borderLeft: `3px solid ${accent}`, minWidth: 0 }}>
            <Typography sx={{ color: "#6f8294", fontSize: 11.5, fontWeight: 800, letterSpacing: 0.3 }}>{label}</Typography>
            <Typography noWrap sx={{ mt: 0.35, color: "#122636", fontSize: 16, fontWeight: 900 }}>{value}</Typography>
        </Box>
    );
}

export default function StockCostHome() {
    const navigate = useNavigate();
    const [books, setBooks] = useState([]);
    const [readOnly, setReadOnly] = useState(false);
    const [view, setView] = useState("active");
    const [query, setQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState(null);

    const load = useCallback(async (search) => {
        try {
            const { data } = await api.getStockCostBooks(search.trim());
            setBooks(data.items);
            setReadOnly(Boolean(data.read_only));
        } catch (error) {
            setMessage({ type: "error", text: errorText(error, "股票账本加载失败") });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(""); }, [load]);

    const visibleBooks = useMemo(() => books.filter(book => book.status === view), [books, view]);

    const createBook = async () => {
        setSaving(true);
        setMessage(null);
        try {
            const { data } = await api.createStockCostBook(form);
            setDialogOpen(false);
            setForm(emptyForm);
            navigate(`/investments/stock-cost/${data.id}`);
        } catch (error) {
            if (error?.response?.data?.code === "membership_required") setReadOnly(true);
            setMessage({ type: "error", text: errorText(error, "股票账本创建失败") });
        } finally {
            setSaving(false);
        }
    };

    const toggleArchive = async (event, book) => {
        event.stopPropagation();
        try {
            await api.updateStockCostBook(book.id, { status: book.status === "active" ? "archived" : "active" });
            await load(query);
        } catch (error) {
            if (error?.response?.data?.code === "membership_required") setReadOnly(true);
            setMessage({ type: "error", text: errorText(error, "股票状态更新失败") });
        }
    };

    return (
        <Box sx={{ flex: 1, overflowY: "auto", bgcolor: "#eef3f6", pb: 7 }}>
            <Box sx={{ color: "#fff", background: "linear-gradient(120deg, #071d2b 0%, #0b3445 58%, #0a594f 100%)", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
                <Container maxWidth="lg" sx={{ py: { xs: 4, md: 5.5 } }}>
                    <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "flex-end" }} spacing={3}>
                        <Box>
                            <Stack direction="row" alignItems="center" spacing={1}>
                                <Typography sx={{ color: "#69d1b9", fontSize: 12, fontWeight: 900, letterSpacing: 1.6 }}>POSITION LEDGER</Typography>
                                <Chip size="small" icon={<WorkspacePremiumOutlinedIcon />} label="会员专属" sx={{ color: "#ffe7a2", bgcolor: "rgba(207,158,54,0.16)", border: "1px solid rgba(244,199,96,0.42)", fontWeight: 900, "& .MuiChip-icon": { color: "#f0c55b" } }} />
                            </Stack>
                            <Typography component="h1" sx={{ mt: 1.2, fontSize: { xs: 30, md: 40 }, fontWeight: 950, letterSpacing: -1 }}>股票仓位成本分析</Typography>
                            <Typography sx={{ mt: 1, color: "#b6c9d2", maxWidth: 660, lineHeight: 1.7 }}>以固定仓位记录每次整仓买卖，让正 T、倒 T、分仓与合仓后的真实摊薄成本始终可追溯。</Typography>
                        </Box>
                        {!readOnly && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialogOpen(true)} sx={{ bgcolor: "#d8a83e", color: "#1f2b2d", px: 2.5, "&:hover": { bgcolor: "#e5ba58" } }}>新建股票账本</Button>}
                    </Stack>
                </Container>
            </Box>

            <Container maxWidth="lg" sx={{ mt: 3 }}>
                {message && <Alert severity={message.type} sx={{ mb: 2 }}>{message.text}</Alert>}
                {readOnly && (
                    <Alert icon={<LockOutlinedIcon />} severity="warning" sx={{ mb: 2.5, border: "1px solid #e8c96f" }}>
                        当前为只读模式。有效会员可以新建股票、录入交易以及执行分仓、合仓和平仓。
                    </Alert>
                )}
                <Paper elevation={0} sx={{ p: 1.25, border: "1px solid #d7e1e7", borderRadius: "8px" }}>
                    <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems={{ md: "center" }}>
                        <Tabs value={view} onChange={(_, value) => setView(value)} sx={{ minHeight: 46 }}>
                            <Tab value="active" label={`使用中 ${books.filter(book => book.status === "active").length}`} />
                            <Tab value="archived" label={`已归档 ${books.filter(book => book.status === "archived").length}`} />
                        </Tabs>
                        <Box sx={{ flex: 1 }} />
                        <TextField size="small" label="股票名称或代码" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => event.key === "Enter" && load(query)} />
                        <Button variant="outlined" startIcon={<ManageSearchOutlinedIcon />} onClick={() => load(query)}>搜索</Button>
                    </Stack>
                </Paper>

                {loading ? (
                    <Box sx={{ py: 12, textAlign: "center" }}><CircularProgress /></Box>
                ) : visibleBooks.length === 0 ? (
                    <Paper elevation={0} sx={{ mt: 2.5, py: 10, px: 3, textAlign: "center", border: "1px dashed #afc1cc", borderRadius: "8px", bgcolor: "rgba(255,255,255,0.7)" }}>
                        {readOnly ? <LockOutlinedIcon sx={{ fontSize: 46, color: "#b18325" }} /> : <ShowChartOutlinedIcon sx={{ fontSize: 46, color: "#167a69" }} />}
                        <Typography sx={{ mt: 1.5, color: "#122636", fontSize: 20, fontWeight: 950 }}>{readOnly ? "会员专属成本账本" : view === "archived" ? "暂无已归档股票" : "创建第一只股票"}</Typography>
                        <Typography sx={{ mt: 0.75, color: "#6f8294" }}>{readOnly ? "开通有效会员后可建立仓位并开始记录；已有数据会永久保留为只读。" : "每只股票可以建立多个独立固定仓位。"}</Typography>
                        {!readOnly && view === "active" && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialogOpen(true)} sx={{ mt: 2.5 }}>新建股票账本</Button>}
                    </Paper>
                ) : (
                    <Box sx={{ mt: 2.5, display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0,1fr))" }, gap: 2 }}>
                        {visibleBooks.map(book => (
                            <Paper
                                key={book.id}
                                component="button"
                                type="button"
                                onClick={() => navigate(`/investments/stock-cost/${book.id}`)}
                                elevation={0}
                                sx={{ p: 0, overflow: "hidden", border: "1px solid #d7e1e7", borderRadius: "8px", bgcolor: "#fff", textAlign: "left", color: "inherit", font: "inherit", cursor: "pointer", transition: "transform 160ms ease, box-shadow 160ms ease", "&:hover": { transform: "translateY(-2px)", boxShadow: "0 16px 34px rgba(7,29,43,0.11)" } }}
                            >
                                <Box sx={{ px: 2.5, py: 2, color: "#fff", bgcolor: "#0b2b3a", borderBottom: "3px solid #1fa187" }}>
                                    <Stack direction="row" justifyContent="space-between" spacing={2}>
                                        <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: 21, fontWeight: 950 }}>{book.name}</Typography><Typography sx={{ mt: 0.25, color: "#acc1ca", fontSize: 13 }}>{MARKET_LABELS[book.market]} · {book.symbol} · {book.currency}</Typography></Box>
                                        <Button size="small" color="inherit" startIcon={book.status === "active" ? <ArchiveOutlinedIcon /> : <RestoreOutlinedIcon />} disabled={readOnly} onClick={event => toggleArchive(event, book)} sx={{ alignSelf: "flex-start", color: "#d4e2e7" }}>{book.status === "active" ? "归档" : "恢复"}</Button>
                                    </Stack>
                                </Box>
                                <Box sx={{ p: 2.5, display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 2 }}>
                                    <Metric label="总持仓" value={`${formatDecimal(book.summary.total_quantity)} 股`} accent="#1fa187" />
                                    <Metric label="合并摊薄成本" value={formatMoney(book.summary.diluted_cost, book.currency)} accent="#1fa187" />
                                    <Metric label="持有 / 未买入" value={`${book.summary.held_position_count} / ${book.summary.not_bought_position_count}`} />
                                    <Metric label="已平仓利润" value={formatMoney(book.summary.closed_profit, book.currency)} accent="#d8a83e" />
                                </Box>
                                <Stack direction="row" alignItems="center" justifyContent="flex-end" spacing={0.5} sx={{ px: 2.5, pb: 2, color: "#0a6d5e" }}><Typography sx={{ fontSize: 13, fontWeight: 900 }}>查看仓位</Typography><ArrowForwardIcon fontSize="small" /></Stack>
                            </Paper>
                        ))}
                    </Box>
                )}

                <Typography sx={{ mt: 3, color: "#83939f", fontSize: 12.5, textAlign: "center" }}>仅用于手工成本记录，不连接券商或实时行情，不构成投资建议。</Typography>
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog open={dialogOpen} onClose={() => !saving && setDialogOpen(false)} fullWidth maxWidth="sm">
                <DialogTitle sx={{ fontWeight: 950 }}>新建股票账本</DialogTitle>
                <DialogContent><Stack spacing={2} sx={{ mt: 1 }}>
                    <FormControl fullWidth><InputLabel>市场</InputLabel><Select label="市场" value={form.market} onChange={event => { const market = event.target.value; setForm(current => ({ ...current, market, currency: MARKET_CURRENCIES[market] })); }}>{Object.entries(MARKET_LABELS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}</Select></FormControl>
                    <TextField label="股票代码" value={form.symbol} onChange={event => setForm({ ...form, symbol: event.target.value.toUpperCase() })} helperText="例如 600519、00700、AAPL" />
                    <TextField label="股票名称（可选）" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} helperText="不填写时默认使用股票代码" />
                    <TextField label="币种" value={form.currency} onChange={event => setForm({ ...form, currency: event.target.value.toUpperCase() })} inputProps={{ maxLength: 3 }} helperText="三位大写币种代码" />
                </Stack></DialogContent>
                <DialogActions><Button onClick={() => setDialogOpen(false)} disabled={saving}>取消</Button><Button variant="contained" onClick={createBook} disabled={saving || !form.symbol.trim() || form.currency.length !== 3}>{saving ? "创建中" : "创建"}</Button></DialogActions>
            </Dialog>
        </Box>
    );
}
