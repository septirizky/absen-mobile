FROM node:22.24.0-alpine

WORKDIR /app

# Create non-root user
RUN addgroup -S app && adduser -S app -G app

COPY package*.json ./
RUN npm ci

COPY . .

# Generate Prisma Client explicitly. Its install-time hook runs during `npm ci`,
# which happens BEFORE `COPY . .` — so prisma/schema.prisma does not exist yet and
# the generated client is a stub that throws at runtime. Regenerate now that the
# schema is present, before the build compiles anything against it.
RUN npx prisma generate

RUN npm run build

USER app

EXPOSE 5201
CMD ["npm", "start"]
