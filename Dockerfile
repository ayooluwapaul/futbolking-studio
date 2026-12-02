FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg espeak-ng zip ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install
COPY . .
RUN npm run build

ENV STUDIO_MODE=mock
ENV PORT=4317
EXPOSE 4317
CMD ["npm", "start"]
