import { useEffect, useState, useRef } from "react";
import {
    Box,
    Paper,
    Drawer,
    IconButton,
    AppBar,
    Toolbar,
    Typography,
    useMediaQuery,
    Button,
    CssBaseline,
    ThemeProvider,
    createTheme,
    alpha
} from "@mui/material";

import MenuIcon from "@mui/icons-material/Menu";
import LogoutIcon from '@mui/icons-material/Logout'; // 引入退出图标
import Activities from "./pages/Activities";
import ActivityDetail from "./pages/ActivityDetail";
import Login from "./pages/Login";
import Admin from "./pages/Admin";
import PublicShare from "./pages/PublicShare";
import { api } from "./api/api";

// 创建一个自定义主题（可选，为了更好的默认字体和颜色）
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
        h3: {
            letterSpacing: 0,
        },
        h4: {
            letterSpacing: 0,
        },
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
                root: {
                    backgroundImage: "none",
                },
            },
        },
        MuiTextField: {
            defaultProps: {
                variant: "outlined",
            },
        },
    }
});

export default function App() {
    const [selectedId, setSelectedId] = useState(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [loggedIn, setLoggedIn] = useState(false);
    const [userInfo, setUserInfo] = useState(null);
    const [view, setView] = useState("main"); // main | admin
    // ⭐ 新增：用于控制左侧列表刷新的信号
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const shareToken = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("share") : null;
    // 小于 900px 视为移动端
    const isMobile = useMediaQuery("(max-width: 900px)");
    const sidebarWidth = 280; // 调整为更精致的宽度

    // 管理员强制进入 admin 视图
    const effectiveView = userInfo?.role === 'admin' ? 'admin' : view;

    const selectedIdRef = useRef(null);

    const checkLogin = async () => {
        if (shareToken) return;
        try {
            const { data } = await api.authStatus();
            if (!data.authenticated) {
                setLoggedIn(false);
                setUserInfo(null);
                setView("main");
                return;
            }
            setLoggedIn(true);
            setUserInfo({ id: data.id, username: data.username, role: data.role });
            // 管理员默认进入 admin 视图，禁止访问普通工作台
            setView(data.role === 'admin' ? 'admin' : 'main');
        } catch {
            setLoggedIn(false);
            setUserInfo(null);
            setView("main");
        }
    };

    useEffect(() => {
        checkLogin();
    }, []);

    useEffect(() => {
        selectedIdRef.current = selectedId;
    }, [selectedId]);

    // ⭐ 新增：触发刷新的函数
    const handleActivityUpdate = () => {
        setRefreshTrigger(prev => prev + 1);
    };

    // 公共分享视图（无顶栏/菜单）
    if (shareToken) {
        return (
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <PublicShare token={shareToken} />
            </ThemeProvider>
        );
    }

    if (!loggedIn) {
        return <Login onLogin={checkLogin} />;
    }

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline /> {/* 重置 CSS，应用背景色 */}
            
            <Box sx={{ height: "100vh", display: "flex", flexDirection: "column", bgcolor: 'background.default' }}>

                {/* 顶部导航栏 */}
                <AppBar 
                    position="static" 
                    elevation={0}
                    sx={{
                        color: 'text.primary',
                        background: 'rgba(255, 255, 255, 0.96)',
                        borderBottom: '1px solid #dfe7f0',
                        boxShadow: '0 8px 24px rgba(15, 61, 138, 0.08)',
                        backdropFilter: 'blur(16px)',
                    }}
                >
                    <Toolbar sx={{ minHeight: 72, px: { xs: 2, md: 3 }, gap: 1 }}>
                        {/* 移动端菜单按钮 */}
                        {isMobile && (
                            <IconButton
                                onClick={() => setDrawerOpen(true)}
                                edge="start"
                                sx={{ mr: 0.5, color: '#102033' }}
                            >
                                <MenuIcon />
                            </IconButton>
                        )}

                        {/* Logo 和 标题 */}
                        <Box sx={{ display: 'flex', alignItems: 'center', flexGrow: 1, minWidth: 0 }}>
                            <Box
                                component="img"
                                src="/brand/scorehub-transparent.png"
                                alt="ScoreHub"
                                sx={{
                                    width: { xs: 176, sm: 248 },
                                    height: { xs: 48, sm: 54 },
                                    objectFit: 'contain',
                                    objectPosition: 'left center',
                                    filter: 'drop-shadow(0 5px 10px rgba(23, 125, 255, 0.12))',
                                }}
                            />
                            <Box
                                sx={{
                                    ml: 2,
                                    pl: 2,
                                    borderLeft: '1px solid #dfe7f0',
                                    display: { xs: 'none', md: 'block' },
                                }}
                            >
                                <Typography sx={{ color: '#33445a', fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
                                    活动算账、牌局记分、多人结算
                                </Typography>
                                <Typography sx={{ color: '#8491a3', fontSize: 12, mt: 0.25 }}>
                                    Session scoring and settlement workspace
                                </Typography>
                            </Box>
                        </Box>

                        {userInfo?.role === 'admin' && (
                            <Typography sx={{ mr: 2, color: '#66758a', fontWeight: 700, display: { xs: 'none', sm: 'block' } }}>
                                管理员模式
                            </Typography>
                        )}

                        {/* 退出按钮 - 优化为半透明按钮 */}
                        <Button
                            startIcon={<LogoutIcon />}
                            sx={{ 
                                color: '#33445a',
                                bgcolor: alpha('#177dff', 0.06),
                                border: '1px solid #d7e4f3',
                                px: 2,
                                py: 1,
                                '&:hover': {
                                    color: '#0f63d8',
                                    bgcolor: alpha('#177dff', 0.1),
                                    borderColor: '#9fc8ff',
                                }
                            }}
                            onClick={async () => {
                                await api.logout();
                                setLoggedIn(false);
                                setSelectedId(null);
                                setUserInfo(null);
                                setView("main");
                            }}
                        >
                            退出登录
                        </Button>
                    </Toolbar>
                </AppBar>

                {/* 主区域布局 */}
                <Box sx={{ flex: 1, display: "flex", overflow: "hidden" }}>

                    {effectiveView === "admin" ? (
                        <Admin onBack={() => setView("main")} userInfo={userInfo} />
                    ) : (
                        <>
                            {/* PC 左侧侧栏 */}
                            {!isMobile && (
                                <Paper
                                    elevation={0}
                                    sx={{
                                        width: sidebarWidth,
                                        height: "100%",
                                        display: "flex",
                                        flexDirection: "column",
                                        borderRadius: 0,
                                        borderRight: '1px solid #dfe7f0',
                                        backgroundColor: "#ffffff",
                                        boxShadow: '8px 0 24px rgba(15, 61, 138, 0.05)',
                                        overflow: "hidden",
                                        zIndex: 1,
                                    }}
                                >
                                    <Activities
                                        selectedId={selectedId}
                                        onSelect={(id) => setSelectedId(id)}
                                        onDelete={(deletedId) => {
                                            if (deletedId === selectedIdRef.current) {
                                                setSelectedId(null);
                                            }
                                            handleActivityUpdate(); // 删除时也可以触发一下刷新以防万一
                                        }}
                                        // ⭐ 传入刷新信号
                                        refreshTrigger={refreshTrigger}
                                    />
                                </Paper>
                            )}


                            {/* Mobile 抽屉侧栏 */}
                            {isMobile && (
                                <Drawer 
                                    open={drawerOpen} 
                                    onClose={() => setDrawerOpen(false)}
                                    PaperProps={{
                                        sx: {
                                            width: sidebarWidth,
                                            bgcolor: '#ffffff',
                                            borderRight: '1px solid #dfe7f0',
                                        }
                                    }}
                                >
                                    <Box sx={{ height: "100vh", display: "flex", flexDirection: "column" }}>
                                        <Activities
                                            selectedId={selectedId}
                                            onSelect={(id) => {
                                                setSelectedId(id);
                                                setDrawerOpen(false);
                                            }}
                                            onDelete={(deletedId) => {
                                                if (deletedId === selectedIdRef.current) {
                                                    setSelectedId(null);
                                                }
                                                handleActivityUpdate();
                                            }}
                                            // ⭐ 传入刷新信号
                                            refreshTrigger={refreshTrigger}
                                        />
                                    </Box>
                                </Drawer>
                            )}

                            {/* 右侧内容区 */}
                            <Box 
                                sx={{ 
                                    flex: 1, 
                                    overflowY: "auto", 
                                    p: isMobile ? 2 : 4,
                                    backgroundColor: '#f6f8fb',
                                    backgroundImage: 'radial-gradient(rgba(23,125,255,0.08) 1px, transparent 1px), linear-gradient(180deg, rgba(232,243,255,0.92), rgba(246,248,251,0.72) 280px)',
                                    backgroundSize: '22px 22px, 100% 100%',
                                }}
                            >
                                {!selectedId && (
                                    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                                        <Box
                                            component="img"
                                            src="/brand/scorehub-transparent.png"
                                            alt="ScoreHub"
                                            sx={{ width: { xs: 220, sm: 320 }, maxWidth: '80%', mb: 3, opacity: 0.92 }}
                                        />
                                        <Typography variant="h5" sx={{ fontWeight: 800, color: 'text.primary' }}>
                                            选择一个活动开始结算
                                        </Typography>
                                        <Typography sx={{ mt: 1, color: 'text.secondary', maxWidth: 420 }}>
                                            从左侧选择已有活动，或创建一个新的多人账本。
                                        </Typography>
                                    </Box>
                                )}

                                {selectedId && (
                                    <ActivityDetail 
                                        id={selectedId} 
                                        goBack={() => setSelectedId(null)}
                                        // ⭐ 传入回调函数，当详情页更新名字时调用
                                        onUpdate={handleActivityUpdate} 
                                    />
                                )}
                            </Box>
                        </>
                    )}
                </Box>
            </Box>
        </ThemeProvider>
    );
}
