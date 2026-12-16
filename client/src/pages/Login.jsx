import { useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Container,
    CssBaseline,
    IconButton,
    InputAdornment,
    Paper,
    Tab,
    Tabs,
    TextField,
    Typography,
} from "@mui/material";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import ConfirmationNumberOutlinedIcon from "@mui/icons-material/ConfirmationNumberOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import LoginIcon from "@mui/icons-material/Login";
import PersonAddAlt1Icon from "@mui/icons-material/PersonAddAlt1";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { useLocation, useNavigate } from "react-router-dom";

import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";
import { fullViewportHeight } from "../utils/viewport";
import useKeyboardAwareScroll from "../utils/useKeyboardAwareScroll";

const MAX_NICKNAME_LENGTH = 20;

// 仅 Vite 开发模式且 client/.env.development.local 配置了测试账号时显示一键登录；生产构建中 DEV 为 false，整段被移除。
const DEV_TEST_ACCOUNT = import.meta.env.DEV
    && import.meta.env.VITE_DEV_TEST_USERNAME
    && import.meta.env.VITE_DEV_TEST_PASSWORD
    ? { username: import.meta.env.VITE_DEV_TEST_USERNAME, password: import.meta.env.VITE_DEV_TEST_PASSWORD }
    : null;

function extractInviteParam(location) {
    const direct = new URLSearchParams(location.search || "").get("invite");
    if (direct && direct.trim()) return direct.trim();
    const fromSearch = new URLSearchParams(location.state?.from?.search || "").get("invite");
    return fromSearch && fromSearch.trim() ? fromSearch.trim() : "";
}

function normalizeNotice(raw) {
    if (!raw) return null;
    if (typeof raw === "string") return { severity: "success", text: raw };
    if (typeof raw === "object" && raw.text) {
        return { severity: raw.severity || "success", text: raw.text };
    }
    return null;
}

function formatAuthError(error, fallback) {
    if (!error?.response) return "无法连接服务器，请检查网络后重试";
    const { status, data } = error.response;
    if (status === 429) return data?.error || "尝试过于频繁，请稍后再试";
    if (status === 503) return data?.error || "服务维护中，请稍后再试";
    if (status >= 500) return data?.error || "服务器开小差了，请稍后再试";
    if (status === 403) return data?.error || "请求被拒绝，请刷新页面后重试";
    return data?.error || fallback;
}

