import { useState } from "react";
import { 
    Box, 
    TextField, 
    Button, 
    Typography, 
    Paper,
    InputAdornment, 
    IconButton,
    CssBaseline,
    Container
} from "@mui/material";
// 引入图标
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LoginIcon from '@mui/icons-material/Login';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';

import axios from "axios";
import { api } from "../api/api";
import SiteFooter from "../components/SiteFooter";
import { fullViewportHeight } from "../utils/viewport";

axios.defaults.withCredentials = true;

// 仅 Vite 开发模式且 client/.env.development.local 配置了测试账号时显示一键登录；生产构建中 DEV 为 false，整段被移除。
const DEV_TEST_ACCOUNT = import.meta.env.DEV
    && import.meta.env.VITE_DEV_TEST_USERNAME
    && import.meta.env.VITE_DEV_TEST_PASSWORD
    ? { username: import.meta.env.VITE_DEV_TEST_USERNAME, password: import.meta.env.VITE_DEV_TEST_PASSWORD }
    : null;

export default function Login({ onLogin }) {
    // --- 逻辑部分保持完全不变 ---
    const [username, setU] = useState("");
    const [password, setP] = useState("");
    const [err, setErr] = useState("");
    const [showPassword, setShowPassword] = useState(false);

    const submit = async (credentials = { username, password }) => {
        try {
            const response = await api.login(credentials.username, credentials.password);
            console.log("登录成功", response.data);
            await onLogin();
        } catch (error) {
            console.error("登录失败", error);
            setErr(error?.response?.status === 429
                ? (error.response.data?.error || "尝试过于频繁，请稍后再试")
                : "用户名或密码错误");
        }
    };
    // -------------------------

    return (
        <Box 
            sx={{ 
                ...fullViewportHeight(), 
                display: "flex", 
                justifyContent: "center", 
                alignItems: "center",
                backgroundColor: "#eef5fc",
                backgroundImage: "radial-gradient(circle at 15% 18%, rgba(24,212,255,0.16), transparent 28%), radial-gradient(circle at 86% 12%, rgba(255,107,74,0.1), transparent 24%), linear-gradient(145deg, #f8fbff 0%, #eef5fc 52%, #e5effb 100%)",
                backgroundSize: "cover",
            }}
        >
            <CssBaseline />
            
            <Container component="main" maxWidth="xs">
                <Paper 
                    elevation={0}
                    sx={{ 
                        p: 4,
                        display: 'flex', 
                        flexDirection: 'column', 
                        alignItems: 'center',
                        borderRadius: 4,
                        backgroundColor: 'rgba(255, 255, 255, 0.97)',
                        backdropFilter: 'blur(18px)',
                        border: '1px solid rgba(204, 220, 238, 0.9)',
                        boxShadow: '0 28px 70px rgba(15, 61, 138, 0.14)',
                    }}
                >
                    {/* 顶部 Logo 区 */}
                    <Box
                        component="img"
                        src="/brand/scorehub-transparent.png"
                        alt="ScoreHub"
                        sx={{
                            width: 340,
                            maxWidth: "108%",
                            height: 108,
                            objectFit: "contain",
                            mb: 0.5,
                            filter: 'drop-shadow(0 8px 16px rgba(23, 125, 255, 0.1))',
                        }}
                    />
                    
                    <Typography component="h1" variant="h4" sx={{ mb: 0.5, fontWeight: 900, color: '#102033' }}>
                        欢迎回来
                    </Typography>
                    <Typography sx={{ mb: 3, color: '#66758a', fontWeight: 700, fontSize: 14 }}>
                        活动算账、牌局记分、多人结算
                    </Typography>

                    <Box component="div" sx={{ mt: 1, width: '100%' }}>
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
                            // 增加图标
                            InputProps={{
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <PersonOutlineIcon color="action" />
                                    </InputAdornment>
                                ),
                            }}
                            sx={{
                                mb: 2,
                                '& .MuiOutlinedInput-root': { borderRadius: 2 },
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
                            // 增加图标
                            InputProps={{
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <LockOutlinedIcon color="action" />
                                    </InputAdornment>
                                ),
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            aria-label="toggle password visibility"
                                            onClick={() => setShowPassword(prev => !prev)}
                                            edge="end"
                                        >
                                            {showPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                )
                            }}
                            // 支持回车登录 (这也是一种 UI/UX 优化)
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') submit();
                            }}
                            sx={{
                                '& .MuiOutlinedInput-root': { borderRadius: 2 },
                            }}
                        />

                        {/* 错误提示优化 */}
                        {err && (
                            <Typography 
                                color="error" 
                                variant="body2" 
                                sx={{ 
                                    mt: 1,
                                    textAlign: 'center',
                                    bgcolor: '#fff0eb',
                                    p: 1,
                                    borderRadius: 2,
                                    fontWeight: 700,
                                }}
                            >
                                {err}
                            </Typography>
                        )}

                        <Button
                            fullWidth
                            variant="contained"
                            onClick={() => submit()}
                            size="large"
                            endIcon={<LoginIcon />} // 增加按钮图标
                            sx={{
                                mt: 4,
                                mb: 2,
                                py: 1.5,
                                fontSize: '1.1rem',
                                fontWeight: 'bold',
                                borderRadius: 2,
                                background: 'linear-gradient(135deg, #18d4ff 0%, #177dff 58%, #246bfe 100%)',
                                boxShadow: '0 16px 30px rgba(23, 125, 255, .26)',
                                transition: 'all 0.3s',
                                '&:hover': {
                                    background: 'linear-gradient(135deg, #20d8ff 0%, #177dff 72%, #246bfe 100%)',
                                    boxShadow: '0 18px 34px rgba(23, 125, 255, .34)',
                                }
                            }}
                        >
                            立即登录
                        </Button>

                        {DEV_TEST_ACCOUNT && (
                            <Button
                                fullWidth
                                variant="outlined"
                                color="warning"
                                onClick={() => submit(DEV_TEST_ACCOUNT)}
                                sx={{ borderRadius: 2, fontWeight: 800, borderStyle: "dashed" }}
                            >
                                开发测试账号登录（{DEV_TEST_ACCOUNT.username}）
                            </Button>
                        )}
                    </Box>
                </Paper>
                
                {/* 底部版权与作者署名 */}
                <Typography variant="body2" color="text.secondary" align="center" sx={{ mt: 4, color: '#75849a' }}>
                    {'Copyright © ScoreHub ' + new Date().getFullYear() + '.'}
                </Typography>
                <SiteFooter compact sx={{ pt: 1 }} />
            </Container>
        </Box>
    );
}
