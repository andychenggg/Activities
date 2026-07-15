const addRole = (rolesBySeat, seatIndex, role) => {
    const index = Number(seatIndex);
    if (!Number.isInteger(index) || index < 0 || index >= rolesBySeat.length) return;
    rolesBySeat[index].push(role);
};

export function getPositionLabels({ seatCount, buttonSeat, positions = null }) {
    const count = Number(seatCount);
    if (!Number.isInteger(count) || count < 1) return [];
    const rolesBySeat = Array.from({ length: count }, () => []);

    if (positions) {
        addRole(rolesBySeat, positions.button_seat, "BTN");
        addRole(rolesBySeat, positions.small_blind_seat, "SB");
        addRole(rolesBySeat, positions.big_blind_seat, "BB");
        addRole(rolesBySeat, positions.under_the_gun_seat, "UTG");
        return rolesBySeat;
    }

    const button = ((Number(buttonSeat) % count) + count) % count;
    addRole(rolesBySeat, button, "BTN");
    if (count === 2) {
        addRole(rolesBySeat, button, "SB");
        addRole(rolesBySeat, (button + 1) % count, "BB");
        addRole(rolesBySeat, button, "UTG");
    } else {
        addRole(rolesBySeat, (button + 1) % count, "SB");
        addRole(rolesBySeat, (button + 2) % count, "BB");
        addRole(rolesBySeat, (button + 3) % count, "UTG");
    }
    return rolesBySeat;
}
