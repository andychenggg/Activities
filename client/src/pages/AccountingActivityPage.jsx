import { Box } from "@mui/material";
import { useNavigate, useParams } from "react-router-dom";
import ActivityDetail from "./ActivityDetail";

export default function AccountingActivityPage() {
    const navigate = useNavigate();
    const { activityId } = useParams();

    return (
        <Box
            sx={{
                flex: 1,
                overflowY: "auto",
                p: { xs: 2, md: 4 },
                bgcolor: "#f6f8fb",
                backgroundImage: "radial-gradient(rgba(23,125,255,0.08) 1px, transparent 1px), linear-gradient(180deg, rgba(232,243,255,0.92), rgba(246,248,251,0.72) 280px)",
                backgroundSize: "22px 22px, 100% 100%",
            }}
        >
            <ActivityDetail
                id={activityId}
                goBack={() => navigate("/accounting")}
            />
        </Box>
    );
}
