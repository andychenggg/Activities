import { useState } from "react";
import { Box, Button, Collapse, Dialog, Link, Paper, Stack, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutoStoriesOutlinedIcon from "@mui/icons-material/AutoStoriesOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import GitHubIcon from "@mui/icons-material/GitHub";
import { useNavigate } from "react-router-dom";
import { siteInfo } from "../../config/siteInfo";
import ContactEmail from "../ContactEmail";
import { fullViewportHeight } from "../../utils/viewport";

// 桌球指南共用版式。插图全部是真实页面截图，由 client/scripts/capture-billiards-guide.cjs 生成，
// 示例比分经 server/chinese-eight-ball.js / server/chase-score.js 计算，图上按钮与数字和真实使用一致。
const billiardsShot = (name) => `/guide/billiards/${name}.jpg`;

export function SectionTitle({ children, accent }) {
    const line = { flex: 1, height: "1px", background: `linear-gradient(90deg, transparent, ${accent}66)` };
    return (
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1.75 }}>
            <Box sx={line} />
            <Typography component="h3" sx={{ fontSize: 16.5, fontWeight: 900, color: "#102033", whiteSpace: "nowrap" }}>{children}</Typography>
            <Box sx={{ ...line, transform: "scaleX(-1)" }} />
        </Stack>
    );
}

export const Note = ({ children, label = "注意" }) => (
    <Typography sx={{ mt: 1, fontSize: 12.5, color: "#66758a", lineHeight: 1.65 }}>
        <Box component="span" sx={{ fontWeight: 900, color: "#8a6500" }}>{label}：</Box>{children}
    </Typography>
);

/**
 * 真实页面截图，统一圆角描边；横屏记分台截图用更宽的 maxWidth。
 * 点击全屏查看：竖着拿手机看横屏截图时自动旋转 90°，铺满屏幕高度，否则放大后和原图一样小。
 */
export function Shot({ name, alt, maxWidth = 390 }) {
    const [zoom, setZoom] = useState(null);
    const src = billiardsShot(name);
    const open = (event) => {
        const img = event.currentTarget;
        const rotate = img.naturalWidth > img.naturalHeight * 1.2 && window.innerHeight > window.innerWidth;
        setZoom({ rotate });
    };
    const close = () => setZoom(null);
    const rotatedSx = {
        position: "absolute",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%) rotate(90deg)",
        width: "auto",
        height: "auto",
        maxWidth: "calc(100dvh - 24px)",
        maxHeight: "calc(100vw - 24px)",
    };
    return (
        <>
            <Box
                component="img"
                src={src}
                alt={alt}
                loading="lazy"
                onClick={open}
                sx={{ display: "block", width: "100%", maxWidth, mx: "auto", height: "auto", cursor: "zoom-in", borderRadius: "10px", border: "1px solid #e3ebf2", boxShadow: "0 6px 18px rgba(16,32,51,.06)", bgcolor: "#f6f8fb" }}
            />
            <Dialog fullScreen open={Boolean(zoom)} onClose={close} PaperProps={{ onClick: close, sx: { bgcolor: "rgba(10,16,26,.94)", cursor: "zoom-out", overflow: "hidden" } }}>
                <Box sx={{ position: "relative", width: "100%", ...fullViewportHeight(), display: "grid", placeItems: "center" }}>
                    <Box
                        component="img"
                        src={src}
                        alt={alt}
                        sx={{ display: "block", borderRadius: "8px", ...(zoom?.rotate ? rotatedSx : { maxWidth: "calc(100vw - 16px)", maxHeight: "calc(100dvh - 16px)", objectFit: "contain" }) }}
                    />
                    <Typography sx={{ position: "absolute", bottom: "max(12px, env(safe-area-inset-bottom))", left: 0, right: 0, textAlign: "center", color: "rgba(255,255,255,.7)", fontSize: 12.5 }}>点任意处关闭</Typography>
                </Box>
            </Dialog>
        </>
    );
}

const Paragraph = ({ children }) => <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>{children}</Typography>;

const MORE_GAMES = [
    { label: "桌球记分首页", path: "/games/billiards" },
    { label: "斗地主记分", path: "/games/dou-dizhu" },
    { label: "锄大D记分", path: "/games/big-two" },
    { label: "活动算账", path: "/accounting" },
];

/**
 * 一份完整指南，内容由 content 提供：
 * intro / overview / fit / steps / ruleGroups / defaultSteps / defaultNote / cases / features / feedbackSubject / cta
 */
