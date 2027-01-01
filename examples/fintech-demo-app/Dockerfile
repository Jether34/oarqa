FROM node:24-alpine
WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install
COPY src ./src
COPY app ./app
COPY next.config.ts ./next.config.ts
COPY schema.sql ./schema.sql
RUN npm run build
EXPOSE 3001
CMD ["npm","start"]
