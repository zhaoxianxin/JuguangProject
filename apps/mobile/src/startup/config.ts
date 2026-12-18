import legal from "../../assets/legal/documents.json";
export { legal };
// Change this value when releasing a new set of guides. Replacing images alone does not reset it.
export const GUIDE_VERSION = "0.1.0";
export const guides = [
  {
    image: require("../../assets/startup/guide-1.png"),
    title: "一集入戏，好故事开场",
    subtitle: "短剧与漫剧，打开属于你的故事时刻。",
  },
  {
    image: require("../../assets/startup/guide-2.png"),
    title: "万千故事，随心发现",
    subtitle: "切换分类、搜索作品，遇见下一部心动。",
  },
  {
    image: require("../../assets/startup/guide-3.png"),
    title: "自由选集，接着看",
    subtitle: "登录后保存进度，让精彩顺着上次继续。",
  },
  {
    image: require("../../assets/startup/guide-4.png"),
    title: "喜欢的故事，记得追",
    subtitle: "收藏你的片单，随时回来继续这场相遇。",
  },
] as const;