export default function Login({ initialMode = "login", onLogin, notice: propNotice = null, onDismissNotice }) {
    const location = useLocation();
    const navigate = useNavigate();
    const { scrollRef, keyboardInset } = useKeyboardAwareScroll();
    const urlInvite = extractInviteParam(location);

    const [mode, setMode] = useState(initialMode === "register" || urlInvite ? "register" : "login");
    const [username, setU] = useState("");
    const [password, setP] = useState("");
    const [inviteCode, setInviteCode] = useState(urlInvite);
    const [regUsername, setRegUsername] = useState("");
    const [regNickname, setRegNickname] = useState("");
    const [regPassword, setRegPassword] = useState("");
    const [regPasswordConfirm, setRegPasswordConfirm] = useState("");
    const [err, setErr] = useState("");
    const [stateNotice, setStateNotice] = useState(() => normalizeNotice(location.state?.notice));
    const [submitting, setSubmitting] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showRegPassword, setShowRegPassword] = useState(false);

    useEffect(() => {
        if (urlInvite) {
            setInviteCode(urlInvite);
            setMode("register");
        } else if (initialMode === "register") {
            setMode("register");
        } else if (initialMode === "login") {
            setMode("login");
        }
    }, [initialMode, urlInvite]);

    useEffect(() => {
        if (!location.state?.notice) return;
        setStateNotice(normalizeNotice(location.state.notice));
        const { notice: _discarded, ...restState } = location.state;
        const nextState = Object.keys(restState).length > 0 ? restState : null;
        navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: nextState });
    }, [location.hash, location.pathname, location.search, location.state, navigate]);

    const notice = normalizeNotice(propNotice) || stateNotice;
    const clearNotice = () => {
        setStateNotice(null);
        onDismissNotice?.();
    };

    const regNicknameLength = Array.from(regNickname.trim()).length;
    const regNicknameTooLong = regNicknameLength > MAX_NICKNAME_LENGTH;
    const regPasswordMismatch = regPasswordConfirm.length > 0 && regPasswordConfirm !== regPassword;

    const switchMode = (_, nextMode) => {
        setMode(nextMode);
        setErr("");
        clearNotice();
        if (nextMode === "register") {
            const target = inviteCode.trim()
                ? `/register?invite=${encodeURIComponent(inviteCode.trim())}`
                : "/register";
            if (location.pathname !== "/register") navigate(target, { replace: true });
        } else if (location.pathname !== "/login") {
            navigate("/login", { replace: true });
        }
    };

    const submitLogin = async (credentials = { username, password }) => {
        if (submitting) return;
        setErr("");
        clearNotice();
        setSubmitting(true);
        try {
            await api.login(credentials.username, credentials.password);
            await onLogin();
        } catch (error) {
            setErr(formatAuthError(error, "用户名或密码错误"));
        } finally {
            setSubmitting(false);
        }
    };

    const submitRegister = async () => {
        if (submitting) return;
        setErr("");
        clearNotice();
        if (!inviteCode.trim()) {
            setErr("请输入邀请码");
            return;
        }
        if (!regUsername.trim()) {
            setErr("请输入用户名");
            return;
        }
        if (regNicknameTooLong) {
            setErr("昵称长度需为 1-20 个字符");
            return;
        }
        if (regPassword.length < 8) {
            setErr("密码至少需要 8 个字符");
            return;
        }
        if (regPassword !== regPasswordConfirm) {
            setErr("两次输入的密码不一致");
            return;
        }

        setSubmitting(true);
        try {
            await api.register(inviteCode, regUsername, regPassword, regPasswordConfirm, regNickname);
            await onLogin();
        } catch (error) {
            setErr(formatAuthError(error, "注册失败，请检查填写信息"));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Box
            ref={scrollRef}
            sx={{
                // html/body/#root 全局 overflow: hidden，页面必须自己做滚动容器；
                // 注册表单比手机屏幕高，只设 minHeight 会被裁掉、无法下滑。
                ...fullViewportHeight("height"),
                overflowY: "auto",
                WebkitOverflowScrolling: "touch",
                display: "flex",
                flexDirection: "column",
                pt: 3,
                // 键盘弹起时留出键盘高度的滚动余量，底部输入框才能滚到键盘上方（见 useKeyboardAwareScroll）
                pb: keyboardInset ? `calc(24px + ${keyboardInset}px)` : 3,
                boxSizing: "border-box",
                backgroundColor: "#eef5fc",
                backgroundImage: "radial-gradient(circle at 15% 18%, rgba(24,212,255,0.16), transparent 28%), radial-gradient(circle at 86% 12%, rgba(255,107,74,0.1), transparent 24%), linear-gradient(145deg, #f8fbff 0%, #eef5fc 52%, #e5effb 100%)",
                backgroundSize: "cover",
            }}
        >
            <CssBaseline />

            {/* my: auto 在内容较矮时垂直居中，内容超高时从顶部开始、可滚动到底（alignItems: center 会把顶部裁掉） */}
            <Container component="main" maxWidth="xs" sx={{ my: "auto" }}>
                <Paper
                    elevation={0}
                    sx={{
                        p: { xs: 3, sm: 4 },
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        borderRadius: 4,
                        backgroundColor: "rgba(255, 255, 255, 0.97)",
                        backdropFilter: "blur(18px)",
                        border: "1px solid rgba(204, 220, 238, 0.9)",
                        boxShadow: "0 28px 70px rgba(15, 61, 138, 0.14)",
                    }}
                >
                    <Box
                        component="img"
                        src="/brand/scorehub-transparent.png"
                        alt="ScoreHub"
                        sx={{
                            width: 340,
                            maxWidth: "108%",
                            height: 96,
                            objectFit: "contain",
                            mb: 0.5,
                            filter: "drop-shadow(0 8px 16px rgba(23, 125, 255, 0.1))",
                        }}
                    />

                    <Typography component="h1" variant="h4" sx={{ mb: 0.5, fontWeight: 900, color: "#102033" }}>
                        {mode === "register" ? "邀请码注册" : "欢迎回来"}
                    </Typography>
                    <Typography sx={{ mb: 2.5, color: "#66758a", fontWeight: 700, fontSize: 14 }}>
                        活动算账、牌局记分、多人结算
                    </Typography>

                    {notice && (
                        <Alert
                            severity={notice.severity}
                            onClose={clearNotice}
                            sx={{ width: "100%", mb: 2 }}
                        >
                            {notice.text}
                        </Alert>
                    )}

                    <Tabs
                        value={mode}
                        onChange={switchMode}
                        variant="fullWidth"
                        sx={{
                            width: "100%",
                            mb: 1.5,
                            bgcolor: "#f1f6fc",
                            borderRadius: 2.5,
                            p: 0.5,
                            minHeight: 42,
                            "& .MuiTabs-indicator": { display: "none" },
                            "& .MuiTab-root": {
                                minHeight: 36,
                                borderRadius: 2,
                                fontWeight: 800,
                                color: "#5f7086",
                                textTransform: "none",
                            },
                            "& .MuiTab-root.Mui-selected": {
                                bgcolor: "#ffffff",
                                color: "#177dff",
                                boxShadow: "0 4px 12px rgba(15, 61, 138, 0.1)",
                            },
                        }}
                    >
                        <Tab value="login" label="账号登录" />
                        <Tab value="register" label="邀请码注册" />
                    </Tabs>

                    {mode === "login" ? (
                        <Box
                            component="form"
                            noValidate
                            onSubmit={(event) => {
                                event.preventDefault();
                                submitLogin();
                            }}
                            sx={{ mt: 1, width: "100%" }}
                        >
                            <TextField
                                margin="normal"
                                required
                                fullWidth
                                id="username"
                                label="用户名"
                                name="username"
                                autoComplete="username"
                                autoFocus
                                value={username}
                                onChange={(e) => setU(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <PersonOutlineIcon color="action" />
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{
                                    mb: 1.5,
                                    "& .MuiOutlinedInput-root": { borderRadius: 2 },
                                }}
                            />

                            <TextField
                                margin="normal"
                                required
                                fullWidth
                                name="password"
                                label="密码"
                                type={showPassword ? "text" : "password"}
                                id="password"
                                autoComplete="current-password"
                                value={password}
                                onChange={(e) => setP(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <LockOutlinedIcon color="action" />
                                        </InputAdornment>
                                    ),
                                    endAdornment: (
                                        <InputAdornment position="end">
                                            <IconButton
                                                type="button"
                                                aria-label="切换密码可见性"
                                                onClick={() => setShowPassword(prev => !prev)}
                                                edge="end"
                                            >
                                                {showPassword ? <VisibilityOff /> : <Visibility />}
                                            </IconButton>
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{
                                    "& .MuiOutlinedInput-root": { borderRadius: 2 },
                                }}
                            />

                            {err && (
                                <Typography
                                    color="error"
                                    variant="body2"
                                    sx={{
                                        mt: 1.5,
                                        textAlign: "center",
                                        bgcolor: "#fff0eb",
                                        p: 1,
                                        borderRadius: 2,
                                        fontWeight: 700,
                                    }}
                                >
                                    {err}
                                </Typography>
                            )}

                            <Button
                                type="submit"
                                fullWidth
                                variant="contained"
                                disabled={submitting}
                                size="large"
                                endIcon={<LoginIcon />}
                                sx={{
                                    mt: 3.5,
                                    mb: 2,
                                    py: 1.5,
                                    fontSize: "1.05rem",
                                    fontWeight: "bold",
                                    borderRadius: 2,
                                    background: "linear-gradient(135deg, #18d4ff 0%, #177dff 58%, #246bfe 100%)",
                                    boxShadow: "0 16px 30px rgba(23, 125, 255, .26)",
                                    transition: "all 0.3s",
                                    "&:hover": {
                                        background: "linear-gradient(135deg, #20d8ff 0%, #177dff 72%, #246bfe 100%)",
                                        boxShadow: "0 18px 34px rgba(23, 125, 255, .34)",
                                    },
                                }}
                            >
                                {submitting ? "登录中..." : "立即登录"}
                            </Button>

                            {DEV_TEST_ACCOUNT && (
                                <Button
                                    type="button"
                                    fullWidth
                                    variant="outlined"
                                    color="warning"
                                    disabled={submitting}
                                    onClick={() => submitLogin(DEV_TEST_ACCOUNT)}
                                    sx={{ borderRadius: 2, fontWeight: 800, borderStyle: "dashed" }}
                                >
                                    开发测试账号登录（{DEV_TEST_ACCOUNT.username}）
                                </Button>
                            )}
                        </Box>
                    ) : (
                        <Box
                            component="form"
                            noValidate
                            onSubmit={(event) => {
                                event.preventDefault();
                                submitRegister();
                            }}
                            sx={{ mt: 0.5, width: "100%" }}
                        >
                            <TextField
                                margin="dense"
                                required
                                fullWidth
                                id="invite-code"
                                label="邀请码"
                                placeholder="例如 ABCD-EFGH"
                                value={inviteCode}
                                onChange={(e) => setInviteCode(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <ConfirmationNumberOutlinedIcon color="action" />
                                        </InputAdornment>
                                    ),
                                }}
                                inputProps={{ style: { letterSpacing: "0.06em", textTransform: "uppercase" } }}
                                sx={{ "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
                            />

                            <TextField
                                margin="dense"
                                required
                                fullWidth
                                id="register-username"
                                label="用户名"
                                name="username"
                                autoComplete="username"
                                helperText="3-24 位字母、数字、下划线或连字符，创建后不可修改"
                                value={regUsername}
                                onChange={(e) => setRegUsername(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <PersonOutlineIcon color="action" />
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{ "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
                            />

                            <TextField
                                margin="dense"
                                fullWidth
                                id="register-nickname"
                                label="昵称（可选）"
                                name="nickname"
                                error={regNicknameTooLong}
                                helperText={regNicknameTooLong
                                    ? `已超出上限（${regNicknameLength}/${MAX_NICKNAME_LENGTH}，全站与牌桌统一最多 ${MAX_NICKNAME_LENGTH} 字）`
                                    : (regNickname.trim()
                                        ? `${regNicknameLength}/${MAX_NICKNAME_LENGTH}，可在设置中随时修改`
                                        : `留空则默认使用用户名，最多 ${MAX_NICKNAME_LENGTH} 字，可在设置中随时修改`)}
                                value={regNickname}
                                onChange={(e) => setRegNickname(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <BadgeOutlinedIcon color="action" />
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{ "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
                            />

                            <TextField
                                margin="dense"
                                required
                                fullWidth
                                id="register-password"
                                label="密码"
                                name="password"
                                type={showRegPassword ? "text" : "password"}
                                autoComplete="new-password"
                                helperText="至少 8 个字符"
                                value={regPassword}
                                onChange={(e) => setRegPassword(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <LockOutlinedIcon color="action" />
                                        </InputAdornment>
                                    ),
                                    endAdornment: (
                                        <InputAdornment position="end">
                                            <IconButton
                                                type="button"
                                                aria-label="切换注册密码可见性"
                                                onClick={() => setShowRegPassword(prev => !prev)}
                                                edge="end"
                                            >
                                                {showRegPassword ? <VisibilityOff /> : <Visibility />}
                                            </IconButton>
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{ "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
                            />

                            <TextField
                                margin="dense"
                                required
                                fullWidth
                                id="register-password-confirm"
                                label="确认密码"
                                name="passwordConfirm"
                                type={showRegPassword ? "text" : "password"}
                                autoComplete="new-password"
                                error={regPasswordMismatch}
                                helperText={regPasswordMismatch ? "两次输入的密码不一致" : undefined}
                                value={regPasswordConfirm}
                                onChange={(e) => setRegPasswordConfirm(e.target.value)}
                                InputProps={{
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <LockOutlinedIcon color="action" />
                                        </InputAdornment>
                                    ),
                                }}
                                sx={{ "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
                            />

                            {err && (
                                <Typography
                                    color="error"
                                    variant="body2"
                                    sx={{
                                        mt: 1.5,
                                        textAlign: "center",
                                        bgcolor: "#fff0eb",
                                        p: 1,
                                        borderRadius: 2,
                                        fontWeight: 700,
                                    }}
                                >
                                    {err}
                                </Typography>
                            )}

                            <Button
                                type="submit"
                                fullWidth
                                variant="contained"
                                disabled={submitting || regNicknameTooLong || regPasswordMismatch}
                                size="large"
                                endIcon={<PersonAddAlt1Icon />}
                                sx={{
                                    mt: 2.5,
                                    mb: 1,
                                    py: 1.4,
                                    fontSize: "1.05rem",
                                    fontWeight: "bold",
                                    borderRadius: 2,
                                    background: "linear-gradient(135deg, #18d4ff 0%, #177dff 58%, #246bfe 100%)",
                                    boxShadow: "0 16px 30px rgba(23, 125, 255, .26)",
                                    transition: "all 0.3s",
                                    "&:hover": {
                                        background: "linear-gradient(135deg, #20d8ff 0%, #177dff 72%, #246bfe 100%)",
                                        boxShadow: "0 18px 34px rgba(23, 125, 255, .34)",
                                    },
                                }}
                            >
                                {submitting ? "注册中..." : "注册并登录"}
                            </Button>
                        </Box>
                    )}
                </Paper>

                <Typography variant="body2" color="text.secondary" align="center" sx={{ mt: 3.5, color: "#75849a" }}>
                    {"Copyright © ScoreHub " + new Date().getFullYear() + "."}
                </Typography>
                <SiteFooter compact sx={{ pt: 1 }} />
            </Container>
        </Box>
    );
}
