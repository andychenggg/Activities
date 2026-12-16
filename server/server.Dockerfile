FROM node:20

WORKDIR /app

# 复制 package.json 和 lock 文件
COPY package*.json ./

# 安装生产依赖
RUN npm ci --only=production

# 复制应用代码
COPY app.js .
COPY auth.js .
COPY membership.js .
COPY stock-position-cost.js .
COPY stock-position-cost-routes.js .
COPY big-two.js .
COPY big-two-cards.js .
COPY big-two-bot.js .
COPY big-two-online.js .
COPY big-two-online-routes.js .
COPY dou-dizhu.js .
COPY dou-dizhu-routes.js .
COPY dou-dizhu-cards.js .
COPY dou-dizhu-bot.js .
COPY dou-dizhu-online.js .
COPY dou-dizhu-online-routes.js .
COPY guandan-cards.js .
COPY guandan-rules.js .
COPY guandan-online.js .
COPY guandan-bot.js .
COPY guandan-online-routes.js .
COPY guandan-score-rules.js .
COPY guandan-score.js .
COPY mahjong.js .
COPY mahjong-routes.js .
COPY chinese-eight-ball.js .
COPY chinese-eight-ball-routes.js .
COPY chase-score.js .
COPY chase-score-routes.js .
COPY dashboard-routes.js .
COPY billiards-match-timer.js .
COPY texas-holdem.js .
COPY texas-holdem-routes.js .
COPY texas-holdem-engine.js .
COPY texas-holdem-online.js .
COPY texas-holdem-bot.js .
COPY db.js .
COPY schema.sql .
COPY user-system.js .
COPY invite-codes.js .
COPY security.js .
COPY request-timing.js .
COPY migrations ./migrations
COPY scripts ./scripts

# 创建数据目录（挂载到外部）
RUN mkdir -p /data && chmod 777 /data

# 环境变量
ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/data/accounting.db

EXPOSE 3001

CMD ["node", "app.js"]
