import { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Container,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    IconButton,
    InputAdornment,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import SearchIcon from "@mui/icons-material/Search";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { useNavigate } from "react-router-dom";
import { api } from "../api/api";
import AccountingGuide from "../components/accounting/AccountingGuide";
import SiteFooter from "../components/SiteFooter";
import { createSampleActivity } from "../utils/accountingSample";

const GUIDE_COLLAPSED_KEY = "scorehub.accounting.guideCollapsed";

// 返回用户上次的选择；没选过时返回 null，由"是否已有活动"决定默认展开与否。
const readGuidePref = () => {
    try {
        const value = window.localStorage.getItem(GUIDE_COLLAPSED_KEY);
        if (value === "1") return false;
        if (value === "0") return true;
        return null;
    } catch {
        return null;
    }
};

const formatDate = (value) => {
    if (!value) return "暂无记录";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("zh-CN", {
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(date);
};

export default function AccountingHome() {
    const navigate = useNavigate();
    const [activities, setActivities] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [query, setQuery] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [newName, setNewName] = useState("");
    const [createLoading, setCreateLoading] = useState(false);
    const [createError, setCreateError] = useState("");
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleteLoading, setDeleteLoading] = useState(false);
    const [guidePref, setGuidePref] = useState(readGuidePref);
    const [sampleLoading, setSampleLoading] = useState(false);

    const toggleGuide = () => {
        const next = !guideOpen;
        setGuidePref(next);
        try {
            window.localStorage.setItem(GUIDE_COLLAPSED_KEY, next ? "0" : "1");
        } catch {
            // 存储不可用时只影响"记住折叠状态"
        }
    };

    const createSample = async () => {
        if (sampleLoading) return;
        setSampleLoading(true);
        setError("");
        try {
            const activityId = await createSampleActivity();
            navigate(`/accounting/activities/${activityId}`);
        } catch {
            setError("示例账本生成失败，请稍后重试。");
            setSampleLoading(false);
        }
    };

    const loadActivities = async () => {
        setError("");
        try {
            const { data } = await api.getActivities();
            setActivities(data);
        } catch {
            setError("活动列表加载失败，请稍后重试。");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        let active = true;
        api.getActivities()
            .then(({ data }) => {
                if (active) setActivities(data);
            })
            .catch(() => {
                if (active) setError("活动列表加载失败，请稍后重试。");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, []);

    const visibleActivities = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return activities;
        return activities.filter((activity) => activity.name.toLowerCase().includes(normalized));
    }, [activities, query]);

    const guideOpen = guidePref ?? (!loading && activities.length === 0);

    const totalPeople = activities.reduce((total, activity) => total + Number(activity.num_people || 0), 0);

    const openCreateDialog = () => {
        setNewName("");
        setCreateError("");
        setCreateOpen(true);
    };

    const createActivity = async () => {
        const name = newName.trim();
        if (!name || createLoading) return;

        setCreateLoading(true);
        setCreateError("");
        try {
            const { data } = await api.createActivity(name, 0);
            setCreateOpen(false);
            navigate(`/accounting/activities/${data.id}`);
        } catch {
            setCreateError("创建活动失败，请稍后重试。");
        } finally {
            setCreateLoading(false);
        }
    };

    const deleteActivity = async () => {
        if (!deleteTarget || deleteLoading) return;

        setDeleteLoading(true);
        setError("");
        try {
            await api.deleteActivity(deleteTarget.id);
            setDeleteTarget(null);
            await loadActivities();
        } catch {
            setError("删除活动失败，请稍后重试。");
        } finally {
            setDeleteLoading(false);
        }
    };

    return (
        <Box
            sx={{
                flex: 1,
                overflowY: "auto",
                bgcolor: "#f6f8fb",
                backgroundImage: "linear-gradient(180deg, rgba(232,243,255,0.9), rgba(246,248,251,0.4) 300px)",
                py: { xs: 3, md: 5 },
            }}
        >
            <Container maxWidth="lg">
                <Stack
                    direction={{ xs: "column", sm: "row" }}
                    alignItems={{ xs: "stretch", sm: "flex-end" }}
                    justifyContent="space-between"
                    spacing={2}
                    sx={{ mb: 3 }}
                >
                    <Box>
                        <Typography sx={{ color: "#177dff", fontSize: 13, fontWeight: 800, mb: 0.75 }}>
                            ACCOUNTING
                        </Typography>
                        <Typography component="h1" variant="h4" sx={{ color: "#102033", fontWeight: 900 }}>
                            活动算账
                        </Typography>
                        <Typography sx={{ mt: 1, color: "#66758a", maxWidth: 620 }}>
                            多人一起花钱，记下谁付了多少，自动算出谁该转给谁、转多少。
                        </Typography>
                    </Box>
                    <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={openCreateDialog}
                        sx={{ alignSelf: { xs: "stretch", sm: "auto" }, px: 2.5, py: 1.15 }}
                    >
                        创建活动
                    </Button>
                </Stack>

                <Paper
                    elevation={0}
                    sx={{
                        mb: 3,
                        px: { xs: 2, md: 3 },
                        py: 2,
                        borderRadius: "8px",
                        border: "1px solid #dfe7f0",
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: { xs: 2, md: 4 },
                    }}
                >
                    <Stack direction="row" alignItems="center" spacing={1.25}>
                        <ReceiptLongOutlinedIcon sx={{ color: "#177dff" }} />
                        <Box>
                            <Typography sx={{ fontSize: 12, color: "#8491a3", fontWeight: 700 }}>活动总数</Typography>
                            <Typography sx={{ fontSize: 20, color: "#102033", fontWeight: 900 }}>{activities.length}</Typography>
                        </Box>
                    </Stack>
                    <Stack direction="row" alignItems="center" spacing={1.25}>
                        <GroupsOutlinedIcon sx={{ color: "#0d9488" }} />
                        <Box>
                            <Typography sx={{ fontSize: 12, color: "#8491a3", fontWeight: 700 }}>累计参与人次</Typography>
                            <Typography sx={{ fontSize: 20, color: "#102033", fontWeight: 900 }}>{totalPeople}</Typography>
                        </Box>
                    </Stack>
                    <TextField
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="搜索活动"
                        size="small"
                        sx={{ ml: { md: "auto" }, width: { xs: "100%", sm: 280 } }}
                        InputProps={{
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchIcon color="action" />
                                </InputAdornment>
                            ),
                        }}
                    />
                </Paper>

                <AccountingGuide
                    open={guideOpen}
                    onToggle={toggleGuide}
                    onCreateSample={createSample}
                    sampleLoading={sampleLoading}
                />

                {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}

                {loading ? (
                    <Box sx={{ minHeight: 260, display: "grid", placeItems: "center" }}>
                        <CircularProgress />
                    </Box>
                ) : visibleActivities.length > 0 ? (
                    <Box
                        sx={{
                            display: "grid",
                            gridTemplateColumns: {
                                xs: "minmax(0, 1fr)",
                                md: "repeat(2, minmax(0, 1fr))",
                                lg: "repeat(3, minmax(0, 1fr))",
                            },
                            gap: 2,
                        }}
                    >
                        {visibleActivities.map((activity) => (
                            <Paper
                                key={activity.id}
                                elevation={0}
                                sx={{
                                    position: "relative",
                                    minHeight: 190,
                                    borderRadius: "8px",
                                    border: "1px solid #dfe7f0",
                                    bgcolor: "#ffffff",
                                    overflow: "hidden",
                                    transition: "border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease",
                                    "&:hover": {
                                        borderColor: "#9fc8ff",
                                        boxShadow: "0 16px 34px rgba(15,61,138,0.11)",
                                        transform: "translateY(-2px)",
                                    },
                                }}
                            >
                                <Box
                                    component="button"
                                    type="button"
                                    onClick={() => navigate(`/accounting/activities/${activity.id}`)}
                                    sx={{
                                        width: "100%",
                                        height: "100%",
                                        minHeight: 190,
                                        p: 2.5,
                                        pr: 7,
                                        border: 0,
                                        bgcolor: "transparent",
                                        color: "inherit",
                                        font: "inherit",
                                        textAlign: "left",
                                        cursor: "pointer",
                                        display: "flex",
                                        flexDirection: "column",
                                        "&:focus-visible": { outline: "3px solid #c9e0ff", outlineOffset: -3 },
                                    }}
                                >
                                    <Box
                                        sx={{
                                            width: 44,
                                            height: 44,
                                            borderRadius: "8px",
                                            display: "grid",
                                            placeItems: "center",
                                            bgcolor: "#eaf3ff",
                                            color: "#177dff",
                                        }}
                                    >
                                        <ReceiptLongOutlinedIcon />
                                    </Box>
                                    <Typography component="h2" sx={{ mt: 2, fontSize: 19, fontWeight: 900, color: "#102033", wordBreak: "break-word" }}>
                                        {activity.name}
                                    </Typography>
                                    <Stack direction="row" flexWrap="wrap" gap={1.5} sx={{ mt: 1.5, color: "#66758a" }}>
                                        <Stack direction="row" alignItems="center" spacing={0.6}>
                                            <GroupsOutlinedIcon sx={{ fontSize: 18 }} />
                                            <Typography sx={{ fontSize: 13 }}>人数：{activity.num_people}</Typography>
                                        </Stack>
                                        <Stack direction="row" alignItems="center" spacing={0.6}>
                                            <CalendarMonthOutlinedIcon sx={{ fontSize: 18 }} />
                                            <Typography sx={{ fontSize: 13 }}>{formatDate(activity.updated_at || activity.created_at)}</Typography>
                                        </Stack>
                                    </Stack>
                                    <Stack direction="row" alignItems="center" spacing={0.5} sx={{ mt: "auto", pt: 2, color: "#177dff" }}>
                                        <Typography sx={{ fontSize: 14, fontWeight: 800 }}>打开活动</Typography>
                                        <ArrowForwardIcon fontSize="small" />
                                    </Stack>
                                </Box>

                                <Tooltip title="删除活动">
                                    <IconButton
                                        aria-label={`删除活动 ${activity.name}`}
                                        onClick={() => setDeleteTarget(activity)}
                                        sx={{
                                            position: "absolute",
                                            top: 14,
                                            right: 14,
                                            color: "#c5535d",
                                            "&:hover": { bgcolor: "#fff0f1" },
                                        }}
                                    >
                                        <DeleteOutlineIcon />
                                    </IconButton>
                                </Tooltip>
                            </Paper>
                        ))}
                    </Box>
                ) : (
                    <Paper
                        elevation={0}
                        sx={{
                            minHeight: 300,
                            borderRadius: "8px",
                            border: "1px dashed #cbd8e7",
                            display: "grid",
                            placeItems: "center",
                            textAlign: "center",
                            p: 3,
                        }}
                    >
                        <Box>
                            <ReceiptLongOutlinedIcon sx={{ fontSize: 42, color: "#93a3b7" }} />
                            <Typography sx={{ mt: 1.5, fontSize: 19, fontWeight: 900, color: "#33445a" }}>
                                {query ? "没有匹配的活动" : "还没有活动账本"}
                            </Typography>
                            <Typography sx={{ mt: 0.75, color: "#8491a3" }}>
                                {query ? "尝试使用其他关键词。" : "第一次用？先生成示例账本看看效果，或直接创建自己的活动。"}
                            </Typography>
                            {!query && (
                                <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} justifyContent="center" sx={{ mt: 2.5 }}>
                                    <Button variant="outlined" startIcon={<ScienceOutlinedIcon />} onClick={createSample} disabled={sampleLoading}>
                                        {sampleLoading ? "正在生成示例" : "生成示例账本"}
                                    </Button>
                                    <Button variant="contained" startIcon={<AddIcon />} onClick={openCreateDialog}>
                                        创建活动
                                    </Button>
                                </Stack>
                            )}
                        </Box>
                    </Paper>
                )}
                <SiteFooter sx={{ mt: 4 }} />
            </Container>

            <Dialog open={createOpen} onClose={() => !createLoading && setCreateOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 900 }}>创建新活动</DialogTitle>
                <DialogContent>
                    <DialogContentText sx={{ mb: 2 }}>
                        起个好认的名字，比如“五一自驾游”“周五聚餐”。创建后直接进入账本，下一步添加参与的人。
                    </DialogContentText>
                    {createError && <Alert severity="error" sx={{ mb: 2 }}>{createError}</Alert>}
                    <TextField
                        autoFocus
                        fullWidth
                        label="活动名称"
                        value={newName}
                        onChange={(event) => setNewName(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") createActivity();
                        }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button color="inherit" disabled={createLoading} onClick={() => setCreateOpen(false)}>取消</Button>
                    <Button variant="contained" disabled={!newName.trim() || createLoading} onClick={createActivity}>
                        {createLoading ? "创建中" : "创建并进入"}
                    </Button>
                </DialogActions>
            </Dialog>

            <Dialog open={Boolean(deleteTarget)} onClose={() => !deleteLoading && setDeleteTarget(null)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, fontWeight: 900 }}>
                    <WarningAmberIcon color="warning" />
                    删除活动
                </DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        确定删除“{deleteTarget?.name}”吗？该活动下的人员、支出和分享数据将无法恢复。
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button color="inherit" disabled={deleteLoading} onClick={() => setDeleteTarget(null)}>取消</Button>
                    <Button color="error" variant="contained" disabled={deleteLoading} onClick={deleteActivity}>
                        {deleteLoading ? "删除中" : "确认删除"}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
