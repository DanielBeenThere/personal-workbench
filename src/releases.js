// Newest first. Set the candidate's date when its production release is authorized.
export const releases = [
  {"version":"v1.12.0","date":"2026-12-16","bump":"minor","changes":["长按录音使用当前账号的模型 API 转写，支持联网搜索的模型新连接时默认开启搜索。","每日计划支持每隔指定天、周、月或年重复，小助手和已授权 Agent 可同步管理。","账号设置支持验证旧密码后修改密码。","优化暖色版每日计划与截止日期切换区，修复标签跳动。"]},
  {"version":"v1.11.0","date":"2026-12-16","bump":"minor","changes":["连接 Outlook 默认日历，在截止日期查看日程，授权后可由小助手查询和管理日程。"]},
  {"version":"v1.10.1","date":"2026-12-15","bump":"patch","changes":["MCP 授权跳过开屏。确认授权后显示中英双语提示，再返回 Agent。"]},
  {"version":"v1.10.0","date":"2026-12-15","bump":"minor","changes":["小助手和已授权的外部 Agent 可以读取和管理每日计划、重复排期与奖励，也可以通过相同规则读取和发布今日重点。"]},
  {"version":"v1.9.0","date":"2026-12-14","bump":"minor","changes":["每日计划可点日期打开日历，跳转后连续显示中间日期。","截止日期卡片显示任务路径和状态。部分子任务完成时，一级任务自动从未开始变为进行中。","离开有未保存修改的任务前可保存、放弃或继续编辑。三个操作同排，文字按钮间距均匀。"]},
  {"version":"v1.8.2","date":"2026-12-13","bump":"patch","changes":["编辑战略主题时，新增加号后「编辑分组」和「编辑主题」保持原有尺寸和位置。"]},
  {"version":"v1.8.1","date":"2026-12-13","bump":"patch","changes":["每日计划的编辑窗口改名为「任务排期」，任务选择器和任务清单采用相同的主题及两级任务顺序。","战略主题编辑模式把新建入口移到工具栏，确认按钮紧跟列表。战略主题底部依次是「灵感池」「已完成项目」「未归类项目」。"]},
  {"version":"v1.8.0","date":"2026-12-12","bump":"minor","changes":["重复任务点排期后可先选择修改全系列或仅修改本次，默认选全系列。选定后打开排期，保存时直接应用。","删除重复排期时也能选择全系列或仅本次。仅修改或删除本次时会保留前后排期，已完成历史和奖励流水会保留。"]},
  {"version":"v1.7.4","date":"2026-12-12","bump":"patch","changes":["重复任务完成当天计划后照常结算奖励。有后续排期时跳过整项任务完成确认。"]},
  {"version":"v1.7.3","date":"2026-12-12","bump":"patch","changes":["修复冷暖主题的手机与桌面开屏壁纸无法显示的问题。"]},
  {"changes":["压缩冷暖主题的手机和桌面开屏壁纸，减少图片加载体积。"],"date":"2026-12-12","version":"v1.7.2","bump":"patch"},


  {"version":"v1.7.1","date":"2026-12-12","bump":"patch","changes":["每日计划卡片提供「排期」「编辑」「删除」三个操作，可直接查看和修改任务清单里的原任务。"]},
  { version: "v1.7.0", date: "2026-12-12", bump: "minor", changes: ["可以直接在开屏壁纸上拖动座右铭。手机、桌面和冷暖主题各自保存文字位置。","保存开屏设置后自动返回设置页。"] },
  {"version":"v1.6.0","date":"2026-12-12","bump":"minor","changes":["每日计划的任务选择器按主题分组，可展开一级任务，并标出重点和截止日期。","可以从任务选择器直接新建工作台任务，保存后回填当前计划。","每天按大任务、中任务、小任务、无奖励任务排列。"]},
  { version: "v1.5.2", date: "2026-12-12", bump: "patch", changes: ["微调冷色手机版「云上列车」的开屏座右铭位置。"] },
  { version: "v1.5.1", date: "2026-12-12", bump: "patch", changes: ["开屏座右铭换行时保持整段文字垂直居中，微调冷色手机壁纸上的文字位置。"] },
  {
    "version": "v1.5.0",
    "date": "2026-12-12",
    "bump": "minor",
    "changes": [
      "在「设置 → 外观」添加开屏画面。可以开启或关闭开屏，编辑座右铭，并为手机和桌面分别选择内置壁纸或自选图片。",
      "桌面设置可在手机与桌面画幅间切换预览。点击「进入工作台」后，同一会话刷新时继续进入工作台。"
    ]
  },
  { version: "v1.4.0", date: "2026-12-11", bump: "minor", changes: [
    "今日重点新增每日计划。可按日期安排大、中、小及无奖励任务，设置重复与奖励，完成后可继续安排收尾。",
    "每日计划采用居中的双侧日期分隔，保留一大四小任务位。历史日期仅显示逾期未完成的计划，可直接完成。",
    "新增奖励中心，支持领取与使用奖励、查看明细、设置和删除奖励类型及修改默认奖励。零余额奖励自动隐藏。",
    "截止日期移入今日重点页签，仍可查看有截止日期的主题与任务。",
  ] },
  { version: "v1.3.3", date: "2026-12-03", bump: "patch", changes: ["页面重新加载后，同一账号可回到最近 30 分钟内查看的常用页面或任务。"] },
  { version: "v1.3.2", date: "2026-12-03", bump: "patch", changes: ["优化手机桌面启动，支持该能力的浏览器会优先恢复已打开的工作台。"] },
  { version: "v1.3.1", date: "2026-12-02", bump: "patch", changes: ["修复小助手与已授权外部 Agent 编辑任务下一步指导时，无法使用完整指导字段的问题。", "指导内容原样保存时保留原版本，避免重复执行。"] },
  { version: "v1.3.0", date: "2026-12-02", bump: "minor", changes: ["编辑任务可填写预计工作量，支持小时、天、周和月。", "小助手和已授权的外部 Agent 可读取、修改或清空预计工作量。"] },
  { version: "v1.2.0", date: "2026-12-02", bump: "minor", changes: ["今日重点可由小助手定时任务或已授权的外部 Agent 发布，以最近一次发布为准。", "外部 Agent 可以按指定数量和顺序发布未完成任务，页面不再自动补齐。"] },
  { version: "v1.1.0", date: "2026-12-02", bump: "minor", changes: ["新增 Agent 接入，可授权 Hermes 查询工作台、领取、派单并提交回执。", "领取和回执写入原有任务进展，Agent 操作记录按屏加载。"] },
  {"version":"v1.0.0","date":"2026-12-02","bump":"baseline","changes":["设置页新增应用版本号和更新日志，保留早期版本的更新记录。"]},
  {"version":"app-2026.12.02-助手工具","date":"2026-12-02","legacy":true,"changes":["小助手支持按父任务和组合条件查询，并可一次确认后批量执行。"]},
  {"version":"app-2026.12.01.4","date":"2026-12-01","legacy":true,"changes":["截止日期页可查看逾期事项，逾期状态和日期以深红色显示。"]},
  {"version":"app-2026.12.01.3","date":"2026-12-01","legacy":true,"changes":["新增截止日期页，调整任务清单与灵感池入口。","已完成统计默认展示 10 天，并可向前展开。"]},
  {"version":"app-2026.12.01.2","date":"2026-12-01","legacy":true,"changes":["任务卡片按标题、状态与计划完成时间、下一步指导摘要的顺序展示。"]},
  {"version":"app-2026.12.01.1","date":"2026-12-01","legacy":true,"changes":["今日重点显示进度与计划完成时间，超过计划日期的未完成任务自动标为逾期。","登录页支持显示或隐藏密码。"]},
  {"version":"app-2026.11.25.4","date":"2026-12-01","legacy":true,"changes":["新增任务清单搜索，可按标题和正文查找主题、两级任务和灵感。"]},
  {"version":"app-2026.11.25.3","date":"2026-11-25","legacy":true,"changes":["模型连接设置按账号保存，刷新或重新登录后可恢复。"]},
  {"version":"app-2026.11.25.2","date":"2026-11-25","legacy":true,"changes":["线上小助手接通 DeepSeek，验证成功后展示经过遮盖的 API Key。"]},
  {"version":"app-2026.11.25.1","date":"2026-11-25","legacy":true,"changes":["灵感和任务可以互相转换。"]},
];

export function releaseLog(entries) {
  const positions = new Map();
  for (const entry of entries.flatMap(release => release.supplements ?? [])) {
    if (!positions.has(entry.before)) positions.set(entry.before, []);
    positions.get(entry.before).push({ ...entry, version: `提交 ${entry.commit}`, legacy: true, supplemental: true });
  }
  const at = before => positions.get(before) ?? [];
  return [...entries.flatMap(entry => [...at(entry.version), entry]), ...at(null)];
}

