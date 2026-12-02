# Robot navigateur — à déployer sur n'importe quel hébergeur de conteneurs (Railway, Fly.io, Scaleway, OVHcloud…)
# docker build -f worker/Dockerfile -t optique-robot .
# docker run --env-file .env.local optique-robot
FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /app
# Heure de Paris (sinon MyEasy signale 1 h de décalage et les dates de visite peuvent glisser)
ENV TZ=Europe/Paris
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --no-save tsx@4.23.15
COPY lib ./lib
COPY worker ./worker
COPY tsconfig.json ./
CMD ["npx", "tsx", "worker/robot.ts"]
