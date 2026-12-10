import { Box, Stack, Typography } from "@mui/material";
import { texasMode } from "./texasModes";

/** 方形图标块：列表卡片标题左侧 */
export function TexasModeIcon({ playMode, size = 40 }) {
    const mode = texasMode(playMode);
    const { Icon } = mode;
    return (
        <Box aria-hidden sx={{ width: size, height: size, flexShrink: 0, borderRadius: "10px", bgcolor: mode.bg, color: mode.color, display: "grid", placeItems: "center" }}>
            <Icon sx={{ fontSize: size * 0.58 }} />
        </Box>
    );
}

/** 带图标的玩法标签；withHint 时附上一句说明 */
export default function TexasModeBadge({ playMode, withHint = false, size = "medium" }) {
    const mode = texasMode(playMode);
    const { Icon } = mode;
    const small = size === "small";
    return (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ display: "inline-flex", px: small ? 0.9 : 1.1, py: small ? 0.2 : 0.35, borderRadius: 99, bgcolor: mode.bg, color: mode.color, maxWidth: "100%" }}>
            <Icon sx={{ fontSize: small ? 15 : 17 }} />
            <Typography component="span" sx={{ fontSize: small ? 12 : 13, fontWeight: 900, whiteSpace: "nowrap" }}>{mode.label}</Typography>
            {withHint && <Typography component="span" noWrap sx={{ fontSize: small ? 11.5 : 12.5, fontWeight: 700, opacity: 0.8 }}>· {mode.hint}</Typography>}
        </Stack>
    );
}
