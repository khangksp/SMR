# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app

# Chỉ copy file khai báo package trước: sửa code React không làm mất cache bước npm ci.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

COPY . .

# Biến VITE_* được nhúng vào bundle lúc build. Cùng origin qua gateway nên API/Socket để mặc định.
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_SOCKET_URL=
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_ICE_SERVERS=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_SOCKET_URL=$VITE_SOCKET_URL \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_ICE_SERVERS=$VITE_ICE_SERVERS

RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
