/**
 * Collective GraphQL API + static files.
 *
 * Local: docker compose up -d → copy .env.example to .env → npm run db:setup → npm start
 * Public: host that runs Node + PostgreSQL (see README.md). Set DATABASE_URL, JWT_SECRET, NODE_ENV=production.
 */
import "dotenv/config";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import bcrypt from "bcryptjs";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import http from "http";
import jwt from "jsonwebtoken";
import path from "path";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

const NODE_ENV = process.env.NODE_ENV || "development";
const JWT_SECRET = process.env.JWT_SECRET || "collective-dev-insecure";

if (NODE_ENV === "production") {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    console.error(
      "Refusing to start: JWT_SECRET must be at least 32 characters.\n" +
        "In Railway: open your web service → Variables → add JWT_SECRET (use: openssl rand -hex 32 in Terminal)."
    );
    process.exit(1);
  }
}
const BCRYPT_ROUNDS = 10;
const MAX_NAME = 40;
const MAX_IDEA = 600;
const MAX_TITLE = 120;
const MAX_POST = 8000;
const MAX_USERNAME = 32;
const MAX_EMAIL = 255;
const MIN_PASSWORD = 8;

function trim(s, max) {
  const t = String(s ?? "").trim();
  return t.length > max ? t.slice(0, max) : t;
}

const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(userId) {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: "7d" });
}

async function userFromAuthHeader(authHeader) {
  if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const id = payload.sub;
    if (!id || typeof id !== "string") return null;
    return prisma.user.findUnique({ where: { id } });
  } catch {
    return null;
  }
}

function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
  };
}

const typeDefs = `#graphql
  type Category {
    id: ID!
    name: String!
    description: String!
  }

  type Idea {
    id: ID!
    body: String!
    author: String!
    createdAt: String!
  }

  type Post {
    id: ID!
    threadId: ID!
    body: String!
    author: String!
    createdAt: String!
  }

  type Thread {
    id: ID!
    categoryId: ID!
    title: String!
    author: String!
    createdAt: String!
    posts: [Post!]!
  }

  type User {
    id: ID!
    username: String!
    email: String!
    createdAt: String!
  }

  type AuthPayload {
    token: String!
    user: User!
  }

  type Query {
    me: User
    categories: [Category!]!
    ideas: [Idea!]!
    allThreads: [Thread!]!
    threads(categoryId: ID!): [Thread!]!
    thread(id: ID!): Thread
  }

  type Mutation {
    register(username: String!, email: String!, password: String!): AuthPayload!
    login(login: String!, password: String!): AuthPayload!
    createIdea(body: String!, author: String!): Idea!
    createThread(
      categoryId: ID!
      title: String!
      author: String!
      firstBody: String!
    ): Thread!
    createPost(threadId: ID!, body: String!, author: String!): Post!
  }
`;

function mapIdea(row) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapPost(row) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapThread(row) {
  return {
    id: row.id,
    categoryId: row.categoryId,
    title: row.title,
    author: row.author,
    createdAt: row.createdAt.toISOString(),
    posts: (row.posts || []).map(mapPost),
  };
}

