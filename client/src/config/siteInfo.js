// 作者与站点信息集中配置：修改署名、联系方式或以后接入商务合作时只改这里。
export const siteInfo = {
    productName: "ScoreHub",
    siteUrl: "www.flowbyte.online",
    author: {
        name: "andychenggg",
        intro: "独立开发者，用业余时间把聚会、牌局里的算账和记分做成工具。",
        githubUrl: "https://github.com/andychenggg",
        email: "andycheng346@gmail.com",
    },
    // 商务合作 / 广告合作的说明文案；为空时不展示。
    businessNote: "商务合作、功能建议欢迎邮件联系。",
};

export const authorMailto = (subject = "ScoreHub 反馈") =>
    `mailto:${siteInfo.author.email}?subject=${encodeURIComponent(subject)}`;
