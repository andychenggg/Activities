import { useCallback, useEffect, useState } from "react";
import {
    AppBar,
    Avatar,
    Badge,
    Box,
    Button,
    CircularProgress,
    Chip,
    CssBaseline,
    IconButton,
    Menu,
    MenuItem,
    Paper,
    Stack,
    ThemeProvider,
    Toolbar,
    Tooltip,
    Typography,
    createTheme,
} from "@mui/material";
import GitHubIcon from "@mui/icons-material/GitHub";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import NotificationsNoneIcon from "@mui/icons-material/NotificationsNone";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import WorkspacePremiumOutlinedIcon from "@mui/icons-material/WorkspacePremiumOutlined";
import {
    Navigate,
    Outlet,
    Route,
    Routes,
    useLocation,
    useNavigate,
} from "react-router-dom";
import AccountingActivityPage from "./pages/AccountingActivityPage";
import AccountingHome from "./pages/AccountingHome";
import Admin from "./pages/Admin";
import BigTwoGame from "./pages/BigTwoGame";
import BigTwoHome from "./pages/BigTwoHome";
import BigTwoOnlineGame from "./pages/BigTwoOnlineGame";
import BigTwoOnlinePublic from "./pages/BigTwoOnlinePublic";
import BigTwoPublicSummary from "./pages/BigTwoPublicSummary";
import BilliardsHome from "./pages/BilliardsHome";
import ChaseScoreGame from "./pages/ChaseScoreGame";
import ChaseScoreHome from "./pages/ChaseScoreHome";
import ChineseEightBallGame from "./pages/ChineseEightBallGame";
import ChineseEightBallHome from "./pages/ChineseEightBallHome";
import DouDizhuGame from "./pages/DouDizhuGame";
import DouDizhuHome from "./pages/DouDizhuHome";
import DouDizhuOnlineGame from "./pages/DouDizhuOnlineGame";
import DouDizhuOnlinePublic from "./pages/DouDizhuOnlinePublic";
import DouDizhuSummary from "./pages/DouDizhuSummary";
import GuandanGame from "./pages/GuandanGame";
import GuandanHome from "./pages/GuandanHome";
import GuandanOnlineGame from "./pages/GuandanOnlineGame";
import GuandanOnlinePublic from "./pages/GuandanOnlinePublic";
import GuandanScorePublic from "./pages/GuandanScorePublic";
import GuandanScoreRoom from "./pages/GuandanScoreRoom";
import MahjongGame from "./pages/MahjongGame";
import MahjongHome from "./pages/MahjongHome";
import MahjongPublic from "./pages/MahjongPublic";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import Notifications from "./pages/Notifications";
import PublicShare from "./pages/PublicShare";
import Settings from "./pages/Settings";
import StockCostBook from "./pages/StockCostBook";
import StockCostHome from "./pages/StockCostHome";
import TexasHoldemGame from "./pages/TexasHoldemGame";
import TexasHoldemHome from "./pages/TexasHoldemHome";
import TexasHoldemOnlineGame from "./pages/TexasHoldemOnlineGame";
import TexasHoldemPublic from "./pages/TexasHoldemPublic";
import { api } from "./api/api";
import { readGuandanScoreInviteToken } from "./api/guandanScoreAdapter";
import { siteInfo } from "./config/siteInfo";
import { isActiveMember, membershipDescription, membershipTitle } from "./utils/membership";
import { fullViewportHeight } from "./utils/viewport";

