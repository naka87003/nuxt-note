import { vi } from "vitest";

type Clause = Record<string, unknown>;
type Stub = (...args: unknown[]) => unknown;
type Delegates = Record<string, unknown>;
type Predicate = (row: object) => Clause;

interface Relation {
  options: Clause;
  where: (filter: Clause | Predicate) => Relation;
  select: (...keys: string[]) => Relation;
  orderBy: (ordering: Predicate | readonly Predicate[]) => Relation;
  limit: (take: number) => Relation;
  offset: (skip: number) => Relation;
  count: () => { options: Clause };
}

// The API tests assert the filters and projections recorded by the query mock.
// The integration tests exercise the actual Prisma builders against PostgreSQL.
vi.mock("@prisma/orm-postgres/orm-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@prisma/orm-postgres/orm-client")>()),
  or: (...conditions: Clause[]) => ({ OR: conditions }),
}));

const fields = new Proxy(
  {},
  {
    get: (_, key: string) => ({
      asc: () => ({ [key]: "asc" }),
      desc: () => ({ [key]: "desc" }),
      in: (values: unknown[]) => ({ [key]: { in: values } }),
      ilike: (pattern: string) => ({
        [key]: { contains: pattern.slice(1, -1), mode: "insensitive" },
      }),
      lt: (value: unknown) => ({ [key]: { lt: value } }),
      isNotNull: () => ({ [key]: { not: null } }),
      none: () => ({ [key]: { none: {} } }),
      some: (predicate: (row: object) => Clause) => ({
        [key]: { some: predicate(fields) },
      }),
    }),
  },
);

function collection(
  delegate: Record<string, Stub>,
  lockQuery?: Stub,
  options: Clause = {},
) {
  const refine = (clause: Clause): Relation =>
    collection(delegate, lockQuery, { ...options, ...clause });

  const call = (method: string, extra: Clause = {}) => {
    const stub = delegate[method];
    if (!stub) throw new Error(`Missing Prisma test stub for ${method}`);

    return stub({ ...options, ...extra });
  };

  return {
    options,
    where: (where: Clause | ((row: object) => Clause)) =>
      refine({
        where: {
          ...Object(options.where),
          ...(typeof where === "function" ? where(fields) : where),
        },
      }),
    select: (...keys: string[]) =>
      refine({ select: Object.fromEntries(keys.map((key) => [key, true])) }),
    orderBy: (
      ordering:
        ((row: object) => Clause) | readonly ((row: object) => Clause)[],
    ) => {
      const keys = (typeof ordering === "function" ? [ordering] : ordering).map(
        (order) => order(fields),
      );

      return refine({ orderBy: keys.length === 1 ? keys[0] : keys });
    },
    limit: (take: number) => refine({ take }),
    offset: (skip: number) => refine({ skip }),
    count: () => ({ options: { ...options, count: true } }),
    include: (
      key: string,
      refineRelation: (relation: Relation) => {
        options: Clause;
      },
    ) => {
      const relation = refineRelation(collection({}));

      const mode = options.select ? "select" : "include";

      return refine({
        [mode]: { ...Object(options[mode]), [key]: relation.options },
      });
    },
    forShare: () => refine({ lock: "share" }),
    forUpdate: () => refine({ lock: "update" }),
    first: () => call(delegate.findFirst ? "findFirst" : "findUnique"),
    all: async () => {
      if (options.lock) {
        if (!lockQuery) throw new Error("Missing Prisma lock test stub");
        const { userId, id } = Object(options.where);

        return lockQuery(options, userId, id.in);
      }

      return call("findMany");
    },
    aggregate: async () => ({ count: await call("count") }),
    create: (data: Clause) =>
      call("create", {
        data: Object.fromEntries(
          Object.entries(data).map(([key, value]) => [
            key,
            typeof value === "function"
              ? value({ create: (input: unknown) => ({ create: input }) })
              : value,
          ]),
        ),
      }),
    updateFirst: (data: Clause) => call("update", { data }),
    updateAndCount: async (data: Clause) =>
      readCount(await call("updateMany", { data })),
    deleteAndCount: async () => readCount(await call("deleteMany")),
    upsert: ({
      conflictOn,
      create,
      update,
    }: {
      conflictOn: string[];
      create: Clause;
      update: Clause;
    }) =>
      call("upsert", {
        where: Object.fromEntries(conflictOn.map((key) => [key, create[key]])),
        create,
        update,
      }),
  };
}

function readCount(result: unknown) {
  if (result && typeof result === "object" && "count" in result) {
    return result.count;
  }

  throw new Error("Missing Prisma mutation count in test fixture");
}

function readParameter(value: unknown) {
  return value &&
    typeof value === "object" &&
    "kind" in value &&
    value.kind === "param-ref" &&
    "value" in value
    ? value.value
    : value;
}

function rawSql(strings: TemplateStringsArray, ...values: unknown[]) {
  const statement = { build: () => [strings, ...values.map(readParameter)] };

  return { returnsRow: () => statement, affectedCount: () => statement };
}

export function mockPrisma(stubs: Delegates) {
  const { $queryRaw, $executeRaw, $transaction } = stubs;
  const query = $queryRaw as Stub | undefined;
  const execute = $executeRaw as Stub | undefined;
  const transaction = $transaction as Stub | undefined;

  return {
    orm: {
      public: Object.fromEntries(
        ["user", "agentToken", "category", "note", "chat", "message"].map(
          (name) => [
            name[0]!.toUpperCase() + name.slice(1),
            collection((stubs[name] ?? {}) as Record<string, Stub>, query),
          ],
        ),
      ),
    },
    raw: { sql: rawSql },
    query: (args: unknown[]) => query?.(...args),
    execute: async (args: unknown[]) => ({
      affectedRows: await execute?.(...args),
    }),
    transaction: (operation: (db: unknown) => unknown) =>
      transaction?.((delegates: Delegates) => operation(mockPrisma(delegates))),
  };
}
