// Shared by home ads and update handoffs. Never persist this as an install-wide
// SESSION flag: a genuine new cold launch should be eligible for its own ad.
export const shownPopups = new Set<string>();
