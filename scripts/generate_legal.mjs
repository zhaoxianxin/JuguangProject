import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const config = JSON.parse(
  fs.readFileSync(
    path.join(root, "apps/mobile/assets/legal/documents.json"),
    "utf8",
  ),
);
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
for (const doc of config.documents) {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(doc.title)}</title><style>body{margin:0;background:#f6f5f8;color:#25212c;font:16px/1.9 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}main{max-width:860px;margin:32px auto;background:white;border-radius:16px;padding:40px;box-sizing:border-box}h1{font-size:30px;margin:0 0 12px}h2{font-size:20px;margin-top:30px}p{margin:12px 0;overflow-wrap:anywhere}.meta{color:#71677d;font-size:14px}.notice{padding:16px;background:#fff5de;border-radius:8px;font-size:14px}footer{margin-top:36px;border-top:1px solid #ddd;padding-top:20px}@media(max-width:600px){main{margin:0;border-radius:0;padding:24px}}</style></head><body><main><h1>${escape(doc.title)}</h1><p class="meta">版本 ${escape(config.version)} · 更新与生效日期 ${escape(config.effectiveDate)}</p><p class="notice">${escape(config.notice)}</p>${doc.sections.map((s) => `<section><h2>${escape(s.title)}</h2>${s.paragraphs.map((p) => `<p>${escape(p)}</p>`).join("")}</section>`).join("")}<footer><p>运营主体：${escape(config.operator)}</p><p>联系方式：${escape(config.contact)}</p><p><a href="${doc.id === "user-agreement" ? "privacy-policy" : "user-agreement"}.html">${doc.id === "user-agreement" ? "查看隐私政策" : "查看用户协议"}</a></p></footer></main></body></html>`;
  for (const dir of ["docs/legal", "backend/src/main/resources/static/legal"]) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(path.join(root, dir, doc.id + ".html"), html);
  }
  console.log(doc.id + ".html generated");
}