export default function BilliardsGuide({ open, onToggle, onCreate, accent, tint, title, content }) {
    const navigate = useNavigate();
    const { intro, overview, fit, steps, ruleIntro, ruleGroups, defaultSteps, defaultNote, cases, features, cta, feedbackSubject } = content;
    return (
        <Paper elevation={0} data-guide="guide-card" sx={{ mb: 2.5, borderRadius: "12px", border: "1px solid #dfe7f0", overflow: "hidden", bgcolor: "#fff" }}>
            <Stack direction="row" alignItems="center" spacing={1.25} sx={{ px: { xs: 2, md: 3 }, py: 1.75, borderBottom: open ? `1px solid ${tint}` : 0, bgcolor: `${tint}80` }}>
                <AutoStoriesOutlinedIcon sx={{ color: accent }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 900, color: "#102033" }}>{title}</Typography>
                    {!open && <Typography sx={{ fontSize: 12.5, color: "#8491a3" }} noWrap>适合什么场景、怎么记、算分规则、好用的功能</Typography>}
                </Box>
                <Button size="small" onClick={onToggle} endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />} sx={{ flexShrink: 0, color: accent, fontWeight: 800 }}>
                    {open ? "收起" : "展开指南"}
                </Button>
            </Stack>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ px: { xs: 2, md: 3 }, py: { xs: 2.5, md: 3 }, maxWidth: 880, mx: "auto" }}>
                    {/* 开头：作者自述 + 一图看懂 */}
                    <Box sx={{ mb: 2 }}>
                        {intro.map(line => <Typography key={line} sx={{ fontSize: 14, color: "#33445a", lineHeight: 1.8, "& + &": { mt: 0.5 } }}>{line}</Typography>)}
                        <Typography sx={{ mt: 0.75, fontSize: 12.5, color: "#8491a3" }}>下面的图都是真实页面截图，照着点就行；点图片可放大。</Typography>
                    </Box>
                    <Shot name={overview.image} alt={overview.alt} maxWidth={640} />
                    <Typography sx={{ mt: 0.75, fontSize: 12, color: "#8491a3", lineHeight: 1.6 }}>{overview.caption}</Typography>
                    <Box sx={{ mt: 1.75, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#effaf4" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#197444" }}>适合你，如果……</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>{fit.good}</Typography>
                        </Box>
                        <Box sx={{ p: 1.25, borderRadius: 2, bgcolor: "#f7f9fc" }}>
                            <Typography sx={{ fontWeight: 900, fontSize: 13.5, color: "#66758a" }}>暂时不适合</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 13, color: "#66758a", lineHeight: 1.7 }}>{fit.bad}</Typography>
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle accent={accent}>{steps.length} 步上手</SectionTitle>
                        <Stack spacing={3}>
                            {steps.map((step, index) => (
                                <Box key={step.title}>
                                    <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
                                        <Box sx={{ width: 24, height: 24, flexShrink: 0, borderRadius: "50%", bgcolor: accent, color: "#fff", display: "grid", placeItems: "center", fontSize: 13, fontWeight: 900 }}>{index + 1}</Box>
                                        <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{step.title}</Typography>
                                    </Stack>
                                    <Typography sx={{ mb: 1, fontSize: 13, color: "#66758a", lineHeight: 1.65 }}>{step.text}</Typography>
                                    <Shot name={step.image} alt={step.title} maxWidth={step.wide ? 640 : 390} />
                                </Box>
                            ))}
                        </Stack>
                        {onCreate && <Box sx={{ mt: 2.5, textAlign: "center" }}><Button variant="contained" startIcon={<AddIcon />} onClick={onCreate} sx={{ bgcolor: accent, "&:hover": { bgcolor: accent, filter: "brightness(.92)" } }}>{cta}</Button></Box>}
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle accent={accent}>规则概览</SectionTitle>
                        <Typography sx={{ mb: 1.5, fontSize: 13.5, color: "#33445a" }}>{ruleIntro}</Typography>
                        <Stack spacing={1.75}>
                            {ruleGroups.map(group => (
                                <Box key={group.name}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: accent, mb: 0.5 }}>【{group.name}】</Typography>
                                    <Stack spacing={0.4}>
                                        {group.items.map(([name, scene, text]) => (
                                            <Stack key={name} direction="row" spacing={0.75}>
                                                <Box sx={{ mt: "0.72em", width: 5, height: 5, flexShrink: 0, borderRadius: "50%", bgcolor: accent }} />
                                                <Typography sx={{ fontSize: 13.5, color: "#33445a", lineHeight: 1.7 }}>
                                                    <Box component="b" sx={{ fontWeight: 900, color: "#102033" }}>{name}{scene ? `（${scene}）` : ""}</Box>：{text}
                                                </Typography>
                                            </Stack>
                                        ))}
                                    </Stack>
                                    {group.note && <Note>{group.note}</Note>}
                                </Box>
                            ))}
                        </Stack>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle accent={accent}>默认规则详解</SectionTitle>
                        <Stack spacing={0.6}>
                            {defaultSteps.map((text, index) => (
                                <Stack key={text} direction="row" spacing={1}>
                                    <Box sx={{ mt: "0.2em", width: 20, height: 20, flexShrink: 0, borderRadius: "50%", bgcolor: `${tint}`, color: accent, display: "grid", placeItems: "center", fontSize: 12, fontWeight: 900 }}>{index + 1}</Box>
                                    <Paragraph>{text}</Paragraph>
                                </Stack>
                            ))}
                        </Stack>
                        {defaultNote && <Note>{defaultNote}</Note>}

                        <Typography sx={{ mt: 2.25, mb: 1, fontSize: 13.5, fontWeight: 900, color: accent }}>【特殊案例】</Typography>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
                            {cases.map(item => (
                                <Box key={item.title}>
                                    <Typography sx={{ fontSize: 13.5, fontWeight: 900, color: "#102033" }}>{item.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 0.75, fontSize: 12.5, color: "#66758a", lineHeight: 1.6 }}>{item.text}</Typography>
                                    <Shot name={item.image} alt={item.title} maxWidth={item.wide ? 640 : 390} />
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    <Box sx={{ mt: 4 }}>
                        <SectionTitle accent={accent}>你可能不知道的功能</SectionTitle>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
                            {features.map(feature => (
                                <Box key={feature.title} sx={{ p: 1.5, borderRadius: 2, border: "1px solid #e3ebf2" }}>
                                    <Typography sx={{ fontWeight: 900, color: "#102033", fontSize: 14.5 }}>{feature.title}</Typography>
                                    <Typography sx={{ mt: 0.25, mb: 1, fontSize: 13, color: "#66758a", lineHeight: 1.6 }}>{feature.text}</Typography>
                                    {feature.image && <Shot name={feature.image} alt={feature.title} maxWidth={feature.wide ? 640 : 390} />}
                                    <Typography sx={{ mt: 0.75, fontSize: 11.5, color: accent, fontWeight: 800 }}>在哪：{feature.where}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>

                    {/* 结尾：号召 + 网址 + 关注作者 + 更多玩法 */}
                    <Box sx={{ mt: 4 }}>
                        <SectionTitle accent={accent}>下次打球就用它</SectionTitle>
                        <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: `${tint}80`, border: `1px solid ${tint}` }}>
                            <Typography sx={{ fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>手机浏览器打开网址就能用，不用下载；添加到主屏幕后横屏记分更清爽。</Typography>
                            <Typography sx={{ mt: 0.5, fontSize: 16, fontWeight: 900, color: accent, letterSpacing: ".01em" }}>{siteInfo.siteUrl}</Typography>
                        </Box>
                        <Box sx={{ mt: 1.25, p: 1.75, borderRadius: 2, border: "1px solid #e3ebf2" }}>
                            <Typography sx={{ fontSize: 13, color: "#33445a", lineHeight: 1.7 }}>觉得好用？关注作者、提建议，就是对我最好的鼓励～</Typography>
                            <Button size="small" variant="outlined" startIcon={<GitHubIcon />} component={Link} href={siteInfo.author.githubUrl} target="_blank" rel="noopener noreferrer" sx={{ mt: 1, color: accent, borderColor: accent }}>关注作者</Button>
                            <Box sx={{ mt: 1 }}>
                                <ContactEmail subject={feedbackSubject} label="提建议" fontSize={13} sx={{ justifyContent: "flex-start" }} />
                            </Box>
                        </Box>
                        <Typography sx={{ mt: 2, mb: 0.75, fontSize: 13, fontWeight: 900, color: "#66758a" }}>更多聚会玩法</Typography>
                        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", sm: "repeat(4, minmax(0, 1fr))" }, gap: 0.75 }}>
                            {MORE_GAMES.map(game => (
                                <Button key={game.path} size="small" onClick={() => navigate(game.path)} sx={{ borderRadius: 2, bgcolor: "#f6f8fb", color: "#33445a", fontWeight: 800, py: 0.9 }}>{game.label}</Button>
                            ))}
                        </Box>
                    </Box>
                </Box>
            </Collapse>
        </Paper>
    );
}
