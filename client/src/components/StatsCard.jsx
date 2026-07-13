import { 
    Card, 
    CardContent, 
    Typography, 
    Table, 
    TableBody, 
    TableCell, 
    TableRow, 
    Grid, 
    useTheme,
    Button,
    Dialog,
    DialogTitle,
    DialogContent,
    IconButton,
    Box,
    Stack
} from "@mui/material";
import CurrencyExchangeIcon from '@mui/icons-material/CurrencyExchange';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import { useState } from "react";

export default function StatsCard({ stats, isMobile }) {
    const theme = useTheme();
    const [openPlan, setOpenPlan] = useState(false);
    const [transferPlan, setTransferPlan] = useState([]);

    if (!stats) return null;

    // 格式化金额
    const formatAmount = (num) => `￥${Number(num).toFixed(2)}`;
    const transferTotal = transferPlan.reduce((total, transfer) => total + Number(transfer.amount), 0);

    // ⭐ 核心算法：生成最小转账列表
    const generatePlan = () => {
        let debtors = [];
        let creditors = [];

        // 1. 计算每个人的净余额，并分类
        stats.persons.forEach(p => {
            // 余额 = 已支付 - 应支付
            const balance = Number(p.total_spent) - Number(p.should_pay);
            // 这里为了计算方便，保留2位小数精度，防止浮点数误差
            const val = Math.round(balance * 100) / 100;

            if (val < -0.01) {
                debtors.push({ name: p.name, amount: val }); // amount 是负数
            } else if (val > 0.01) {
                creditors.push({ name: p.name, amount: val }); // amount 是正数
            }
        });

        // 2. 排序：按绝对值从大到小排序（贪心策略：优先解决大额）
        debtors.sort((a, b) => a.amount - b.amount); // 负数越小，绝对值越大，升序排列即可 (e.g. -100, -50)
        creditors.sort((a, b) => b.amount - a.amount); // 正数越大，绝对值越大，降序

        const transactions = [];
        let i = 0; // debtor index
        let j = 0; // creditor index

        // 3. 双指针匹配
        while (i < debtors.length && j < creditors.length) {
            let debtor = debtors[i];
            let creditor = creditors[j];

            // 欠款绝对值 vs 收款绝对值
            let debitAmt = Math.abs(debtor.amount);
            let creditAmt = creditor.amount;

            // 找出本次能转的最小金额（要么还清，要么收满）
            let transferAmount = Math.min(debitAmt, creditAmt);
            
            // 记录转账
            if (transferAmount > 0) {
                transactions.push({
                    from: debtor.name,
                    to: creditor.name,
                    amount: transferAmount
                });
            }

            // 更新余额
            debtor.amount += transferAmount;
            creditor.amount -= transferAmount;

            // 处理精度问题
            debtor.amount = Math.round(debtor.amount * 100) / 100;
            creditor.amount = Math.round(creditor.amount * 100) / 100;

            // 如果欠款人还清了，处理下一个欠款人
            if (Math.abs(debtor.amount) < 0.01) {
                i++;
            }
            // 如果收款人收满了，处理下一个收款人
            if (Math.abs(creditor.amount) < 0.01) {
                j++;
            }
        }

        setTransferPlan(transactions);
        setOpenPlan(true);
    };

    return (
        <>
            <Card 
                elevation={0}
                sx={{ 
                    my: isMobile ? 2 : 3,
                    borderRadius: 4,
                    border: `1px solid ${theme.palette.divider}`,
                    background: '#fff',
                    color: theme.palette.text.primary,
                    position: 'relative',
                    overflow: 'hidden',
                    boxShadow: '0 22px 54px rgba(15,23,42,0.08)',
                }}
            >
                <CardContent
                    sx={{
                        background: 'linear-gradient(135deg, #0b1220 0%, #12326f 58%, #177dff 100%)',
                        color: '#fff',
                        p: isMobile ? 2.5 : 3,
                    }}
                >
                    <Grid container spacing={isMobile ? 1 : 2} alignItems="center">
                        <Grid item xs={12} sm={4}>
                            <Typography sx={{ fontWeight: 800, color: 'rgba(255,255,255,0.72)', fontSize: 14, mb: 0.5 }}>
                                总支出
                            </Typography>
                            <Typography variant={isMobile ? "h6" : "h5"} sx={{ fontWeight: 850 }}>
                                当前活动累计
                            </Typography>
                        </Grid>
                        <Grid item xs={12} sm={8}>
                            <Typography variant={isMobile ? "h4" : "h3"} component="div" sx={{ fontWeight: 950, color: 'white', lineHeight: 1 }}>
                                {formatAmount(stats.totalExpense)}
                            </Typography>
                        </Grid>
                    </Grid>

                    {/* ⭐ 新增：推荐转账方案按钮 */}
                    <Box sx={{ mt: 2, display: 'flex', justifyContent: 'flex-end' }}>
                         <Button 
                            variant="contained" 
                            color="secondary" // 使用次级色（如粉色/橙色）形成对比
                            startIcon={<CurrencyExchangeIcon />}
                            onClick={generatePlan}
                            sx={{ 
                                fontWeight: 'bold',
                                boxShadow: '0 14px 28px rgba(0,0,0,0.18)',
                                background: 'white',
                                color: '#0f3d8a',
                                px: 2.5,
                                '&:hover': {
                                    background: '#eef7ff'
                                }
                            }}
                         >
                             查看最佳平账方案
                         </Button>
                    </Box>
                </CardContent>
                
                <CardContent sx={{ bgcolor: theme.palette.background.paper, color: theme.palette.text.primary, pt: isMobile ? 2 : 2.5, px: isMobile ? 2 : 3 }}>
                    <Typography variant="h6" sx={{ mb: 2, fontWeight: 850 }}>
                        结算详情
                    </Typography>
                    <Table size={isMobile ? "small" : "medium"} sx={{ '& td': { borderColor: '#edf2f7' } }}>
                        <TableBody>
                            {stats.persons.map((p) => {
                                // 修正后的余额计算
                                const balance = Number(p.total_spent) - Number(p.should_pay);
                                
                                const balanceColor = balance > 0.01
                                    ? theme.palette.success.main 
                                    : balance < -0.01
                                        ? theme.palette.error.main 
                                        : theme.palette.text.secondary;

                                return (
                                    <TableRow key={p.person_id} sx={{ '&:last-child td': { border: 0 } }}>
                                        <TableCell sx={{ fontWeight: 800, width: '30%' }}>{p.name}</TableCell>
                                        <TableCell sx={{ color: theme.palette.text.secondary }}>
                                            总付: {formatAmount(p.total_spent)}
                                        </TableCell>
                                        <TableCell sx={{ width: '30%', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                            总结算: 
                                            <span style={{ color: balanceColor, marginLeft: '8px' }}>
                                                {formatAmount(balance)}
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>

            {/* ⭐⭐⭐ 弹窗：展示转账方案 ⭐⭐⭐ */}
            <Dialog 
                open={openPlan} 
                onClose={() => setOpenPlan(false)}
                maxWidth="sm"
                fullWidth
                PaperProps={{
                    sx: {
                        borderRadius: '8px',
                        border: '1px solid #dfe7f0',
                        boxShadow: '0 28px 70px rgba(15, 61, 138, 0.2)',
                        overflow: 'hidden',
                    }
                }}
            >
                <DialogTitle
                    sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 2,
                        px: { xs: 2, sm: 3 },
                        py: 2.25,
                        bgcolor: '#ffffff',
                        borderBottom: '1px solid #dfe7f0',
                    }}
                >
                    <Stack direction="row" alignItems="center" spacing={1.5} sx={{ minWidth: 0 }}>
                        <Box
                            sx={{
                                width: 42,
                                height: 42,
                                flex: '0 0 auto',
                                display: 'grid',
                                placeItems: 'center',
                                borderRadius: '8px',
                                bgcolor: '#eaf3ff',
                                color: '#177dff',
                            }}
                        >
                            <CurrencyExchangeIcon />
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="h6" sx={{ color: '#102033', fontWeight: 900, lineHeight: 1.2 }}>
                                最佳平账方案
                            </Typography>
                            <Typography sx={{ mt: 0.35, color: '#66758a', fontSize: 13 }}>
                                按以下顺序转账即可结清本次活动账目
                            </Typography>
                        </Box>
                    </Stack>
                    <IconButton aria-label="关闭最佳平账方案" onClick={() => setOpenPlan(false)} sx={{ color: '#66758a' }}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ p: { xs: 2, sm: 3 }, bgcolor: '#f8fafc' }}>
                    {transferPlan.length === 0 ? (
                        <Box sx={{ py: 5, textAlign: 'center' }}>
                            <CheckCircleOutlineIcon sx={{ fontSize: 46, color: '#239b62' }} />
                            <Typography sx={{ mt: 1.5, color: '#102033', fontWeight: 900, fontSize: 18 }}>
                                所有账目已经结清
                            </Typography>
                            <Typography sx={{ mt: 0.75, color: '#66758a' }}>
                                当前没有需要执行的转账。
                            </Typography>
                        </Box>
                    ) : (
                        <>
                            <Box
                                sx={{
                                    mb: 2,
                                    px: 2,
                                    py: 1.5,
                                    borderRadius: '8px',
                                    border: '1px solid #d7e4f3',
                                    bgcolor: '#eef6ff',
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 1,
                                }}
                            >
                                <Typography sx={{ color: '#33445a', fontWeight: 800 }}>
                                    需要完成 {transferPlan.length} 笔转账
                                </Typography>
                                <Typography sx={{ color: '#0f63d8', fontWeight: 900 }}>
                                    转账合计 {formatAmount(transferTotal)}
                                </Typography>
                            </Box>

                            <Stack spacing={1.5}>
                            {transferPlan.map((t, index) => (
                                <Box
                                    key={`${t.from}-${t.to}-${index}`}
                                    sx={{
                                        borderRadius: '8px',
                                        border: '1px solid #dfe7f0',
                                        bgcolor: '#ffffff',
                                        overflow: 'hidden',
                                    }}
                                >
                                    <Typography
                                        sx={{
                                            px: 2,
                                            pt: 1.5,
                                            color: '#8491a3',
                                            fontSize: 12,
                                            fontWeight: 800,
                                        }}
                                    >
                                        第 {index + 1} 笔转账
                                    </Typography>
                                    <Box
                                        sx={{
                                            display: 'grid',
                                            gridTemplateColumns: {
                                                xs: 'minmax(0, 1fr) 34px minmax(0, 1fr)',
                                                sm: 'minmax(0, 1fr) 44px minmax(0, 1fr) minmax(130px, auto)',
                                            },
                                            alignItems: 'stretch',
                                            gap: { xs: 0.75, sm: 1.25 },
                                            p: 2,
                                            pt: 1,
                                        }}
                                    >
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ color: '#c5535d', fontSize: 12, fontWeight: 800 }}>
                                                付款人
                                            </Typography>
                                            <Typography sx={{ mt: 0.5, color: '#102033', fontSize: 18, fontWeight: 900, wordBreak: 'break-word' }}>
                                                    {t.from}
                                            </Typography>
                                        </Box>

                                        <Stack alignItems="center" justifyContent="center" spacing={0.25} sx={{ color: '#8491a3' }}>
                                            <Typography sx={{ display: { xs: 'none', sm: 'block' }, fontSize: 10, fontWeight: 700 }}>
                                                支付给
                                            </Typography>
                                            <ArrowForwardIcon fontSize="small" />
                                        </Stack>

                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ color: '#188565', fontSize: 12, fontWeight: 800 }}>
                                                收款人
                                            </Typography>
                                            <Typography sx={{ mt: 0.5, color: '#102033', fontSize: 18, fontWeight: 900, wordBreak: 'break-word' }}>
                                                    {t.to}
                                            </Typography>
                                        </Box>

                                        <Box
                                            sx={{
                                                gridColumn: { xs: '1 / -1', sm: 'auto' },
                                                mt: { xs: 1, sm: 0 },
                                                pt: { xs: 1.5, sm: 0 },
                                                pl: { sm: 2 },
                                                borderTop: { xs: '1px solid #edf2f7', sm: 0 },
                                                borderLeft: { sm: '1px solid #edf2f7' },
                                                display: 'flex',
                                                flexDirection: { xs: 'row', sm: 'column' },
                                                alignItems: { xs: 'center', sm: 'flex-end' },
                                                justifyContent: { xs: 'space-between', sm: 'center' },
                                            }}
                                        >
                                            <Stack direction="row" alignItems="center" spacing={0.5} sx={{ color: '#66758a' }}>
                                                <PaymentsOutlinedIcon sx={{ fontSize: 17 }} />
                                                <Typography sx={{ fontSize: 12, fontWeight: 800 }}>应付金额</Typography>
                                            </Stack>
                                            <Typography sx={{ mt: { sm: 0.5 }, color: '#177dff', fontSize: 22, fontWeight: 950, whiteSpace: 'nowrap' }}>
                                                {formatAmount(t.amount)}
                                            </Typography>
                                        </Box>
                                    </Box>
                                </Box>
                            ))}
                            </Stack>
                        </>
                    )}
                    {transferPlan.length > 0 && (
                        <Stack direction="row" alignItems="flex-start" justifyContent="center" spacing={0.75} sx={{ color: '#66758a', mt: 2.5 }}>
                            <InfoOutlinedIcon sx={{ fontSize: 17, mt: 0.1 }} />
                            <Typography variant="caption" sx={{ lineHeight: 1.5 }}>
                                系统已自动优化转账路径，以尽可能少的交易次数结清账单。
                            </Typography>
                        </Stack>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