const resolvers = {
  Query: {
    me: async (_, __, ctx) => (ctx.user ? mapUser(ctx.user) : null),
    categories: async () => prisma.category.findMany({ orderBy: { id: "asc" } }),
    ideas: async () => {
      const rows = await prisma.idea.findMany({ orderBy: { createdAt: "desc" } });
      return rows.map(mapIdea);
    },
    allThreads: async () => {
      const rows = await prisma.thread.findMany({
        include: { posts: { orderBy: { createdAt: "asc" } } },
        orderBy: { createdAt: "desc" },
      });
      return rows.map(mapThread);
    },
    threads: async (_, { categoryId }) => {
      const rows = await prisma.thread.findMany({
        where: { categoryId },
        include: { posts: { orderBy: { createdAt: "asc" } } },
        orderBy: { createdAt: "desc" },
      });
      return rows.map(mapThread);
    },
    thread: async (_, { id }) => {
      const row = await prisma.thread.findUnique({
        where: { id },
        include: { posts: { orderBy: { createdAt: "asc" } } },
      });
      return row ? mapThread(row) : null;
    },
  },
  Mutation: {
    register: async (_, { username, email, password }) => {
      const u = trim(username, MAX_USERNAME);
      const e = trim(email, MAX_EMAIL).toLowerCase();
      if (!USERNAME_RE.test(u)) {
        throw new Error("Username must be 3–32 characters: letters, numbers, underscore only");
      }
      if (!EMAIL_RE.test(e)) throw new Error("Invalid email address");
      if (String(password).length < MIN_PASSWORD) {
        throw new Error("Password must be at least 8 characters");
      }
      const taken = await prisma.user.findFirst({
        where: { OR: [{ username: u }, { email: e }] },
      });
      if (taken) {
        throw new Error(
          taken.username === u ? "That username is taken" : "That email is already registered"
        );
      }
      const passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
      const user = await prisma.user.create({
        data: { username: u, email: e, passwordHash },
      });
      return { token: signToken(user.id), user: mapUser(user) };
    },
    login: async (_, { login, password }) => {
      const raw = trim(login, MAX_EMAIL);
      if (!raw) throw new Error("Email or username required");
      const isEmail = raw.includes("@");
      const user = isEmail
        ? await prisma.user.findUnique({ where: { email: raw.toLowerCase() } })
        : await prisma.user.findUnique({ where: { username: raw } });
      if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) {
        throw new Error("Invalid email or password");
      }
      return { token: signToken(user.id), user: mapUser(user) };
    },
    createIdea: async (_, { body, author }, ctx) => {
      const b = trim(body, MAX_IDEA);
      if (!b) throw new Error("Idea body is required");
      const a = ctx.user
        ? ctx.user.username
        : trim(author, MAX_NAME) || "Anonymous creative";
      const row = await prisma.idea.create({
        data: { body: b, author: a },
      });
      return mapIdea(row);
    },
    createThread: async (_, { categoryId, title, author, firstBody }, ctx) => {
      const cat = await prisma.category.findUnique({ where: { id: categoryId } });
      if (!cat) throw new Error("Unknown category");
      const t = trim(title, MAX_TITLE);
      const fb = trim(firstBody, MAX_POST);
      if (!t || !fb) throw new Error("Title and first message are required");
      const a = ctx.user
        ? ctx.user.username
        : trim(author, MAX_NAME) || "Anonymous creative";
      const created = await prisma.thread.create({
        data: {
          categoryId,
          title: t,
          author: a,
          posts: {
            create: { body: fb, author: a },
          },
        },
        include: { posts: { orderBy: { createdAt: "asc" } } },
      });
      return mapThread(created);
    },
    createPost: async (_, { threadId, body, author }, ctx) => {
      const thread = await prisma.thread.findUnique({ where: { id: threadId } });
      if (!thread) throw new Error("Thread not found");
      const b = trim(body, MAX_POST);
      if (!b) throw new Error("Reply body is required");
      const a = ctx.user
        ? ctx.user.username
        : trim(author, MAX_NAME) || "Anonymous creative";
      const row = await prisma.post.create({
        data: { threadId, body: b, author: a },
      });
      return mapPost({ ...row, threadId });
    },
  },
};

const app = express();
if (NODE_ENV === "production" || process.env.TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}

const httpServer = http.createServer(app);

const server = new ApolloServer({
  typeDefs,
  resolvers,
});

await server.start();

const graphqlLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || (NODE_ENV === "production" ? 120 : 2000),
  standardHeaders: true,
  legacyHeaders: false,
});

app.get("/health", (_req, res) => {
  res.status(200).type("text/plain").send("ok");
});

app.use(
  "/graphql",
  graphqlLimiter,
  cors({ origin: true }),
  express.json({ limit: "512kb" }),
  expressMiddleware(server, {
    context: async ({ req }) => ({
      prisma,
      user: await userFromAuthHeader(req.headers.authorization),
    }),
  })
);

app.use(express.static(__dirname, { index: "index.html", extensions: ["html"] }));

const PORT = Number(process.env.PORT) || 4000;
httpServer.on("error", function (err) {
  if (err.code === "EADDRINUSE") {
    var tryPort = PORT + 1;
    console.error(
      "Port " +
        PORT +
        " is already in use (often an old `node server.mjs` still running).\n" +
        "Free it:  lsof -i :" +
        PORT +
        "   then   kill -9 <PID>\n" +
        "Or use another port:  PORT=" +
        tryPort +
        " npm start"
    );
    process.exit(1);
  }
  throw err;
});
httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Collective listening on 0.0.0.0:${PORT}`);
  console.log(`GraphQL: /graphql`);
});
