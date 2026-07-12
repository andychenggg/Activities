import { useEffect, useState } from "react";
import {
    Typography,
    Button,
    TextField,
    Paper,
    List,
    ListItem,
    ListItemText,
    ListItemButton,
    IconButton,
    Box,
    Dialog,             // ⭐ 新增
    DialogActions,      // ⭐ 新增
    DialogContent,      // ⭐ 新增
    DialogContentText,  // ⭐ 新增
    DialogTitle,        // ⭐ 新增
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import PeopleIcon from '@mui/icons-material/People';
import WarningIcon from '@mui/icons-material/Warning'; // 引入警告图标用于弹窗
import { api } from "../api/api";

export default function Activities({ onSelect, onDelete, selectedId, refreshTrigger }) {
    const [activities, setActivities] = useState([]);
    const [newName, setNewName] = useState("");
    
    // ⭐ 新增：控制删除确认弹窗的状态，存储待删除的ID
    const [deleteId, setDeleteId] = useState(null);

    const load = async () => {
        const res = await api.getActivities();
        setActivities(res.data);
    };

    useEffect(() => {
        load();
    // ⭐ 将 refreshTrigger 加入依赖数组
    // 只要父组件的 refreshTrigger 变了 (0 -> 1 -> 2 ...)，这里就会重新执行 load()
    }, [refreshTrigger]);

    const add = async () => {
        if (!newName.trim()) return;
        await api.createActivity(newName, 0);
        setNewName("");
        load();
    };

    // ⭐ 修改：点击列表删除图标时，只打开弹窗，不直接调 API
    const handleDeleteClick = (id) => {
        setDeleteId(id);
    };

    // ⭐ 新增：用户在弹窗点击“确认”后执行的逻辑
    const confirmDelete = async () => {
        if (deleteId) {
            await api.deleteActivity(deleteId);
            load();
            if (onDelete) onDelete(deleteId);
            setDeleteId(null); // 关闭弹窗
        }
    };

    // ⭐ 新增：关闭弹窗
    const cancelDelete = () => {
        setDeleteId(null);
    };

    return (
        <Box 
            sx={{ 
                width: 280, 
                bgcolor: "#ffffff",
                p: 2,
                display: "flex", 
                flexDirection: "column", 
                minHeight: 0,
                borderRight: "1px solid #dfe7f0",
            }}
        >
            <Box sx={{ px: 0.5, pt: 0.5, pb: 1.5 }}>
                <Typography sx={{ color: "#102033", fontWeight: 800, fontSize: 18 }}>
                    工作台
                </Typography>
                <Typography sx={{ color: "#8491a3", fontSize: 12, mt: 0.25 }}>
                    Activities and settlements
                </Typography>
            </Box>

            {/* 创建活动卡片 */}
            <Paper 
                elevation={0}
                sx={{
                    p: 1.5,
                    mb: 3,
                    borderRadius: 2,
                    bgcolor: "#f7faff",
                    border: "1px solid #dce9f7",
                    boxShadow: "0 10px 24px rgba(15,61,138,0.07)",
                }}
            >
                <TextField
                    label="新活动名"
                    value={newName}
                    size="small"
                    fullWidth
                    variant="outlined"
                    InputLabelProps={{ sx: { color: "#66758a" } }}
                    InputProps={{
                        sx: {
                            color: "#102033",
                            bgcolor: "#ffffff",
                            borderRadius: 2,
                            "& .MuiOutlinedInput-notchedOutline": {
                                borderColor: "#cbd8e7",
                            },
                            "&:hover .MuiOutlinedInput-notchedOutline": {
                                borderColor: "#7eb5ff",
                            },
                            "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                                borderColor: "#177dff",
                            },
                        },
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            add();
                        }
                    }}
                    onChange={(e) => setNewName(e.target.value)}
                />
                <Button 
                    variant="contained" 
                    color="primary"
                    startIcon={<AddCircleOutlineIcon />}
                    sx={{
                        mt: 1.5,
                        py: 1,
                        borderRadius: 2,
                        background: "linear-gradient(135deg, #18d4ff 0%, #177dff 54%, #246bfe 100%)",
                        boxShadow: "0 12px 22px rgba(23,125,255,0.28)",
                    }}
                    onClick={add} 
                    fullWidth
                >
                    创建新活动
                </Button>
            </Paper>

            <Typography variant="h6" sx={{ mb: 1, color: "#33445a", fontWeight: 800, fontSize: 16 }}>
                所有活动
            </Typography>

            <Box
                sx={{
                    flex: 1,
                    overflowY: "auto",
                    minHeight: 0,
                    pr: 0.5,
                    "&::-webkit-scrollbar": { width: '6px' },
                    "&::-webkit-scrollbar-thumb": { 
                        bgcolor: "#cbd8e7",
                        borderRadius: '999px'
                    },
                }}
            >
                <List disablePadding>
                    {activities.map((a) => (
                        <ListItem
                            key={a.id}
                            disablePadding
                            secondaryAction={
                                <IconButton 
                                    size="small" 
                                    edge="end" 
                                    aria-label="delete"
                                    sx={{ 
                                        color: "#dc6670",
                                        opacity: 0.68,
                                        mr: 0.25,
                                        '&:hover': {
                                            opacity: 1,
                                            bgcolor: "#fff0f1",
                                        }
                                    }}
                                    // ⭐ 修改：这里调用 handleDeleteClick 而不是直接 remove
                                    onClick={() => handleDeleteClick(a.id)}
                                >
                                    <DeleteIcon fontSize="small" />
                                </IconButton>
                            }
                        >
                            <ListItemButton 
                                onClick={() => onSelect(a.id)}
                                selected={a.id === selectedId}
                                sx={{
                                    borderRadius: 2,
                                    my: 0.75,
                                    py: 1.25,
                                    pr: 5,
                                    color: "#33445a",
                                    border: "1px solid transparent",
                                    '&.Mui-selected': { 
                                        bgcolor: "#eaf3ff",
                                        borderColor: "#c9e0ff",
                                        boxShadow: "inset 3px 0 0 #177dff",
                                    },
                                    '&.Mui-selected .MuiListItemText-primary': {
                                        fontWeight: 700,
                                        color: "#0f63d8",
                                    },
                                    '&.Mui-selected .MuiListItemText-secondary': {
                                        color: "#5f7188",
                                    },
                                    '&:hover': {
                                        bgcolor: "#f4f8fc",
                                    },
                                }}
                            >
                                <PeopleIcon sx={{ color: a.id === selectedId ? "#177dff" : "#93a3b7", mr: 1, opacity: 1 }} />
                                <ListItemText
                                    primary={a.name}
                                    secondary={`人数: ${a.num_people}`}
                                    sx={{ ml: 1 }}
                                    primaryTypographyProps={{ 
                                        fontWeight: 600, 
                                        fontSize: '1rem',
                                        noWrap: true,
                                        color: "inherit",
                                    }}
                                    secondaryTypographyProps={{
                                        fontSize: '0.8rem', 
                                        color: "#8491a3",
                                    }}
                                />
                            </ListItemButton>
                        </ListItem>
                    ))}
                </List>
            </Box>

            {/* ⭐⭐⭐ 新增：删除确认弹窗 ⭐⭐⭐ */}
            <Dialog
                open={!!deleteId} // 只要 deleteId 不为 null，就显示弹窗
                onClose={cancelDelete}
                aria-labelledby="alert-dialog-title"
                aria-describedby="alert-dialog-description"
                PaperProps={{
                    sx: { borderRadius: 2, padding: 1 } // 让弹窗也圆润一点
                }}
            >
                <DialogTitle id="alert-dialog-title" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <WarningIcon color="warning" />
                    确认删除此活动？
                </DialogTitle>
                <DialogContent>
                    <DialogContentText id="alert-dialog-description">
                        删除后，该活动下的所有人员和账单数据都将无法恢复。
                        <br/>
                        您确定要继续吗？
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={cancelDelete} color="inherit">
                        取消
                    </Button>
                    <Button onClick={confirmDelete} color="error" variant="contained" autoFocus>
                        确认删除
                    </Button>
                </DialogActions>
            </Dialog>

        </Box>
    );
}