const theme = createTheme({
    palette: {
        mode: "light",
        background: {
            default: "#f6f8fb",
            paper: "#ffffff",
        },
        primary: {
            main: "#177dff",
            dark: "#0f3d8a",
            light: "#e8f3ff",
        },
        secondary: {
            main: "#ff6b4a",
            light: "#fff0eb",
        },
        text: {
            primary: "#102033",
            secondary: "#66758a",
        },
        divider: "#dfe7f0",
    },
    typography: {
        fontFamily: '"Inter", "PingFang SC", "Roboto", "Helvetica", "Arial", sans-serif',
        h3: { letterSpacing: 0 },
        h4: { letterSpacing: 0 },
    },
    shape: {
        borderRadius: 10,
    },
    components: {
        MuiButton: {
            styleOverrides: {
                root: {
                    textTransform: "none",
                    fontWeight: 700,
                    borderRadius: 10,
                },
            },
        },
        MuiPaper: {
            styleOverrides: {
                root: { backgroundImage: "none" },
            },
        },
        MuiTextField: {
            defaultProps: { variant: "outlined" },
        },
    },
});

function AuthenticatedLayout({ userInfo, unreadCount, onLogout }) {
    const location = useLocation();
    const navigate = useNavigate();
    const [userMenuAnchor, setUserMenuAnchor] = useState(null);
    const isWorkspace = location.pathname.startsWith("/accounting")
        || location.pathname.startsWith("/games/big-two")
        || location.pathname.startsWith("/games/dou-dizhu")
        || location.pathname.startsWith("/games/billiards")
        || location.pathname.startsWith("/games/texas-holdem")
        || location.pathname.startsWith("/games/guandan")
        || location.pathname.startsWith("/games/mahjong")
        || location.pathname.startsWith("/investments/stock-cost")
        || location.pathname.startsWith("/settings")
        || location.pathname.startsWith("/notifications");
    const homePath = userInfo?.role === "admin" ? "/admin" : "/";
    const memberActive = userInfo?.role !== "admin" && isActiveMember(userInfo?.membership);

    const goHome = () => {
        navigate(homePath);
    };

    return (
        <Box sx={{ ...fullViewportHeight(), display: "flex", flexDirection: "column", bgcolor: "background.default" }}>
            <AppBar
                position="static"
                elevation={0}
                sx={{
                    color: "text.primary",
                    background: "rgba(255, 255, 255, 0.96)",
                    borderBottom: "1px solid #dfe7f0",
                    boxShadow: "0 8px 24px rgba(15, 61, 138, 0.08)",
                    backdropFilter: "blur(16px)",
                }}
            >
                <Toolbar sx={{ minHeight: 72, px: { xs: 2, md: 3 }, gap: 1 }}>
                    {isWorkspace && (
                        <Tooltip title="返回功能中心">
                            <IconButton onClick={goHome} sx={{ color: "#33445a" }}>
                                <HomeOutlinedIcon />
                            </IconButton>
                        </Tooltip>
                    )}

                    <Box sx={{ display: "flex", alignItems: "center", flexGrow: 1, minWidth: 0 }}>
                        <Box
                            component="button"
                            type="button"
                            onClick={goHome}
                            aria-label={userInfo?.role === "admin" ? "返回管理员控制台" : "返回功能中心"}
                            sx={{
                                display: "flex",
                                alignItems: "center",
                                border: 0,
                                p: 0,
                                bgcolor: "transparent",
                                cursor: "pointer",
                            }}
                        >
                            <Box
                                component="img"
                                src="/brand/scorehub-transparent.png"
                                alt="ScoreHub"
                                sx={{
                                    width: isWorkspace ? { xs: 150, sm: 248 } : { xs: 176, sm: 248 },
                                    height: { xs: 48, sm: 54 },
                                    objectFit: "contain",
                                    objectPosition: "left center",
                                    filter: "drop-shadow(0 5px 10px rgba(23, 125, 255, 0.12))",
                                }}
                            />
                        </Box>
                        <Box
                            sx={{
                                ml: 2,
                                pl: 2,
                                borderLeft: "1px solid #dfe7f0",
                                display: { xs: "none", md: "block" },
                            }}
                        >
                            <Typography sx={{ color: "#33445a", fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
                                活动算账、牌局记分、多人结算
                            </Typography>
                            <Typography sx={{ color: "#8491a3", fontSize: 12, mt: 0.25 }}>
                                Session scoring and settlement workspace
                            </Typography>
                        </Box>
                    </Box>

                    <Tooltip title="关注作者（GitHub）">
                        <IconButton
                            component="a"
                            href={siteInfo.author.githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="在 GitHub 关注作者"
                            sx={{ color: "#33445a" }}
                        >
                            <GitHubIcon />
                        </IconButton>
                    </Tooltip>

                    {userInfo?.role !== "admin" && (
                        <Tooltip title="通知中心">
                            <IconButton onClick={() => navigate("/notifications")} sx={{ color: "#33445a" }}>
                                <Badge badgeContent={unreadCount} color="error" max={99}>
                                    <NotificationsNoneIcon />
                                </Badge>
                            </IconButton>
                        </Tooltip>
                    )}

                    <Tooltip title="用户菜单">
                        <IconButton onClick={(event) => setUserMenuAnchor(event.currentTarget)} sx={{ p: 0.5 }}>
                            <Badge
                                overlap="circular"
                                invisible={!memberActive}
                                badgeContent={<WorkspacePremiumOutlinedIcon sx={{ fontSize: 13 }} />}
                                sx={{
                                    "& .MuiBadge-badge": {
                                        width: 20,
                                        height: 20,
                                        minWidth: 20,
                                        p: 0,
                                        color: "#5b3a00",
                                        bgcolor: "#f6c453",
                                        border: "2px solid #fff",
                                        boxShadow: "0 3px 8px rgba(91, 58, 0, 0.24)",
                                    },
                                }}
                            >
                                <Avatar sx={{ width: 38, height: 38, bgcolor: "#177dff", fontWeight: 900 }}>
                                    {Array.from(userInfo?.nickname || userInfo?.username || "用")[0]}
                                </Avatar>
                            </Badge>
                        </IconButton>
                    </Tooltip>
                    <Menu anchorEl={userMenuAnchor} open={Boolean(userMenuAnchor)} onClose={() => setUserMenuAnchor(null)}>
                        <Box sx={{ px: 2, py: 1.25, minWidth: 230 }}>
                            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography noWrap sx={{ fontWeight: 900, color: "#102033" }}>{userInfo?.nickname || userInfo?.username}</Typography>
                                    <Typography variant="caption" color="text.secondary">@{userInfo?.username}</Typography>
                                </Box>
                                {userInfo?.role === "admin" ? (
                                    <Chip size="small" label="管理员" sx={{ fontWeight: 800 }} />
                                ) : (
                                    <Chip
                                        size="small"
                                        icon={memberActive ? <WorkspacePremiumOutlinedIcon /> : undefined}
                                        label={membershipTitle(userInfo?.membership)}
                                        sx={memberActive ? {
                                            color: "#5b3a00",
                                            bgcolor: "#fff3c4",
                                            border: "1px solid #edc45b",
                                            fontWeight: 900,
                                            "& .MuiChip-icon": { color: "#9a6500" },
                                        } : { fontWeight: 800 }}
                                    />
                                )}
                            </Stack>
                            {userInfo?.role !== "admin" && (
                                <Typography sx={{ mt: 0.75, color: "#8491a3", fontSize: 12 }}>
                                    {membershipDescription(userInfo?.membership)}
                                </Typography>
                            )}
                        </Box>
                        {userInfo?.role !== "admin" && (
                            <MenuItem onClick={() => { setUserMenuAnchor(null); navigate("/settings/profile"); }}>
                                <SettingsOutlinedIcon fontSize="small" sx={{ mr: 1.25 }} />用户设置
                            </MenuItem>
                        )}
                        <MenuItem onClick={() => { setUserMenuAnchor(null); onLogout(); }}>
                            <LogoutIcon fontSize="small" sx={{ mr: 1.25 }} />退出登录
                        </MenuItem>
                    </Menu>
                </Toolbar>
            </AppBar>

            <Box sx={{ flex: 1, display: "flex", overflow: "hidden" }}>
                <Outlet />
            </Box>
        </Box>
    );
}

function LoadingScreen() {
    return (
        <Box sx={{ ...fullViewportHeight("minHeight"), display: "grid", placeItems: "center", bgcolor: "#f6f8fb" }}>
            <Box sx={{ textAlign: "center" }}>
                <CircularProgress size={36} />
                <Typography sx={{ mt: 2, color: "text.secondary", fontWeight: 700 }}>
                    正在确认登录状态
                </Typography>
            </Box>
        </Box>
    );
}

function LoggedInInviteNotice({ userInfo, onLogoutToRegister }) {
    const location = useLocation();
    const navigate = useNavigate();
    const inviteCode = new URLSearchParams(location.search || "").get("invite")?.trim() || "";
    const homePath = userInfo?.role === "admin" ? "/admin" : "/";
    const homeLabel = userInfo?.role === "admin" ? "返回管理员控制台" : "返回功能中心";

    return (
        <Box sx={{ flex: 1, overflowY: "auto", display: "grid", placeItems: "center", bgcolor: "#f6f8fb", p: 2.5 }}>
            <Paper elevation={0} sx={{ width: "100%", maxWidth: 460, p: { xs: 3, sm: 4 }, borderRadius: 3, border: "1px solid #dfe7f0" }}>
                <Typography sx={{ color: "#177dff", fontSize: 12, fontWeight: 900, letterSpacing: "0.06em" }}>
                    ALREADY SIGNED IN
                </Typography>
                <Typography component="h1" variant="h5" sx={{ mt: 0.75, color: "#102033", fontWeight: 900 }}>
                    你当前已登录账号
                </Typography>
                <Typography sx={{ mt: 1, color: "#52657c", fontSize: 14, lineHeight: 1.7 }}>
                    当前登录为 <strong>{userInfo?.nickname || userInfo?.username}</strong>（@{userInfo?.username}）。
                    如需使用邀请码注册新账号，请先退出当前账号；退出后会自动保留邀请码并跳转到注册页。
                </Typography>

                {inviteCode && (
                    <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, bgcolor: "#f1f8ff", border: "1px solid #bfe0ff" }}>
                        <Typography variant="caption" sx={{ display: "block", color: "#0f3d8a", fontWeight: 800 }}>
                            已检测到邀请码
                        </Typography>
                        <Typography sx={{ mt: 0.25, fontFamily: "monospace", fontSize: 18, fontWeight: 900, letterSpacing: "0.06em", color: "#102033" }}>
                            {inviteCode.toUpperCase()}
                        </Typography>
                    </Box>
                )}

                <Stack spacing={1.25} sx={{ mt: 3 }}>
                    <Button
                        fullWidth
                        variant="contained"
                        size="large"
                        onClick={() => onLogoutToRegister(inviteCode)}
                    >
                        退出当前账号并去注册
                    </Button>
                    <Button
                        fullWidth
                        variant="outlined"
                        onClick={() => navigate(homePath, { replace: true })}
                    >
                        {homeLabel}
                    </Button>
                </Stack>
            </Paper>
        </Box>
    );
}

export default function App() {
    const location = useLocation();
    const navigate = useNavigate();
    const [authLoading, setAuthLoading] = useState(true);
    const [loggedIn, setLoggedIn] = useState(false);
    const [userInfo, setUserInfo] = useState(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const [sessionNotice, setSessionNotice] = useState(null);
    const shareToken = new URLSearchParams(location.search).get("share");
    const bigTwoSummaryToken = location.pathname.match(/^\/games\/big-two\/summary\/([a-f0-9]+)$/i)?.[1];
    const texasHoldemInviteToken = new URLSearchParams(location.search).get("texas");
    const bigTwoInviteToken = new URLSearchParams(location.search).get("bigtwo");
    const douDizhuInviteToken = new URLSearchParams(location.search).get("doudizhu");
    const guandanInviteToken = new URLSearchParams(location.search).get("guandan");
    const guandanScoreInviteToken = readGuandanScoreInviteToken(location.search);
    const mahjongToken = new URLSearchParams(location.search).get("mahjong");

    useEffect(() => {
        if (
            shareToken
            || bigTwoSummaryToken
            || bigTwoInviteToken
            || douDizhuInviteToken
            || guandanInviteToken
            || guandanScoreInviteToken
            || texasHoldemInviteToken
            || mahjongToken
        ) {
            return undefined;
        }

        let active = true;
        api.authStatus()
            .then(({ data }) => {
                if (!active) return;
                if (data.authenticated) {
                    setLoggedIn(true);
                    setUserInfo({ id: data.id, username: data.username, nickname: data.nickname || data.username, role: data.role, membership: data.membership });
                } else {
                    setLoggedIn(false);
                    setUserInfo(null);
                }
            })
            .catch(() => {
                if (!active) return;
                setLoggedIn(false);
                setUserInfo(null);
            })
            .finally(() => {
                if (active) setAuthLoading(false);
            });

        return () => {
            active = false;
        };
    }, [shareToken, bigTwoSummaryToken, bigTwoInviteToken, douDizhuInviteToken, guandanInviteToken, guandanScoreInviteToken, texasHoldemInviteToken, mahjongToken]);

    const refreshUnreadCount = useCallback(async () => {
        try {
            const { data } = await api.getUnreadNotificationCount();
            setUnreadCount(data.count);
        } catch (error) {
            if (error?.response?.status === 401) setUnreadCount(0);
        }
    }, []);

    useEffect(() => {
        if (!loggedIn) return undefined;
        refreshUnreadCount();
        const timer = window.setInterval(refreshUnreadCount, 60_000);
        return () => window.clearInterval(timer);
    }, [loggedIn, refreshUnreadCount]);

    useEffect(() => {
        const handleUnauthorized = () => {
            setLoggedIn(false);
            setUserInfo(null);
            setUnreadCount(0);
            navigate("/login", { replace: true, state: { from: location } });
        };
        window.addEventListener("scorehub:unauthorized", handleUnauthorized);
        return () => window.removeEventListener("scorehub:unauthorized", handleUnauthorized);
    }, [location, navigate]);

    const handleLogin = async () => {
        const { data } = await api.authStatus();
        const nextUser = { id: data.id, username: data.username, nickname: data.nickname || data.username, role: data.role, membership: data.membership };
        setSessionNotice(null);
        setLoggedIn(true);
        setUserInfo(nextUser);

        const requestedLocation = location.state?.from;
        const requestedParams = new URLSearchParams(requestedLocation?.search || "");
        requestedParams.delete("invite");
        const cleanSearch = requestedParams.toString();
        const isAuthEntryPath = requestedLocation?.pathname === "/login" || requestedLocation?.pathname === "/register";
        const requestedPath = requestedLocation && !isAuthEntryPath
            ? `${requestedLocation.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${requestedLocation.hash || ""}`
            : "/";
        const target = nextUser.role === "admin"
            ? "/admin"
            : requestedLocation?.pathname === "/admin" ? "/" : requestedPath;

        navigate(target, { replace: true });
    };

    const handleLogout = async () => {
        try {
            await api.logout();
        } finally {
            setSessionNotice(null);
            setLoggedIn(false);
            setUserInfo(null);
            setUnreadCount(0);
            navigate("/login", { replace: true });
        }
    };

    const handleSessionEnded = useCallback((notice) => {
        setSessionNotice(notice || null);
        setLoggedIn(false);
        setUserInfo(null);
        setUnreadCount(0);
        navigate("/login", { replace: true });
    }, [navigate]);

    const handleLogoutToRegister = async (inviteCode = "") => {
        try {
            await api.logout();
        } finally {
            setLoggedIn(false);
            setUserInfo(null);
            setUnreadCount(0);
            const target = inviteCode
                ? `/register?invite=${encodeURIComponent(inviteCode)}`
                : "/register";
            navigate(target, { replace: true });
        }
    };

    const handleMembershipLoaded = useCallback((membership) => {
        setUserInfo(current => current ? { ...current, membership } : current);
    }, []);

    if (shareToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <PublicShare token={shareToken} />
            </ThemeProvider>
        );
    }

    if (bigTwoSummaryToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <BigTwoPublicSummary token={bigTwoSummaryToken} />
            </ThemeProvider>
        );
    }

    if (bigTwoInviteToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <BigTwoOnlinePublic token={bigTwoInviteToken} />
            </ThemeProvider>
        );
    }

    if (douDizhuInviteToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <DouDizhuOnlinePublic token={douDizhuInviteToken} />
            </ThemeProvider>
        );
    }

    if (guandanInviteToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <GuandanOnlinePublic token={guandanInviteToken} />
            </ThemeProvider>
        );
    }

    if (guandanScoreInviteToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <GuandanScorePublic token={guandanScoreInviteToken} />
            </ThemeProvider>
        );
    }

    if (texasHoldemInviteToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <TexasHoldemPublic token={texasHoldemInviteToken} />
            </ThemeProvider>
        );
    }

    if (mahjongToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <MahjongPublic token={mahjongToken} />
            </ThemeProvider>
        );
    }

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            {authLoading ? (
                <LoadingScreen />
            ) : !loggedIn ? (
                <Routes>
                    <Route
                        path="/login"
                        element={(
                            <Login
                                initialMode="login"
                                onLogin={handleLogin}
                                notice={sessionNotice}
                                onDismissNotice={() => setSessionNotice(null)}
                            />
                        )}
                    />
                    <Route
                        path="/register"
                        element={(
                            <Login
                                initialMode="register"
                                onLogin={handleLogin}
                                notice={sessionNotice}
                                onDismissNotice={() => setSessionNotice(null)}
                            />
                        )}
                    />
                    <Route path="*" element={<Navigate to="/login" replace state={{ from: location }} />} />
                </Routes>
            ) : userInfo?.role === "admin" ? (
                <Routes>
                    <Route
                        path="/login"
                        element={new URLSearchParams(location.search || "").get("invite")
                            ? <Navigate to={`/register${location.search}`} replace />
                            : <Navigate to="/admin" replace />}
                    />
                    <Route
                        element={(
                            <AuthenticatedLayout
                                userInfo={userInfo}
                                unreadCount={unreadCount}
                                onLogout={handleLogout}
                            />
                        )}
                    >
                        <Route
                            path="/admin"
                            element={(
                                <Admin
                                    userInfo={userInfo}
                                    onProfileUpdated={(nickname) => setUserInfo(current => (current ? { ...current, nickname } : current))}
                                    onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}
                                    onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}
                                />
                            )}
                        />
                        <Route path="/register" element={<LoggedInInviteNotice userInfo={userInfo} onLogoutToRegister={handleLogoutToRegister} />} />
                        <Route path="*" element={<Navigate to="/admin" replace />} />
                    </Route>
                </Routes>
            ) : (
                <Routes>
                    <Route
                        path="/login"
                        element={new URLSearchParams(location.search || "").get("invite")
                            ? <Navigate to={`/register${location.search}`} replace />
                            : <Navigate to="/" replace />}
                    />
                    <Route path="/games/big-two/online/:gameId" element={<BigTwoOnlineGame />} />
                    <Route path="/games/dou-dizhu/online/:gameId" element={<DouDizhuOnlineGame />} />
                    <Route path="/games/texas-holdem/online/:gameId" element={<TexasHoldemOnlineGame />} />
                    <Route path="/games/guandan/online/:gameId" element={<GuandanOnlineGame />} />
                    <Route
                        element={(
                            <AuthenticatedLayout
                                userInfo={userInfo}
                                unreadCount={unreadCount}
                                onLogout={handleLogout}
                            />
                        )}
                    >
                        <Route path="/" element={<Dashboard userInfo={userInfo} />} />
                        <Route path="/register" element={<LoggedInInviteNotice userInfo={userInfo} onLogoutToRegister={handleLogoutToRegister} />} />
                        <Route path="/accounting" element={<AccountingHome />} />
                        <Route path="/accounting/activities/:activityId" element={<AccountingActivityPage />} />
                        <Route path="/settings" element={<Navigate to="/settings/profile" replace />} />
                        <Route
                            path="/settings/profile"
                            element={(
                                <Settings
                                    section="profile"
                                    onProfileUpdated={(nickname) => setUserInfo(current => (current ? { ...current, nickname } : current))}
                                    onMembershipLoaded={handleMembershipLoaded}
                                    onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}
                                    onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}
                                    onNotificationsChanged={refreshUnreadCount}
                                />
                            )}
                        />
                        <Route
                            path="/settings/friends"
                            element={(
                                <Settings
                                    section="friends"
                                    onProfileUpdated={(nickname) => setUserInfo(current => (current ? { ...current, nickname } : current))}
                                    onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}
                                    onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}
                                    onNotificationsChanged={refreshUnreadCount}
                                />
                            )}
                        />
                        <Route
                            path="/settings/invites"
                            element={(
                                <Settings
                                    section="invites"
                                    onProfileUpdated={(nickname) => setUserInfo(current => (current ? { ...current, nickname } : current))}
                                    onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}
                                    onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}
                                    onNotificationsChanged={refreshUnreadCount}
                                />
                            )}
                        />
                        <Route
                            path="/settings/security"
                            element={(
                                <Settings
                                    section="security"
                                    onProfileUpdated={(nickname) => setUserInfo(current => (current ? { ...current, nickname } : current))}
                                    onPasswordChanged={() => handleSessionEnded("密码已修改，请使用新密码重新登录")}
                                    onCurrentSessionRevoked={() => handleSessionEnded("当前设备已退出登录，请重新登录")}
                                    onNotificationsChanged={refreshUnreadCount}
                                />
                            )}
                        />
                        <Route path="/notifications" element={<Notifications onNotificationsChanged={refreshUnreadCount} />} />
                        <Route path="/games/big-two" element={<BigTwoHome />} />
                        <Route path="/games/big-two/:gameId" element={<BigTwoGame />} />
                        <Route path="/games/dou-dizhu" element={<DouDizhuHome />} />
                        <Route path="/games/dou-dizhu/:gameId/summary" element={<DouDizhuSummary />} />
                        <Route path="/games/dou-dizhu/:gameId" element={<DouDizhuGame />} />
                        <Route path="/games/billiards" element={<BilliardsHome />} />
                        <Route path="/games/billiards/chinese-eight-ball" element={<ChineseEightBallHome />} />
                        <Route path="/games/billiards/chinese-eight-ball/:gameId" element={<ChineseEightBallGame />} />
                        <Route path="/games/billiards/chase-score" element={<ChaseScoreHome />} />
                        <Route path="/games/billiards/chase-score/:gameId" element={<ChaseScoreGame />} />
                        <Route path="/games/mahjong" element={<MahjongHome />} />
                        <Route path="/games/mahjong/:gameId" element={<MahjongGame />} />
                        <Route path="/games/texas-holdem" element={<TexasHoldemHome />} />
                        <Route path="/games/texas-holdem/:gameId" element={<TexasHoldemGame />} />
                        <Route path="/games/guandan" element={<GuandanHome />} />
                        <Route path="/games/guandan/score/:roomId" element={<GuandanScoreRoom />} />
                        <Route path="/games/guandan/:gameId" element={<GuandanGame />} />
                        <Route path="/investments/stock-cost" element={<StockCostHome />} />
                        <Route path="/investments/stock-cost/:bookId" element={<StockCostBook />} />
                        <Route
                            path="/insights/personal-spending"
                            element={<Dashboard userInfo={userInfo} comingSoonFeature="个人消费统计" />}
                        />
                        <Route path="/admin" element={<Navigate to="/" replace />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Route>
                </Routes>
            )}
        </ThemeProvider>
    );
}
