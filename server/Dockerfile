# The whole game in one image: the server and the pages it serves. Build it from the root of the repository:
#   docker compose -f compose.prod.yaml build
FROM node:24-alpine AS web
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY web/package.json web/
COPY tools/package.json tools/
RUN npm ci --workspace web
COPY web web
COPY cities cities
COPY api api
RUN npm run build

FROM maven:3.9-eclipse-temurin-21-alpine AS server
WORKDIR /src
COPY server/pom.xml server/
# In a layer of its own, so that a change of the code does not download everything again.
RUN mvn -B -q -f server/pom.xml dependency:go-offline
COPY server/src server/src
COPY cities cities
# The tests need a database. They run in `npm run check:server` and in CI.
RUN mvn -B -q -f server/pom.xml -DskipTests package

FROM eclipse-temurin:21-jre-alpine
RUN adduser -D -H game
WORKDIR /app
COPY --from=server /src/server/target/server.jar ./
COPY --from=web /src/web/dist web
USER game
ENV WEB_FILES=file:/app/web/
EXPOSE 8080
# The heap takes at most this share of the container's memory; threads, code and buffers need the rest.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=60", "-XX:+ExitOnOutOfMemoryError", "-jar", "server.jar"]
