export function buildTransferPlan(stats) {
    if (!stats?.persons) return [];

    const debtors = [];
    const creditors = [];

    stats.persons.forEach((person) => {
        const balance = Number(person.total_spent) - Number(person.should_pay);
        const roundedBalance = Math.round(balance * 100) / 100;

        if (roundedBalance < -0.01) {
            debtors.push({ name: person.name, amount: roundedBalance });
        } else if (roundedBalance > 0.01) {
            creditors.push({ name: person.name, amount: roundedBalance });
        }
    });

    debtors.sort((a, b) => a.amount - b.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const transactions = [];
    let debtorIndex = 0;
    let creditorIndex = 0;

    while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
        const debtor = debtors[debtorIndex];
        const creditor = creditors[creditorIndex];
        const transferAmount = Math.min(Math.abs(debtor.amount), creditor.amount);

        if (transferAmount > 0) {
            transactions.push({
                from: debtor.name,
                to: creditor.name,
                amount: transferAmount,
            });
        }

        debtor.amount = Math.round((debtor.amount + transferAmount) * 100) / 100;
        creditor.amount = Math.round((creditor.amount - transferAmount) * 100) / 100;

        if (Math.abs(debtor.amount) < 0.01) debtorIndex += 1;
        if (Math.abs(creditor.amount) < 0.01) creditorIndex += 1;
    }

    return transactions;
}
