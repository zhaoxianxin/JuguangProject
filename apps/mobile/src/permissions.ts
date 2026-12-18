// Shared Chinese purposes for future in-context permission explanations.
// This configuration does not request any permission on app launch.
import permissionCopy from "../config/permissions.json";
export { permissionCopy };
export type PermissionPurpose = keyof typeof permissionCopy;
