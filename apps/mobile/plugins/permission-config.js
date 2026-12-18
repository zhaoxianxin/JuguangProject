const copy = require("../config/permissions.json");
const iosUsageDescriptions = Object.fromEntries(
  Object.values(copy)
    .filter((item) => item.iosUsageKey)
    .map((item) => [item.iosUsageKey, item.description]),
);
const androidPermissions = [
  ...new Set(
    Object.values(copy).flatMap((item) => item.androidPermissions || []),
  ),
];
module.exports = {
  permissionCopy: copy,
  iosUsageDescriptions,
  androidPermissions,
};
