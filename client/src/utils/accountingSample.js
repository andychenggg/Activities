import { api } from "../api/api";
import { SAMPLE_ACTIVITY } from "./accountingSampleData";

// 用现有接口生成示例账本，返回新活动 id。
export async function createSampleActivity() {
    const { data: created } = await api.createActivity(SAMPLE_ACTIVITY.name, 0);
    const activityId = created.id;

    await api.batchAddPersons(
        activityId,
        SAMPLE_ACTIVITY.persons.map(({ name, weight }) => ({ name, weight })),
    );

    const { data: detail } = await api.getActivityDetail(activityId);
    const idByName = Object.fromEntries(detail.persons.map((p) => [p.name, p.id]));

    for (const expense of SAMPLE_ACTIVITY.expenses) {
        await api.addExpense(activityId, idByName[expense.payer], expense.amount, expense.note);
    }

    return activityId;
}
