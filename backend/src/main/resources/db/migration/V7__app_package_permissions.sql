INSERT IGNORE INTO admin_permission(code,name) VALUES
 ('app-package:read','查看 App 更新包'),('app-package:write','管理及提交 App 更新包'),
 ('app-package:review','审核 App 更新包'),('app-package:offline','下架 App 更新包');
INSERT IGNORE INTO admin_role_permission(role_id,permission_id)
 SELECT r.id,p.id FROM admin_role r JOIN admin_permission p
 ON (r.code='editor' AND p.code IN ('app-package:read','app-package:write'))
 OR (r.code='reviewer' AND p.code IN ('app-package:read','app-package:review','app-package:offline'))
 OR (r.code='operator' AND p.code='app-package:read');
