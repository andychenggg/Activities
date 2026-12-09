import { useCallback, useEffect, useState } from "react";
import { api } from "../api/api";
import {
    Container,
    Typography,
    Divider,
    Button,
    useMediaQuery,
    Box,
    useTheme,
    Paper,
    IconButton,    // ⭐ 新增
    TextField,     // ⭐ 新增
    InputAdornment, // ⭐ 新增
    Stack
} from "@mui/material";
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';   // ⭐ 新增图标
import CheckIcon from '@mui/icons-material/Check'; // ⭐ 新增图标
import CloseIcon from '@mui/icons-material/Close'; // ⭐ 新增图标
import ShareIcon from '@mui/icons-material/Share';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import PersonTable from "../components/PersonTable";
import ExpenseTable from "../components/ExpenseTable";
import StatsCard from "../components/StatsCard";
import ActivitySteps, { SettlePlaceholder } from "../components/accounting/ActivitySteps";
import { buildTransferPlan } from "../utils/accountingSettlement";
import { createAccountingShareImage, downloadAccountingShareImage } from "../utils/accountingExport";

export default function ActivityDetail({ id, goBack, onUpdate }) {
    const theme = useTheme();
    const [detail, setDetail] = useState(null);
    const [stats, setStats] = useState(null);
    const [shareDays, setShareDays] = useState(7);
    const [showShareAdvanced, setShowShareAdvanced] = useState(false);
    const [shareInfo, setShareInfo] = useState(null);
    const [shareLoading, setShareLoading] = useState(false);
    const [shareError, setShareError] = useState("");
    const [exportLoading, setExportLoading] = useState(false);
    const [exportMessage, setExportMessage] = useState("");
    const [loadError, setLoadError] = useState("");

    // ⭐ 新增：控制标题编辑状态
    const [isEditing, setIsEditing] = useState(false);
    const [editName, setEditName] = useState("");

    // 检测是否手机端
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

    const load = useCallback(async () => {
        setLoadError("");
        try {
            const res = await api.getActivityDetail(id);
            setDetail(res.data);
            // 加载数据时，同步设置编辑名为当前名
            setEditName(res.data.activity.name);

            const st = await api.getStats(id);
            setStats(st.data);
        } catch (error) {
            console.error("活动加载失败", error);
            setDetail(null);
            setStats(null);
            setLoadError("活动不存在、已被删除，或当前账号无权访问。");
        }
    }, [id]);

    useEffect(() => {
        load();
    }, [load]);

    // ⭐ 新增：处理保存名字
    const handleSaveName = async () => {
        if (!editName.trim()) return;
        try {
            await api.updateActivity(id, editName);
            setIsEditing(false);
            load();
            
            // 如由列表页嵌入，可通知父组件刷新活动数据
            if (onUpdate) {
                onUpdate();
            }
            
        } catch (error) {
            console.error("修改失败", error);
            alert("修改失败，请重试");
        }
    };

    // ⭐ 新增：处理取消编辑
    const handleCancelEdit = () => {
        setEditName(detail.activity.name); // 恢复原名
        setIsEditing(false);
    };

    // ⭐ 创建分享链接
    const handleCreateShare = async () => {
        setShareError("");
        if (!shareDays || Number(shareDays) <= 0 || Number(shareDays) > 365) {
            setShareError("有效期天数需在 1-365 之间");
            return;
        }
        setShareLoading(true);
        try {
            const { data } = await api.createShareLink(id, shareDays);
            const url = `${window.location.origin}/?share=${data.token}`;
            setShareInfo({
                token: data.token,
                expires_at: data.expires_at,
                url
            });
        } catch (e) {
            console.error(e);
            setShareError("生成分享链接失败，请稍后重试");
        } finally {
            setShareLoading(false);
        }
    };

    const handleCopy = async () => {
        if (!shareInfo?.url) return;
        try {
            await navigator.clipboard.writeText(shareInfo.url);
            setShareError("链接已复制到剪贴板");
        } catch {
            setShareError("复制失败，请手动复制");
        }
    };

    const createExportImage = async () => createAccountingShareImage({
        activity: detail.activity,
        persons: detail.persons,
        expenses: detail.expenses,
        stats,
        transferPlan: buildTransferPlan(stats),
    });

    const handleDownloadImage = async () => {
        if (!detail || !stats || exportLoading) return;
        setExportLoading(true);
        setExportMessage("");
        try {
            const result = await createExportImage();
            downloadAccountingShareImage(result.blob, result.file.name);
            setExportMessage("分享图已下载，请直接发送给他人");
        } catch (error) {
            console.error("下载分享图失败", error);
            setExportMessage("下载失败，请稍后重试");
        } finally {
            setExportLoading(false);
        }
    };

    const handleShareImage = async () => {
        if (!detail || !stats || exportLoading) return;
        setExportLoading(true);
        setExportMessage("");
        try {
            const result = await createExportImage();

            const canShareFile = typeof navigator.share === "function"
                && typeof navigator.canShare === "function"
                && navigator.canShare({ files: [result.file] });

            if (!canShareFile) {
                setExportMessage("当前浏览器不支持直接分享，请使用“下载分享图”后发送。");
                return;
            }

            await navigator.share({
                title: `${detail.activity.name}结算单`,
                text: "活动账本结算单",
                files: [result.file],
            });
            setExportMessage("分享面板已打开");
        } catch (error) {
            if (error?.name !== "AbortError") {
                console.error("分享图片失败", error);
                setExportMessage("分享失败，请使用“下载分享图”后发送。");
            }
        } finally {
            setExportLoading(false);
        }
    };

    if (loadError) {
        return (
            <Container maxWidth="sm" sx={{ mt: { xs: 3, md: 8 } }}>
                <Paper elevation={0} sx={{ p: 4, border: "1px solid", borderColor: "divider", textAlign: "center" }}>
                    <Typography variant="h6" sx={{ fontWeight: 900, color: "text.primary" }}>
                        无法打开此活动
                    </Typography>
                    <Typography sx={{ mt: 1, color: "text.secondary" }}>
                        {loadError}
                    </Typography>
                    <Button variant="contained" startIcon={<ArrowBackIcon />} onClick={goBack} sx={{ mt: 3 }}>
                        返回活动列表
                    </Button>
                </Paper>
            </Container>
        );
    }

    if (!detail) return <Box sx={{ py: 8, textAlign: "center", color: "text.secondary" }}>正在加载活动...</Box>;

    return (
        <Container
            maxWidth="lg"
            sx={{
                mt: isMobile ? 1 : 2,
                mb: isMobile ? 3 : 5,
                width: "100%",
                overflowX: "hidden",
            }}
        >
            {/* 1. 顶部操作区：返回按钮和标题 */}
            <Box sx={{ mb: isMobile ? 2 : 3, display: 'flex', flexDirection: 'column' }}>
                <Button
                    variant="text"
                    startIcon={<ArrowBackIcon />}
                    onClick={goBack}
                    sx={{
                        fontSize: "0.95rem",
                        fontWeight: 800,
                        color: "#415166",
                        alignSelf: 'flex-start',
                        px: 0,
                        '&:hover': {
                            bgcolor: 'transparent',
                            color: theme.palette.primary.main,
                        },
                    }}
                >
                    返回活动列表
                </Button>

                {/* ⭐⭐ 修改：标题区域支持编辑 ⭐⭐ */}
                <Box
                    sx={{
                        mt: 1.25,
                        display: 'flex',
                        alignItems: 'center',
                        minHeight: '3.5rem',
                        p: isMobile ? 2 : 3,
                        borderRadius: 4,
                        bgcolor: 'rgba(255,255,255,0.82)',
                        border: '1px solid rgba(223,231,240,0.9)',
                        boxShadow: '0 18px 44px rgba(15,23,42,0.06)',
                    }}
                >
                    {isEditing ? (
                        // 编辑模式：显示输入框和操作按钮
                        <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1 }}>
                            <TextField
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                autoFocus
                                fullWidth
                                variant="standard"
                                placeholder="输入新的活动名称"
                                InputProps={{
                                    sx: { 
                                        fontSize: isMobile ? "1.5rem" : "2rem", // 保持字体大小与标题接近
                                        fontWeight: 850,
                                        color: theme.palette.text.primary
                                    }
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveName();
                                    if (e.key === 'Escape') handleCancelEdit();
                                }}
                            />
                            <IconButton 
                                onClick={handleSaveName} 
                                sx={{ color: theme.palette.success.main, bgcolor: theme.palette.success.light + '20' }}
                            >
                                <CheckIcon />
                            </IconButton>
                            <IconButton 
                                onClick={handleCancelEdit}
                                sx={{ color: theme.palette.error.main, bgcolor: theme.palette.error.light + '20' }}
                            >
                                <CloseIcon />
                            </IconButton>
                        </Box>
                    ) : (
                        // 查看模式：显示文本和编辑图标
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Typography sx={{ color: 'text.secondary', fontSize: 13, fontWeight: 800, mb: 0.5 }}>
                                    当前活动
                                </Typography>
                                <Typography
                                    variant={isMobile ? "h4" : "h3"}
                                    component="h1"
                                    sx={{
                                        wordBreak: "break-word",
                                        fontWeight: 900,
                                        color: theme.palette.text.primary,
                                        lineHeight: 1.05,
                                    }}
                                >
                                    {detail.activity.name}
                                </Typography>
                            </Box>
                            
                            <IconButton
                                size="small"
                                onClick={() => {
                                    setEditName(detail.activity.name); // 确保编辑状态是最新名字
                                    setIsEditing(true);
                                }}
                                sx={{
                                    opacity: 0.9,
                                    transition: '0.2s',
                                    border: `1px solid ${theme.palette.divider}`,
                                    bgcolor: '#fff',
                                    '&:hover': { opacity: 1, bgcolor: theme.palette.primary.light, color: theme.palette.primary.main }
                                }}
                            >
                                <EditIcon fontSize={isMobile ? "small" : "medium"} />
                            </IconButton>
                        </Box>
                    )}
                </Box>
            </Box>

            <ActivitySteps persons={detail.persons} expenses={detail.expenses} isMobile={isMobile} />

            <Paper elevation={0} sx={{ p: isMobile ? 2.5 : 3, mb: isMobile ? 2.5 : 3, borderRadius: 3, border: `1px solid ${theme.palette.divider}`, boxShadow: '0 18px 44px rgba(15,23,42,0.06)' }}>
                <Typography variant={isMobile ? "h5" : "h4"} fontWeight={850} gutterBottom>
                    人员
                </Typography>
                <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "text.secondary" }}>
                    一起参与、要分摊费用的人。默认每人 1 份，费用平摊。
                </Typography>
                <Divider sx={{ mb: isMobile ? 2 : 3 }} />
                <Box sx={{ overflowX: "auto" }}>
                    <PersonTable
                        people={detail.persons}
                        refresh={load}
                        activity_id={id}
                    />
                </Box>
            </Paper>

            <Paper elevation={0} sx={{ p: isMobile ? 2.5 : 3, mb: isMobile ? 2.5 : 3, borderRadius: 3, border: `1px solid ${theme.palette.divider}`, boxShadow: '0 18px 44px rgba(15,23,42,0.06)' }}>
                <Typography variant={isMobile ? "h5" : "h4"} fontWeight={850} gutterBottom>
                    支出记录
                </Typography>
                <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "text.secondary" }}>
                    谁付了钱就记在谁名下。填完金额按回车可以接着记下一笔。
                </Typography>
                <Divider sx={{ mb: isMobile ? 2 : 3 }} />
                <Box sx={{ overflowX: "auto" }}>
                    <ExpenseTable
                        expenses={detail.expenses}
                        people={detail.persons}
                        refresh={load}
                        activity_id={id}
                        isMobile={isMobile}
                    />
                </Box>
            </Paper>

            {/* 结算 */}
            {detail.expenses.length > 0 ? (
                <StatsCard stats={stats} isMobile={isMobile} />
            ) : (
                <SettlePlaceholder isMobile={isMobile} />
            )}

            {/* 导出与共享 */}
            <Paper
                elevation={3}
                sx={{
                    p: isMobile ? 2 : 3,
                    mb: isMobile ? 2.5 : 3,
                    borderRadius: 3,
                    background: 'rgba(255,255,255,0.9)',
                    border: '1px solid rgba(223,231,240,0.9)',
                    boxShadow: '0 18px 44px rgba(15,23,42,0.06)',
                }}
            >
                <Stack spacing={2}>
                    <Stack direction={isMobile ? "column" : "row"} spacing={2} alignItems={isMobile ? "stretch" : "center"}>
                        <Box sx={{ flex: 1 }}>
                            <Typography variant="h6" fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <ImageOutlinedIcon color="primary" /> 导出与共享
                            </Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                                把结算单发到群里，大家照着转账就行。
                            </Typography>
                        </Box>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                            <Button
                                variant="outlined"
                                startIcon={<FileDownloadOutlinedIcon />}
                                onClick={handleDownloadImage}
                                disabled={exportLoading || !stats}
                                sx={{ whiteSpace: "nowrap" }}
                            >
                                {exportLoading ? "生成中..." : "下载分享图"}
                            </Button>
                            <Button
                                variant="contained"
                                startIcon={<ShareIcon />}
                                onClick={handleShareImage}
                                disabled={exportLoading || !stats}
                                sx={{ whiteSpace: "nowrap" }}
                            >
                                分享图片
                            </Button>
                        </Stack>
                    </Stack>

                    <Divider />

                    <Stack direction={isMobile ? "column" : "row"} spacing={2} alignItems={isMobile ? "stretch" : "center"}>
                        <Box sx={{ flex: 1 }}>
                            <Typography sx={{ fontWeight: 800 }}>
                                共享查看链接
                            </Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
                                没注册的人也能点开查看明细。默认 {shareDays} 天有效，够大家活动后核对转账。
                                {!showShareAdvanced && (
                                    <Box
                                        component="button"
                                        type="button"
                                        onClick={() => setShowShareAdvanced(true)}
                                        sx={{ ml: 0.75, p: 0, border: 0, bgcolor: "transparent", color: "primary.main", fontWeight: 800, cursor: "pointer", font: "inherit" }}
                                    >
                                        修改有效期
                                    </Box>
                                )}
                            </Typography>
                        </Box>
                        <Stack direction={isMobile ? "column" : "row"} spacing={1} alignItems={isMobile ? "stretch" : "center"}>
                            {showShareAdvanced && (
                            <TextField
                                type="number"
                                label="有效天数"
                                size="small"
                                value={shareDays}
                                onChange={(e) => setShareDays(e.target.value)}
                                inputProps={{ min: 1, max: 365 }}
                                sx={{ width: isMobile ? "100%" : 130 }}
                            />
                            )}
                            <Button
                                variant="contained"
                                startIcon={<ShareIcon />}
                                onClick={handleCreateShare}
                                disabled={shareLoading}
                                sx={{
                                    background: 'linear-gradient(135deg, #18d4ff 0%, #177dff 100%)',
                                    boxShadow: '0 12px 24px rgba(23,125,255,0.22)',
                                }}
                            >
                                {shareLoading ? "生成中..." : "生成链接"}
                            </Button>
                        </Stack>
                    </Stack>
                </Stack>

                {shareError && (
                    <Typography color={shareError.includes("复制") ? "primary" : "error"} sx={{ mt: 1 }}>
                        {shareError}
                    </Typography>
                )}

                {shareInfo && (
                    <Box sx={{ mt: 2, p: 2, borderRadius: 2, bgcolor: '#f8fbff', border: `1px solid ${theme.palette.divider}` }}>
                        <Typography variant="body2" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <AccessTimeIcon fontSize="small" color="action" /> 有效期至：{new Date(shareInfo.expires_at).toLocaleString()}
                        </Typography>
                        <Stack direction={isMobile ? "column" : "row"} spacing={1} sx={{ mt: 1 }}>
                            <TextField
                                fullWidth
                                size="small"
                                value={shareInfo.url}
                                InputProps={{ readOnly: true }}
                            />
                            <Button
                                variant="outlined"
                                startIcon={<ContentCopyIcon />}
                                onClick={handleCopy}
                            >
                                复制链接
                            </Button>
                        </Stack>
                    </Box>
                )}

                {exportMessage && (
                    <Typography color={exportMessage.includes("失败") || exportMessage.includes("不支持") ? "error" : "primary"} sx={{ mt: 1 }}>
                        {exportMessage}
                    </Typography>
                )}
            </Paper>

        </Container>
    );
}
